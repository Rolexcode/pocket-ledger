import { listAccounts, saveAccount } from "./accounts";
import { listCategories, saveCategory } from "./categories";
import { missingDefaultCategories } from "./category-defaults";

/**
 * Starter accounts/categories for a brand-new user, plus a
 * non-destructive backfill: an existing user with no active income
 * categories (seeded before income options existed) gets the income
 * starters added on load. Editable labels only — no transactions seeded,
 * nothing existing is touched or resurrected from archive.
 */
const DEFAULT_ACCOUNTS: Array<{ name: string; kind: "cash" | "bank" | "savings" }> = [
  { name: "Cash", kind: "cash" },
  { name: "Bank", kind: "bank" },
  { name: "Savings", kind: "savings" },
];

export async function ensureDefaults(userId: string) {
  const [accounts, categories] = await Promise.all([
    listAccounts(userId),
    listCategories(userId),
  ]);

  if (accounts.length === 0) {
    for (const account of DEFAULT_ACCOUNTS) {
      await saveAccount(userId, { ...account, openingBalanceMinor: 0 });
    }
  }
  const missing = missingDefaultCategories(categories);
  if (missing.length > 0) {
    let position =
      categories.reduce((max, c) => Math.max(max, c.position), 0) + 1;
    for (const category of missing) {
      await saveCategory(userId, { ...category, position: position++ });
    }
  }
}
