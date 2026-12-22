import { describe, expect, it } from "vitest";
import {
  formatMoney,
  minorToInput,
  parseAmountToMinor,
  toMinorUnits,
} from "@/lib/money";

describe("parseAmountToMinor", () => {
  it("parses plain naira", () => {
    expect(parseAmountToMinor("100")).toBe(10_000);
    expect(parseAmountToMinor("15")).toBe(1_500);
  });

  it("parses commas, decimals and currency prefixes", () => {
    expect(parseAmountToMinor("1,500")).toBe(150_000);
    expect(parseAmountToMinor("₦2,500.50")).toBe(250_050);
    expect(parseAmountToMinor("NGN 500")).toBe(50_000);
  });

  it("parses k and m suffixes", () => {
    expect(parseAmountToMinor("2.5k")).toBe(250_000);
    expect(parseAmountToMinor("250k")).toBe(25_000_000);
    expect(parseAmountToMinor("1.2m")).toBe(120_000_000);
  });

  it("rejects zero, negatives and junk", () => {
    expect(parseAmountToMinor("0")).toBeNull();
    expect(parseAmountToMinor("-100")).toBeNull();
    expect(parseAmountToMinor("abc")).toBeNull();
    expect(parseAmountToMinor("")).toBeNull();
    expect(parseAmountToMinor("10.5.2")).toBeNull();
  });
});

describe("formatMoney / minorToInput / toMinorUnits", () => {
  it("formats kobo as naira", () => {
    expect(formatMoney(250_050)).toContain("2,500.50");
    expect(formatMoney(0)).toContain("0.00");
  });

  it("round-trips editable input", () => {
    expect(minorToInput(150_000)).toBe("1500");
    expect(minorToInput(150_050)).toBe("1500.50");
    expect(parseAmountToMinor(minorToInput(150_050))).toBe(150_050);
  });

  it("toMinorUnits validates", () => {
    expect(toMinorUnits(19.99)).toBe(1999);
    expect(() => toMinorUnits(0)).toThrow();
    expect(() => toMinorUnits(Number.NaN)).toThrow();
  });
});
