import { describe, expect, it } from "vitest";
import {
  categoriesForEntryKind,
  DEFAULT_CATEGORIES,
  missingDefaultCategories,
} from "@/lib/category-defaults";

const cat = (name: string, kind: "expense" | "income", archived = false) => ({
  name,
  kind,
  archived,
});

describe("income categories are always offered", () => {
  it("new users get expense and income starters", () => {
    const missing = missingDefaultCategories([]);
    expect(missing).toEqual(DEFAULT_CATEGORIES);
    expect(missing.filter((c) => c.kind === "income").map((c) => c.name)).toEqual([
      "Salary",
      "Freelance",
      "Business",
      "Gift / Transfer in",
      "Other income",
    ]);
  });

  it("existing user with only expense categories gets income backfilled", () => {
    const missing = missingDefaultCategories([
      cat("Food & Drinks", "expense"),
      cat("Transport", "expense"),
      cat("My Custom", "expense"),
    ]);
    expect(missing.length).toBeGreaterThan(0);
    expect(missing.every((c) => c.kind === "income")).toBe(true);
    expect(missing.map((c) => c.name)).toContain("Salary");
  });

  it("user with active categories of both kinds gets nothing added", () => {
    expect(
      missingDefaultCategories([cat("Transport", "expense"), cat("Salary", "income")]),
    ).toEqual([]);
  });

  it("archived categories are never resurrected", () => {
    const missing = missingDefaultCategories([
      cat("Transport", "expense"),
      cat("Salary", "income", true),
      cat("Freelance", "income", true),
      cat("Business", "income", true),
      cat("Gift / Transfer in", "income", true),
      cat("Other income", "income", true),
    ]);
    expect(missing).toEqual([]);
  });

  it("category choices are strictly per-kind", () => {
    const all = [
      cat("Transport", "expense"),
      cat("Salary", "income"),
      cat("Freelance", "income"),
      cat("Old Gig", "income", true),
    ];
    expect(categoriesForEntryKind(all, "income").map((c) => c.name)).toEqual([
      "Salary",
      "Freelance",
    ]);
    expect(categoriesForEntryKind(all, "expense").map((c) => c.name)).toEqual([
      "Transport",
    ]);
  });
});
