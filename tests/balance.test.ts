import { describe, expect, it } from "vitest";
import { accountBalanceDeltas } from "@/lib/balance";
import { summariseDay, type DayAccount } from "@/lib/day";
import { validateTransaction } from "@/lib/transactions";

/**
 * Bank-like behaviour: income adds, expense deducts, transfer moves,
 * savings is set aside — and the balance just persists across midnight.
 */
describe("accountBalanceDeltas", () => {
  it("income adds to the receiving account", () => {
    expect(
      accountBalanceDeltas({
        kind: "income",
        amountMinor: 3_500_000,
        fromAccountId: null,
        toAccountId: "bank",
      }),
    ).toEqual([{ accountId: "bank", deltaMinor: 3_500_000 }]);
  });

  it("expense deducts from the paying account", () => {
    expect(
      accountBalanceDeltas({
        kind: "expense",
        amountMinor: 10_000,
        fromAccountId: "cash",
        toAccountId: null,
      }),
    ).toEqual([{ accountId: "cash", deltaMinor: -10_000 }]);
  });

  it("transfer to savings moves money, total unchanged", () => {
    const deltas = accountBalanceDeltas({
      kind: "transfer",
      amountMinor: 500_000,
      fromAccountId: "cash",
      toAccountId: "savings",
    });
    expect(deltas).toEqual([
      { accountId: "cash", deltaMinor: -500_000 },
      { accountId: "savings", deltaMinor: 500_000 },
    ]);
    expect(deltas.reduce((sum, d) => sum + d.deltaMinor, 0)).toBe(0);
  });

  it("reversing a movement (edit/delete) exactly undoes it", () => {
    const movement = {
      kind: "expense" as const,
      amountMinor: 10_000,
      fromAccountId: "cash",
      toAccountId: null,
    };
    const [applied] = accountBalanceDeltas(movement, 1);
    const [reversed] = accountBalanceDeltas(movement, -1);
    expect(applied.deltaMinor + reversed.deltaMinor).toBe(0);
  });
});

describe("validateTransaction account guarantee", () => {
  const base = { description: "bike", amountMinor: 10_000 };
  it("expense must name the account it deducts from", () => {
    expect(() =>
      validateTransaction({ ...base, kind: "expense", fromAccountId: null }),
    ).toThrow(/account/);
    expect(() =>
      validateTransaction({ ...base, kind: "expense", fromAccountId: "cash" }),
    ).not.toThrow();
  });
  it("income must name the account it lands in", () => {
    expect(() =>
      validateTransaction({ ...base, kind: "income", toAccountId: null }),
    ).toThrow(/account/);
    expect(() =>
      validateTransaction({ ...base, kind: "income", toAccountId: "bank" }),
    ).not.toThrow();
  });
  it("transfer must name both accounts, different", () => {
    expect(() =>
      validateTransaction({
        ...base,
        kind: "transfer",
        fromAccountId: "cash",
        toAccountId: "cash",
      }),
    ).toThrow(/different/);
  });
});

describe("rollover is just persistence", () => {
  it("a new day starts with yesterday's closing balance, untouched", () => {
    // End of 22 Dec: Cash ₦5,000, Bank ₦20,000, Savings ₦10,000.
    const accounts: DayAccount[] = [
      { id: "cash", name: "Cash", kind: "cash", balanceMinor: 500_000 },
      { id: "bank", name: "Bank", kind: "bank", balanceMinor: 2_000_000 },
      { id: "savings", name: "Savings", kind: "savings", balanceMinor: 1_000_000 },
    ];
    // 00:30 Lagos on 23 Dec, nothing logged yet: starting = closing.
    const day = summariseDay(accounts, [], new Date("2026-12-22T23:30:00Z"));
    expect(day.openingAvailableMinor).toBe(2_500_000);
    expect(day.availableNowMinor).toBe(2_500_000);
    expect(day.accounts.map((a) => a.openingMinor)).toEqual(
      accounts.map((a) => a.balanceMinor),
    );
  });
});
