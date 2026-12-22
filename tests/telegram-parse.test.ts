import { describe, expect, it } from "vitest";
import { parseTelegramMessage } from "@/lib/telegram-parse";

describe("parseTelegramMessage entries", () => {
  it("parses a simple expense", () => {
    expect(parseTelegramMessage("bike 100")).toEqual({
      type: "entry",
      entry: {
        kind: "expense",
        description: "bike",
        amountMinor: 10_000,
        fromAccountName: "cash",
        toAccountName: null,
      },
    });
  });

  it("parses multi-word descriptions and k amounts", () => {
    const result = parseTelegramMessage("pure water 200");
    expect(result.type).toBe("entry");
    if (result.type === "entry") {
      expect(result.entry.description).toBe("pure water");
      expect(result.entry.amountMinor).toBe(20_000);
    }
    const data = parseTelegramMessage("mobile data 1.5k");
    if (data.type === "entry") expect(data.entry.amountMinor).toBe(150_000);
  });

  it("parses income with + and with the income keyword", () => {
    const plus = parseTelegramMessage("+ freelance 35000");
    expect(plus.type).toBe("entry");
    if (plus.type === "entry") {
      expect(plus.entry.kind).toBe("income");
      expect(plus.entry.description).toBe("freelance");
      expect(plus.entry.amountMinor).toBe(3_500_000);
      expect(plus.entry.toAccountName).toBe("bank");
    }
    const keyword = parseTelegramMessage("income salary 250k");
    if (keyword.type === "entry") {
      expect(keyword.entry.kind).toBe("income");
      expect(keyword.entry.amountMinor).toBe(25_000_000);
    }
  });

  it("parses save as set-aside into savings (stored as transfer kind)", () => {
    const result = parseTelegramMessage("save 5000");
    expect(result.type).toBe("entry");
    if (result.type === "entry") {
      expect(result.entry.kind).toBe("transfer");
      expect(result.entry.description).toBe("Savings");
      expect(result.entry.fromAccountName).toBe("cash");
      expect(result.entry.toAccountName).toBe("savings");
      expect(result.entry.amountMinor).toBe(500_000);
    }
    const fromBank = parseTelegramMessage("save 5000 from bank");
    if (fromBank.type === "entry") {
      expect(fromBank.entry.fromAccountName).toBe("bank");
    }
  });

  it("still parses legacy transfer wording for backward compatibility", () => {
    const result = parseTelegramMessage("transfer 5000 from bank to savings");
    expect(result.type).toBe("entry");
    if (result.type === "entry") {
      expect(result.entry.kind).toBe("transfer");
      expect(result.entry.fromAccountName).toBe("bank");
      expect(result.entry.toAccountName).toBe("savings");
      // Legacy wording into savings is presented as a Save, not a transfer.
      expect(result.entry.description).toBe("Savings");
    }
  });
});

describe("parseTelegramMessage natural Nigerian phrasing", () => {
  const cases: Array<[string, string, string, number]> = [
    // [message, kind, description, amountMinor]
    ["20 naira for chewing gum", "expense", "chewing gum", 2_000],
    ["chewing gum 20", "expense", "chewing gum", 2_000],
    ["chewing gum for 20 naira", "expense", "chewing gum", 2_000],
    ["spent 20 on chewing gum", "expense", "chewing gum", 2_000],
    ["bought chewing gum for 20", "expense", "chewing gum", 2_000],
    ["₦20 chewing gum", "expense", "chewing gum", 2_000],
    ["20 for chewing gum", "expense", "chewing gum", 2_000],
    ["paid 500 for bike", "expense", "bike", 50_000],
    ["bike 100 naira", "expense", "bike", 10_000],
    ["received 5000 from Tunde", "income", "Tunde", 500_000],
    ["Tunde sent me 5000", "income", "Tunde", 500_000],
  ];
  for (const [message, kind, description, amountMinor] of cases) {
    it(`understands "${message}"`, () => {
      const result = parseTelegramMessage(message);
      expect(result.type).toBe("entry");
      if (result.type === "entry") {
        expect(result.entry.kind).toBe(kind);
        expect(result.entry.description).toBe(description);
        expect(result.entry.amountMinor).toBe(amountMinor);
        expect(result.entry.fromAccountName).toBe(
          kind === "expense" ? "cash" : null,
        );
        expect(result.entry.toAccountName).toBe(
          kind === "income" ? "bank" : null,
        );
      }
    });
  }

  it("direction phrases classify income vs expense correctly", () => {
    const incomeCases: Array<[string, string, number]> = [
      ["Tunde sent me 2k", "Tunde", 200_000],
      ["received 2k", "Income", 200_000],
      ["got 2k from Tunde", "Tunde", 200_000],
      ["credit alert 2k", "Credit alert", 200_000],
      ["+2k", "Income", 200_000],
    ];
    for (const [message, description, amountMinor] of incomeCases) {
      const result = parseTelegramMessage(message);
      expect(result.type, message).toBe("entry");
      if (result.type === "entry") {
        expect(result.entry.kind, message).toBe("income");
        expect(result.entry.description, message).toBe(description);
        expect(result.entry.amountMinor, message).toBe(amountMinor);
        expect(result.entry.toAccountName, message).toBe("bank");
        expect(result.entry.fromAccountName, message).toBeNull();
      }
    }
    const expenseCases: Array<[string, string, number]> = [
      ["sent 2k to Tunde", "Tunde", 200_000],
      ["sent Tunde 2k", "Tunde", 200_000],
      ["paid Tunde 2k", "Tunde", 200_000],
      ["gave Tunde 2k", "Tunde", 200_000],
    ];
    for (const [message, description, amountMinor] of expenseCases) {
      const result = parseTelegramMessage(message);
      expect(result.type, message).toBe("entry");
      if (result.type === "entry") {
        expect(result.entry.kind, message).toBe("expense");
        expect(result.entry.description, message).toBe(description);
        expect(result.entry.amountMinor, message).toBe(amountMinor);
        expect(result.entry.fromAccountName, message).toBe("cash");
        expect(result.entry.toAccountName, message).toBeNull();
      }
    }
  });

  it("never guess-saves ambiguous or amount-less messages", () => {
    for (const message of [
      "chewing gum",
      "20",
      "spent money on gum",
      "received money from Tunde",
      "for 20",
      "hello there",
    ]) {
      expect(parseTelegramMessage(message).type).toBe("unknown");
    }
  });
});

describe("parseTelegramMessage commands", () => {
  it("parses commands", () => {
    expect(parseTelegramMessage("/start")).toEqual({ type: "start" });
    expect(parseTelegramMessage("/help")).toEqual({ type: "help" });
    expect(parseTelegramMessage("/balance")).toEqual({ type: "balance" });
    expect(parseTelegramMessage("/today")).toEqual({ type: "today" });
    expect(parseTelegramMessage("/today@pocket_ledgerbot")).toEqual({
      type: "today",
    });
    expect(parseTelegramMessage("/link ABC123")).toEqual({
      type: "link",
      code: "ABC123",
    });
    expect(parseTelegramMessage("/link abc123")).toEqual({
      type: "link",
      code: "ABC123",
    });
  });

  it("rejects junk", () => {
    expect(parseTelegramMessage("hello").type).toBe("unknown");
    expect(parseTelegramMessage("bike").type).toBe("unknown");
    expect(parseTelegramMessage("100").type).toBe("unknown");
    expect(parseTelegramMessage("bike zero").type).toBe("unknown");
    expect(parseTelegramMessage("/link").type).toBe("unknown");
    expect(parseTelegramMessage("").type).toBe("unknown");
  });
});
