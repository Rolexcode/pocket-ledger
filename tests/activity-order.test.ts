import { describe, expect, it } from "vitest";
import {
  resolveFormOccurredAt,
  sortTransactionsNewestFirst,
} from "@/lib/activity-order";
import type { TransactionRecord } from "@/lib/types";

function tx(
  id: string,
  occurredAt: string,
  createdAt: string,
  kind: TransactionRecord["kind"] = "expense",
): TransactionRecord {
  return {
    id,
    userId: "u1",
    description: id,
    amountMinor: 10_000,
    currency: "NGN",
    kind,
    categoryId: null,
    fromAccountId: "cash",
    toAccountId: null,
    occurredAt: new Date(occurredAt),
    createdAt: new Date(createdAt),
    updatedAt: new Date(createdAt),
    note: null,
    source: "web",
  };
}

describe("activity ordering (newest first by actual entry time)", () => {
  it("income received later today sits above earlier expenses", () => {
    // The reported bug: income showing below, out of entry order.
    const sorted = sortTransactionsNewestFirst([
      tx("bike", "2026-12-23T08:00:00Z", "2026-12-23T08:00:00Z"),
      tx("salary", "2026-12-23T10:30:00Z", "2026-12-23T10:30:00Z", "income"),
      tx("pure-water", "2026-12-23T09:15:00Z", "2026-12-23T09:15:00Z"),
    ]);
    expect(sorted.map((t) => t.id)).toEqual(["salary", "pure-water", "bike"]);
  });

  it("same-timestamp ties break by createdAt, then id — never by kind", () => {
    // Legacy dashboard entries all stamped midday: entry order decides.
    const noon = "2026-12-23T12:00:00";
    const sorted = sortTransactionsNewestFirst([
      tx("first-expense", noon, "2026-12-23T07:00:00Z"),
      tx("second-income", noon, "2026-12-23T07:05:00Z", "income"),
      tx("third-expense", noon, "2026-12-23T07:10:00Z"),
    ]);
    expect(sorted.map((t) => t.id)).toEqual([
      "third-expense",
      "second-income",
      "first-expense",
    ]);
    const identical = sortTransactionsNewestFirst([
      tx("b", noon, noon),
      tx("a", noon, noon),
    ]);
    expect(identical.map((t) => t.id)).toEqual(["a", "b"]);
  });

  it("bot and dashboard entries interleave by real time", () => {
    const bot = {
      ...tx("bot-entry", "2026-12-23T11:00:00Z", "2026-12-23T11:00:00Z"),
      source: "telegram" as const,
    };
    const web = tx("web-entry", "2026-12-23T11:20:00Z", "2026-12-23T11:20:00Z");
    expect(sortTransactionsNewestFirst([bot, web]).map((t) => t.id)).toEqual([
      "web-entry",
      "bot-entry",
    ]);
  });
});

describe("resolveFormOccurredAt", () => {
  const now = new Date("2026-12-23T09:45:00Z");

  it("new entry dated today gets the real current time, not midday", () => {
    expect(resolveFormOccurredAt("2026-12-23", null, now)).toEqual(now);
  });

  it("backdated new entry lands at midday of that date", () => {
    const result = resolveFormOccurredAt("2026-12-20", null, now);
    expect(result.getHours()).toBe(12);
    expect(result.getDate()).toBe(20);
  });

  it("editing without changing the date keeps the original timestamp", () => {
    const previous = { occurredAt: new Date("2026-12-23T08:15:30Z") };
    expect(resolveFormOccurredAt("2026-12-23", previous, now)).toEqual(
      previous.occurredAt,
    );
  });

  it("editing to a new date keeps the original time of day", () => {
    const previous = { occurredAt: new Date(2026, 11, 23, 8, 15, 30) };
    const result = resolveFormOccurredAt("2026-12-21", previous, now);
    expect(result.getDate()).toBe(21);
    expect(result.getHours()).toBe(8);
    expect(result.getMinutes()).toBe(15);
  });
});
