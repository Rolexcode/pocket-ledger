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

  it("parses save as a transfer to savings", () => {
    const result = parseTelegramMessage("save 5000");
    expect(result.type).toBe("entry");
    if (result.type === "entry") {
      expect(result.entry.kind).toBe("transfer");
      expect(result.entry.fromAccountName).toBe("cash");
      expect(result.entry.toAccountName).toBe("savings");
      expect(result.entry.amountMinor).toBe(500_000);
    }
    const fromBank = parseTelegramMessage("save 5000 from bank");
    if (fromBank.type === "entry") {
      expect(fromBank.entry.fromAccountName).toBe("bank");
    }
  });

  it("parses explicit transfers", () => {
    const result = parseTelegramMessage("transfer 5000 from bank to savings");
    expect(result.type).toBe("entry");
    if (result.type === "entry") {
      expect(result.entry.kind).toBe("transfer");
      expect(result.entry.fromAccountName).toBe("bank");
      expect(result.entry.toAccountName).toBe("savings");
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
