import type { LedgerAccount, TransactionRecord } from "./types";

export type Period = "month" | "last-month" | "all";

export function periodRange(period: Period, now = new Date()): { start: Date; end: Date } {
  if (period === "all") {
    return { start: new Date(0), end: new Date(8640000000000000) };
  }
  const offset = period === "last-month" ? -1 : 0;
  const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 1);
  return { start, end };
}

export type LedgerSummary = {
  /** Sum of all account balances right now (opening + movements). */
  totalBalanceMinor: number;
  /** Balance of non-savings accounts: money available to spend. */
  availableMinor: number;
  /** Balance of savings accounts. */
  savedMinor: number;
  /** Income inside the selected period. */
  incomeMinor: number;
  /** Expenses inside the selected period. */
  expenseMinor: number;
  /** Income minus expenses inside the selected period. */
  leftMinor: number;
  /** Net moved into savings accounts inside the selected period. */
  savedInPeriodMinor: number;
  accountBalances: Map<string, number>;
};

export function summarise(
  transactions: TransactionRecord[],
  accounts: LedgerAccount[],
  period: Period,
  now = new Date(),
): LedgerSummary {
  const balances = new Map<string, number>();
  for (const account of accounts) {
    balances.set(account.id, account.openingBalanceMinor);
  }
  const savingsIds = new Set(
    accounts.filter((a) => a.kind === "savings").map((a) => a.id),
  );

  const { start, end } = periodRange(period, now);
  let incomeMinor = 0;
  let expenseMinor = 0;
  let savedInPeriodMinor = 0;

  for (const tx of transactions) {
    // All-time account balances.
    if (tx.kind === "income" && tx.toAccountId && balances.has(tx.toAccountId)) {
      balances.set(tx.toAccountId, balances.get(tx.toAccountId)! + tx.amountMinor);
    }
    if (tx.kind === "expense" && tx.fromAccountId && balances.has(tx.fromAccountId)) {
      balances.set(tx.fromAccountId, balances.get(tx.fromAccountId)! - tx.amountMinor);
    }
    if (tx.kind === "transfer") {
      if (tx.fromAccountId && balances.has(tx.fromAccountId)) {
        balances.set(tx.fromAccountId, balances.get(tx.fromAccountId)! - tx.amountMinor);
      }
      if (tx.toAccountId && balances.has(tx.toAccountId)) {
        balances.set(tx.toAccountId, balances.get(tx.toAccountId)! + tx.amountMinor);
      }
    }

    // Period figures. Transfers are neither income nor expense.
    if (tx.occurredAt >= start && tx.occurredAt < end) {
      if (tx.kind === "income") incomeMinor += tx.amountMinor;
      if (tx.kind === "expense") expenseMinor += tx.amountMinor;
      if (tx.kind === "transfer") {
        if (tx.toAccountId && savingsIds.has(tx.toAccountId)) {
          savedInPeriodMinor += tx.amountMinor;
        }
        if (tx.fromAccountId && savingsIds.has(tx.fromAccountId)) {
          savedInPeriodMinor -= tx.amountMinor;
        }
      }
    }
  }

  let totalBalanceMinor = 0;
  let savedMinor = 0;
  for (const account of accounts) {
    const balance = balances.get(account.id) ?? 0;
    totalBalanceMinor += balance;
    if (account.kind === "savings") savedMinor += balance;
  }

  return {
    totalBalanceMinor,
    availableMinor: totalBalanceMinor - savedMinor,
    savedMinor,
    incomeMinor,
    expenseMinor,
    leftMinor: incomeMinor - expenseMinor,
    savedInPeriodMinor,
    accountBalances: balances,
  };
}

/** "yyyy-MM" month key in Africa/Lagos time, for monthly aggregate docs. */
export function monthKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  return `${year}-${month}`;
}

export function currentMonthKey(now = new Date()): string {
  return monthKey(now);
}

export function previousMonthKey(now = new Date()): string {
  const lagos = new Date(now.toLocaleString("en-US", { timeZone: "Africa/Lagos" }));
  lagos.setDate(1);
  lagos.setMonth(lagos.getMonth() - 1);
  return `${lagos.getFullYear()}-${String(lagos.getMonth() + 1).padStart(2, "0")}`;
}
