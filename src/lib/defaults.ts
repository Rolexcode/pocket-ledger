import { listAccounts, saveAccount } from "./accounts";
import { listCategories, saveCategory } from "./categories";
import type { CategoryKind } from "./types";

/**
 * Starter accounts/categories for a brand-new user. These are editable
 * labels only — no transactions are ever seeded.
 */
const DEFAULT_ACCOUNTS: Array<{ name: string; kind: "cash" | "bank" | "savings" }> = [
  { name: "Cash", kind: "cash" },
  { name: "Bank", kind: "bank" },
  { name: "Savings", kind: "savings" },
];

const DEFAULT_CATEGORIES: Array<{ name: string; kind: CategoryKind }> = [
  { name: "Food & Drinks", kind: "expense" },
  { name: "Transport", kind: "expense" },
  { name: "Data & Airtime", kind: "expense" },
  { name: "Bills", kind: "expense" },
  { name: "Shopping", kind: "expense" },
  { name: "Health", kind: "expense" },
  { name: "Other", kind: "expense" },
  { name: "Salary", kind: "income" },
  { name: "Freelance", kind: "income" },
  { name: "Other Income", kind: "income" },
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
  if (categories.length === 0) {
    let position = 1;
    for (const category of DEFAULT_CATEGORIES) {
      await saveCategory(userId, { ...category, position: position++ });
    }
  }
}
