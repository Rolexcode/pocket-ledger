import { describe, expect, it } from "vitest";
import {
  formatTodayMessage,
  lagosDateKey,
  lagosDayRange,
  summariseDay,
  type DayAccount,
  type DayTransaction,
} from "@/lib/day";

// All amounts in kobo. Lagos is UTC+1, so Lagos midnight = 23:00 UTC the
// previous day. "Now" for most cases: Wed 2026-12-23 00:30 Lagos.
const NOW = new Date("2026-12-22T23:30:00.000Z");

const accounts: DayAccount[] = [
  { id: "cash", name: "Cash", kind: "cash", balanceMinor: 500_000 },
  { id: "bank", name: "Bank", kind: "bank", balanceMinor: 2_000_000 },
  { id: "savings", name: "Savings", kind: "savings", balanceMinor: 1_000_000 },
];

function tx(partial: Partial<DayTransaction>): DayTransaction {
  return {
    kind: "expense",
    amountMinor: 10_000,
    fromAccountId: "cash",
    toAccountId: null,
    // 2026-12-23 10:00 Lagos
    occurredAt: new Date("2026-12-23T09:00:00.000Z"),
    ...partial,
  };
}

describe("lagosDayRange", () => {
  it("starts at Lagos midnight (23:00 UTC the day before)", () => {
    const { start, end, dateKey } = lagosDayRange(NOW);
    expect(start.toISOString()).toBe("2026-12-22T23:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-23T23:00:00.000Z");
    expect(dateKey).toBe("2026-12-23");
  });

  it("treats 23:59 Lagos as yesterday and 00:00 Lagos as today", () => {
    // 22:59 UTC = 23:59 Lagos on 22 Dec; 23:00 UTC = 00:00 Lagos on 23 Dec.
    expect(lagosDateKey(new Date("2026-12-22T22:59:59.000Z"))).toBe(
      "2026-12-22",
    );
    expect(lagosDateKey(new Date("2026-12-22T23:00:00.000Z"))).toBe(
      "2026-12-23",
    );
  });

  it("offsets to yesterday", () => {
    const { start, end, dateKey } = lagosDayRange(NOW, -1);
    expect(start.toISOString()).toBe("2026-12-21T23:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-22T23:00:00.000Z");
    expect(dateKey).toBe("2026-12-22");
  });
});

describe("summariseDay", () => {
  it("fresh day: opening equals current available, nothing moved", () => {
    const day = summariseDay(accounts, [], NOW);
    expect(day.openingAvailableMinor).toBe(2_500_000);
    expect(day.availableNowMinor).toBe(2_500_000);
    expect(day.savedNowMinor).toBe(1_000_000);
    expect(day.incomeTodayMinor).toBe(0);
    expect(day.expenseTodayMinor).toBe(0);
    expect(day.entryCount).toBe(0);
    expect(day.accounts.map((a) => a.openingMinor)).toEqual([
      500_000, 2_000_000, 1_000_000,
    ]);
  });

  it("derives opening from income and expense today", () => {
    const day = summariseDay(
      accounts,
      [
        tx({ kind: "income", amountMinor: 3_500_000, fromAccountId: null, toAccountId: "bank" }),
        tx({ kind: "expense", amountMinor: 10_000, fromAccountId: "cash" }),
      ],
      NOW,
    );
    expect(day.incomeTodayMinor).toBe(3_500_000);
    expect(day.expenseTodayMinor).toBe(10_000);
    // 2,500,000 now − (3,500,000 in − 10,000 out) = started at −990,000.
    expect(day.openingAvailableMinor).toBe(-990_000);
    expect(
      day.openingAvailableMinor +
        day.incomeTodayMinor -
        day.expenseTodayMinor -
        day.setAsideTodayMinor,
    ).toBe(day.availableNowMinor);
    const bank = day.accounts.find((a) => a.accountId === "bank");
    expect(bank?.openingMinor).toBe(-1_500_000);
    expect(bank?.netTodayMinor).toBe(3_500_000);
  });

  it("transfer to savings reduces available but is not spending", () => {
    const day = summariseDay(
      accounts,
      [tx({ kind: "transfer", amountMinor: 500_000, fromAccountId: "cash", toAccountId: "savings" })],
      NOW,
    );
    expect(day.expenseTodayMinor).toBe(0);
    expect(day.setAsideTodayMinor).toBe(500_000);
    expect(day.openingAvailableMinor).toBe(3_000_000);
    expect(day.accounts.find((a) => a.accountId === "savings")?.openingMinor).toBe(500_000);
  });

  it("transfer back from savings increases available", () => {
    const day = summariseDay(
      accounts,
      [tx({ kind: "transfer", amountMinor: 200_000, fromAccountId: "savings", toAccountId: "cash" })],
      NOW,
    );
    expect(day.setAsideTodayMinor).toBe(-200_000);
    expect(day.openingAvailableMinor).toBe(2_300_000);
  });

  it("transfer between spending accounts leaves available unchanged", () => {
    const day = summariseDay(
      accounts,
      [tx({ kind: "transfer", amountMinor: 300_000, fromAccountId: "bank", toAccountId: "cash" })],
      NOW,
    );
    expect(day.openingAvailableMinor).toBe(2_500_000);
    expect(day.setAsideTodayMinor).toBe(0);
    expect(day.accounts.find((a) => a.accountId === "cash")?.openingMinor).toBe(200_000);
    expect(day.accounts.find((a) => a.accountId === "bank")?.openingMinor).toBe(2_300_000);
  });

  it("income into savings and expense from savings reconcile via set-aside", () => {
    const day = summariseDay(
      accounts,
      [
        tx({ kind: "income", amountMinor: 100_000, fromAccountId: null, toAccountId: "savings" }),
        tx({ kind: "expense", amountMinor: 40_000, fromAccountId: "savings" }),
      ],
      NOW,
    );
    expect(day.incomeTodayMinor).toBe(100_000);
    expect(day.expenseTodayMinor).toBe(40_000);
    expect(day.setAsideTodayMinor).toBe(60_000);
    // Available never moved, so opening available = available now.
    expect(day.openingAvailableMinor).toBe(2_500_000);
    expect(
      day.openingAvailableMinor +
        day.incomeTodayMinor -
        day.expenseTodayMinor -
        day.setAsideTodayMinor,
    ).toBe(day.availableNowMinor);
  });

  it("ignores transactions outside the Lagos day", () => {
    const day = summariseDay(
      accounts,
      [
        // 23:30 Lagos on 22 Dec — yesterday, even though UTC date is 22nd too.
        tx({ occurredAt: new Date("2026-12-22T22:30:00.000Z") }),
        // Exactly Lagos midnight starting today — counts.
        tx({ occurredAt: new Date("2026-12-22T23:00:00.000Z") }),
        // Exactly Lagos midnight ending today — tomorrow, excluded.
        tx({ occurredAt: new Date("2026-12-23T23:00:00.000Z") }),
      ],
      NOW,
    );
    expect(day.entryCount).toBe(1);
    expect(day.expenseTodayMinor).toBe(10_000);
  });

  it("summarises yesterday from the same transaction list", () => {
    const txs = [
      tx({ occurredAt: new Date("2026-12-22T10:00:00.000Z"), amountMinor: 25_000 }),
      tx({ occurredAt: new Date("2026-12-23T09:00:00.000Z"), amountMinor: 10_000 }),
    ];
    const yesterday = summariseDay(accounts, txs, NOW, -1);
    expect(yesterday.dateKey).toBe("2026-12-22");
    expect(yesterday.expenseTodayMinor).toBe(25_000);
    expect(yesterday.entryCount).toBe(1);
  });
});

describe("formatTodayMessage", () => {
  it("reads as a fresh day when nothing is logged", () => {
    const text = formatTodayMessage(summariseDay(accounts, [], NOW));
    expect(text).toContain("Starting today:");
    expect(text).toContain("Available now:");
    expect(text).toContain("Cash:");
    expect(text).toContain("Nothing logged yet today");
  });
});
