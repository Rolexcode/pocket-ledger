import { formatMoney } from "./money";
import type { TransactionKind } from "./types";

/**
 * Daily opening-balance derivation.
 *
 * Balances carry over automatically: each account's `balanceMinor` is
 * persistent and maintained on every write, so nothing resets at midnight.
 * "Starting today" is therefore derived, not stored:
 *
 *   opening available = available now − today's net movement in available
 *
 * where "available" keeps the existing dashboard semantics (sum of
 * non-savings account balances; savings is "set aside"). Today's movement
 * in available is, per transaction kind:
 *   income   to a non-savings account   +amount   (to savings: available
 *                                                  unchanged, set aside grows)
 *   expense  from a non-savings account −amount   (from savings: available
 *                                                  unchanged, set aside shrinks)
 *   transfer non-savings → savings      −amount   (set aside)
 *   transfer savings → non-savings      +amount   (brought back)
 *   transfer within the same side        0
 *
 * With `setAsideToday` defined as the net change in savings balances today
 * (income into savings − expenses from savings + transfers in − transfers
 * out), the figures always reconcile:
 *
 *   available now = starting today + came in today
 *                   − spent today − set aside today
 *
 * Day boundaries are Africa/Lagos (UTC+1, no daylight saving), matching the
 * monthly aggregate keys.
 */

export type DayAccount = {
  id: string;
  name: string;
  kind: string;
  balanceMinor: number;
};

export type DayTransaction = {
  kind: TransactionKind;
  amountMinor: number;
  fromAccountId: string | null;
  toAccountId: string | null;
  occurredAt: Date;
};

export type AccountDay = {
  accountId: string;
  name: string;
  kind: string;
  /** Balance at the start of the Lagos day. */
  openingMinor: number;
  /** Net movement today (current − opening). */
  netTodayMinor: number;
  /** Balance right now. */
  currentMinor: number;
};

export type DaySummary = {
  /** Lagos calendar date, "yyyy-MM-dd". */
  dateKey: string;
  start: Date;
  end: Date;
  /** Available (non-savings) balance at the start of today. */
  openingAvailableMinor: number;
  /** All income recorded today, whichever account it landed in. */
  incomeTodayMinor: number;
  /** All expenses recorded today, whichever account they left. */
  expenseTodayMinor: number;
  /** Net change in savings balances today (positive = more set aside). */
  setAsideTodayMinor: number;
  /** Available balance right now. */
  availableNowMinor: number;
  /** Savings balance right now. */
  savedNowMinor: number;
  entryCount: number;
  accounts: AccountDay[];
};

const LAGOS_OFFSET_MS = 60 * 60 * 1000; // Africa/Lagos is UTC+1 year-round.

/** Lagos calendar date parts for an instant. */
export function lagosDateParts(date: Date): {
  year: number;
  month: number;
  day: number;
} {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? "0");
  return { year: get("year"), month: get("month"), day: get("day") };
}

/** "yyyy-MM-dd" Lagos calendar date for an instant. */
export function lagosDateKey(date: Date): string {
  const { year, month, day } = lagosDateParts(date);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * [start, end) instants of a Lagos calendar day. `offsetDays` shifts the
 * day (−1 = yesterday, 0 = today) relative to `now` in Lagos time.
 */
export function lagosDayRange(
  now = new Date(),
  offsetDays = 0,
): { start: Date; end: Date; dateKey: string } {
  const { year, month, day } = lagosDateParts(now);
  const startMs =
    Date.UTC(year, month - 1, day + offsetDays) - LAGOS_OFFSET_MS;
  const start = new Date(startMs);
  const end = new Date(startMs + 24 * 60 * 60 * 1000);
  return { start, end, dateKey: lagosDateKey(start) };
}

/**
 * Summarise one Lagos day from current account balances plus that day's
 * transactions. Transactions outside the day are ignored, so callers may
 * pass a wider range (e.g. yesterday + today) and summarise each day.
 */
export function summariseDay(
  accounts: DayAccount[],
  transactions: DayTransaction[],
  now = new Date(),
  offsetDays = 0,
): DaySummary {
  const { start, end, dateKey } = lagosDayRange(now, offsetDays);
  const savingsIds = new Set(
    accounts.filter((a) => a.kind === "savings").map((a) => a.id),
  );
  const knownIds = new Set(accounts.map((a) => a.id));

  const netByAccount = new Map<string, number>(
    accounts.map((a) => [a.id, 0]),
  );
  let incomeTodayMinor = 0;
  let expenseTodayMinor = 0;
  let setAsideTodayMinor = 0;
  let availableMovementMinor = 0;
  let entryCount = 0;

  const move = (accountId: string | null, delta: number) => {
    if (!accountId || !knownIds.has(accountId)) return;
    netByAccount.set(accountId, (netByAccount.get(accountId) ?? 0) + delta);
    if (savingsIds.has(accountId)) setAsideTodayMinor += delta;
    else availableMovementMinor += delta;
  };

  for (const tx of transactions) {
    if (tx.occurredAt < start || tx.occurredAt >= end) continue;
    entryCount += 1;
    if (tx.kind === "income") {
      incomeTodayMinor += tx.amountMinor;
      move(tx.toAccountId, tx.amountMinor);
    } else if (tx.kind === "expense") {
      expenseTodayMinor += tx.amountMinor;
      move(tx.fromAccountId, -tx.amountMinor);
    } else {
      // Transfer: neither income nor expense. It only changes "available"
      // when it crosses the savings boundary; within one side it nets to 0.
      move(tx.fromAccountId, -tx.amountMinor);
      move(tx.toAccountId, tx.amountMinor);
    }
  }

  let availableNowMinor = 0;
  let savedNowMinor = 0;
  const accountDays: AccountDay[] = accounts.map((account) => {
    if (account.kind === "savings") savedNowMinor += account.balanceMinor;
    else availableNowMinor += account.balanceMinor;
    const netTodayMinor = netByAccount.get(account.id) ?? 0;
    return {
      accountId: account.id,
      name: account.name,
      kind: account.kind,
      openingMinor: account.balanceMinor - netTodayMinor,
      netTodayMinor,
      currentMinor: account.balanceMinor,
    };
  });

  return {
    dateKey,
    start,
    end,
    openingAvailableMinor: availableNowMinor - availableMovementMinor,
    incomeTodayMinor,
    expenseTodayMinor,
    setAsideTodayMinor,
    availableNowMinor,
    savedNowMinor,
    entryCount,
    accounts: accountDays,
  };
}

/** Telegram-ready /today text. */
export function formatTodayMessage(today: DaySummary): string {
  const lines = [
    `☀️ Today (${today.dateKey})`,
    `Starting today: ${formatMoney(today.openingAvailableMinor)} available`,
    `Came in today: ${formatMoney(today.incomeTodayMinor)}`,
    `Spent today: ${formatMoney(today.expenseTodayMinor)}`,
  ];
  if (today.setAsideTodayMinor !== 0) {
    lines.push(
      today.setAsideTodayMinor > 0
        ? `Set aside today: ${formatMoney(today.setAsideTodayMinor)}`
        : `Brought back from savings: ${formatMoney(-today.setAsideTodayMinor)}`,
    );
  }
  lines.push(`Available now: ${formatMoney(today.availableNowMinor)}`);
  if (today.savedNowMinor !== 0) {
    lines.push(`Set aside (savings): ${formatMoney(today.savedNowMinor)}`);
  }
  if (today.accounts.length > 0) {
    lines.push(
      "",
      ...today.accounts.map(
        (a) => `${a.name}: ${formatMoney(a.currentMinor)}`,
      ),
    );
  }
  if (today.entryCount === 0) {
    lines.push("", "Nothing logged yet today — fresh day.");
  }
  return lines.join("\n");
}
