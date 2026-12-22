import { describe, expect, it } from "vitest";
import {
  isTelegramSenderAllowed,
  parseAllowedTelegramId,
} from "@/lib/telegram-access";
import { parseTelegramMessage } from "@/lib/telegram-parse";

describe("parseAllowedTelegramId", () => {
  it("treats unset/empty as open mode", () => {
    expect(parseAllowedTelegramId(undefined)).toBeNull();
    expect(parseAllowedTelegramId(null)).toBeNull();
    expect(parseAllowedTelegramId("")).toBeNull();
    expect(parseAllowedTelegramId("   ")).toBeNull();
  });

  it("parses a numeric ID, tolerating surrounding whitespace", () => {
    expect(parseAllowedTelegramId("123456789")).toBe(123456789);
    expect(parseAllowedTelegramId(" 123456789 ")).toBe(123456789);
  });

  it("fails closed on a typo instead of opening the bot", () => {
    expect(parseAllowedTelegramId("@pocket_ledgerbot")).toBe(-1);
    expect(parseAllowedTelegramId("123abc")).toBe(-1);
    expect(parseAllowedTelegramId("0")).toBe(-1);
    expect(parseAllowedTelegramId("-5")).toBe(-1);
  });
});

describe("isTelegramSenderAllowed (allowlist gating)", () => {
  it("allows everyone when no allowlist is set", () => {
    expect(isTelegramSenderAllowed(111, null)).toBe(true);
    expect(isTelegramSenderAllowed(222, null)).toBe(true);
  });

  it("allows only the owner when the allowlist is set", () => {
    expect(isTelegramSenderAllowed(111, 111)).toBe(true);
    expect(isTelegramSenderAllowed(222, 111)).toBe(false);
  });

  it("ignores everyone when the env value was invalid", () => {
    const allowed = parseAllowedTelegramId("not-a-number");
    expect(isTelegramSenderAllowed(111, allowed)).toBe(false);
    expect(isTelegramSenderAllowed(222, allowed)).toBe(false);
  });
});

describe("/id and /unlink parsing", () => {
  it("parses /id and /whoami, with optional bot suffix", () => {
    expect(parseTelegramMessage("/id")).toEqual({ type: "id" });
    expect(parseTelegramMessage("/whoami")).toEqual({ type: "id" });
    expect(parseTelegramMessage("/id@pocket_ledgerbot")).toEqual({
      type: "id",
    });
    expect(parseTelegramMessage("  /ID  ")).toEqual({ type: "id" });
  });

  it("parses /unlink", () => {
    expect(parseTelegramMessage("/unlink")).toEqual({ type: "unlink" });
    expect(parseTelegramMessage("/unlink@pocket_ledgerbot")).toEqual({
      type: "unlink",
    });
  });

  it("does not mistake entries or lookalikes for commands", () => {
    expect(parseTelegramMessage("identity card 500").type).toBe("entry");
    expect(parseTelegramMessage("/identity").type).toBe("unknown");
    expect(parseTelegramMessage("/unlinkme").type).toBe("unknown");
  });
});
