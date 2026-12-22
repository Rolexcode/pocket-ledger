import { describe, expect, it } from "vitest";
import { summarise, monthKey } from "@/lib/summary";
import { transactionsToCsv } from "@/lib/csv";
import type {
  LedgerAccount,
  LedgerCategory,
  TransactionRecord,
} from "@/lib/types";

const accounts: LedgerAccount[] = [
  {
    id: "cash",
    name: "Cash",
    kind: "cash",
    openingBalanceMinor: 100_000,
    balanceMinor: 0,
    currency: "NGN",
    archived: false,
  },
  {
    id: "savings",
    name: "Savings",
    kind: "savings",
    openingBalanceMinor: 0,
    balanceMinor: 0,
    currency: "NGN",
    archived: false,
  },
];

function tx(partial: Partial<TransactionRecord>): TransactionRecord {
  return {
    id: "tx",
    userId: "u1",
    description: "item",
    amountMinor: 10_000,
    currency: "NGN",
    kind: "expense",
    categoryId: "transport",
    fromAccountId: "cash",
    toAccountId: null,
    occurredAt: new Date("2026-12-10T12:00:00"),
    createdAt: new Date(),
    updatedAt: new Date(),
    note: null,
    source: "web",
    ...partial,
  };
}

describe("summarise", () => {
  it("separates income, expenses and savings (save entries)", () => {
    const summary = summarise(
      [
        tx({ kind: "income", amountMinor: 500_000, fromAccountId: null, toAccountId: "cash" }),
        tx({ kind: "expense", amountMinor: 80_000 }),
        tx({
          kind: "transfer",
          amountMinor: 100_000,
          fromAccountId: "cash",
          toAccountId: "savings",
          categoryId: null,
        }),
      ],
      accounts,
      "month",
      new Date("2026-12-22T12:00:00"),
    );
    expect(summary.incomeMinor).toBe(500_000);
    expect(summary.expenseMinor).toBe(80_000);
    expect(summary.leftMinor).toBe(420_000);
    expect(summary.savedInPeriodMinor).toBe(100_000);
    // opening 100k + income 500k - expense 80k - transfer 100k = 420k cash
    expect(summary.accountBalances.get("cash")).toBe(420_000);
    expect(summary.savedMinor).toBe(100_000);
    expect(summary.availableMinor).toBe(420_000);
  });

  it("monthKey uses Lagos time", () => {
    expect(monthKey(new Date("2026-12-31T23:30:00Z"))).toBe("2027-01");
    expect(monthKey(new Date("2026-12-15T12:00:00Z"))).toBe("2026-12");
  });
});

describe("transactionsToCsv", () => {
  it("exports categorised rows with escaping", () => {
    const categories: LedgerCategory[] = [
      {
        id: "transport",
        name: "Transport",
        kind: "expense",
        color: "#000",
        icon: "circle",
        position: 1,
        archived: false,
      },
    ];
    const csv = transactionsToCsv(
      [tx({ description: 'bike, "fast"', amountMinor: 10_050 })],
      categories,
      accounts,
    );
    const lines = csv.trim().split("\n");
    expect(lines[0]).toContain("date,description,kind,category");
    expect(lines[1]).toContain('"bike, ""fast"""');
    expect(lines[1]).toContain("Transport");
    expect(lines[1]).toContain("100.50");
    expect(lines[1]).toContain("10050");
    expect(lines[1]).toContain("Cash");
  });

  it("exports save entries as kind=save, legacy moves stay transfer", () => {
    const csv = transactionsToCsv(
      [
        tx({
          description: "Savings",
          kind: "transfer",
          categoryId: null,
          fromAccountId: "cash",
          toAccountId: "savings",
        }),
        tx({
          description: "Moved to Cash",
          kind: "transfer",
          categoryId: null,
          fromAccountId: "savings",
          toAccountId: "cash",
        }),
      ],
      [],
      accounts,
    );
    const lines = csv.trim().split("\n");
    expect(lines[1]).toContain(",save,");
    expect(lines[2]).toContain(",transfer,");
  });
});
