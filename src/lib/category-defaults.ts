import type { CategoryKind, LedgerCategory } from "./types";

/**
 * Starter categories. Income gets its own sensible set so "money in"
 * always has real options (Salary, Freelance, …), not just expense labels.
 * Save needs no category — the savings account is the destination.
 */
export const DEFAULT_CATEGORIES: Array<{ name: string; kind: CategoryKind }> = [
  { name: "Food & Drinks", kind: "expense" },
  { name: "Transport", kind: "expense" },
  { name: "Data & Airtime", kind: "expense" },
  { name: "Bills", kind: "expense" },
  { name: "Shopping", kind: "expense" },
  { name: "Health", kind: "expense" },
  { name: "Other", kind: "expense" },
  { name: "Salary", kind: "income" },
  { name: "Freelance", kind: "income" },
  { name: "Business", kind: "income" },
  { name: "Gift / Transfer in", kind: "income" },
  { name: "Other income", kind: "income" },
];

type ExistingCategory = Pick<LedgerCategory, "name" | "kind" | "archived">;

/**
 * Non-destructive backfill: which starter categories to add for a user.
 *
 * - Brand-new user (no categories): all defaults.
 * - Existing user with categories but no *active* income categories
 *   (e.g. seeded before income options existed): the income defaults
 *   whose names they don't already have. Archived names count as
 *   present, so a category the user deliberately archived is never
 *   resurrected.
 * - Same rule mirrored for expense. Users who already have active
 *   categories of both kinds get nothing added — their setup is theirs.
 */
export function missingDefaultCategories(
  existing: ExistingCategory[],
): Array<{ name: string; kind: CategoryKind }> {
  if (existing.length === 0) return [...DEFAULT_CATEGORIES];

  const present = new Set(
    existing.map((c) => `${c.kind}:${c.name.trim().toLowerCase()}`),
  );
  const missing: Array<{ name: string; kind: CategoryKind }> = [];
  for (const kind of ["expense", "income"] as CategoryKind[]) {
    const hasActive = existing.some((c) => c.kind === kind && !c.archived);
    if (hasActive) continue;
    for (const def of DEFAULT_CATEGORIES.filter((c) => c.kind === kind)) {
      if (!present.has(`${kind}:${def.name.toLowerCase()}`)) {
        missing.push(def);
      }
    }
  }
  return missing;
}

/** Categories offered for an entry type — strictly per-kind. */
export function categoriesForEntryKind<T extends ExistingCategory>(
  categories: T[],
  kind: "expense" | "income",
): T[] {
  return categories.filter((c) => c.kind === kind && !c.archived);
}
