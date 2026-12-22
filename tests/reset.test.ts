import { describe, expect, it } from "vitest";
import { chunkIds, isClearConfirmed, RESET_BATCH_SIZE } from "@/lib/reset";
import { parseTelegramMessage } from "@/lib/telegram-parse";

describe("clear-all reset helpers", () => {
  it("requires typing CLEAR", () => {
    expect(isClearConfirmed("CLEAR")).toBe(true);
    expect(isClearConfirmed(" clear ")).toBe(true);
    expect(isClearConfirmed("clear all")).toBe(false);
    expect(isClearConfirmed("")).toBe(false);
    expect(isClearConfirmed("yes")).toBe(false);
  });

  it("chunks deletes under the Firestore batch limit", () => {
    const ids = Array.from({ length: 950 }, (_, i) => `tx-${i}`);
    const chunks = chunkIds(ids);
    expect(chunks.map((c) => c.length)).toEqual([400, 400, 150]);
    expect(chunks.flat()).toEqual(ids);
    expect(RESET_BATCH_SIZE).toBeLessThan(500);
    expect(chunkIds([])).toEqual([]);
  });

  it("bot /clearall parses as its own guarded command", () => {
    expect(parseTelegramMessage("/clearall")).toEqual({ type: "clearall" });
    expect(parseTelegramMessage("/clearall@pocket_ledgerbot")).toEqual({
      type: "clearall",
    });
  });
});
