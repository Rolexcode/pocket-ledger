import { csvEntryKind } from "./entry-kind";
import type { LedgerAccount, LedgerCategory, TransactionRecord } from "./types";

function escapeCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Categorised CSV export for external analysis (spreadsheet or AI assistant).
 * Amounts are exported both as major units (naira) and integer minor units.
 */
export function transactionsToCsv(
  transactions: TransactionRecord[],
  categories: LedgerCategory[],
  accounts: LedgerAccount[],
): string {
  const categoryName = new Map(categories.map((c) => [c.id, c.name]));
  const accountName = new Map(accounts.map((a) => [a.id, a.name]));
  const accountKind = new Map(accounts.map((a) => [a.id, a.kind]));

  const header = [
    "date",
    "description",
    "kind",
    "category",
    "amount_ngn",
    "amount_kobo",
    "currency",
    "from_account",
    "to_account",
    "source",
    "note",
  ].join(",");

  const rows = [...transactions]
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())
    .map((tx) =>
      [
        tx.occurredAt.toISOString(),
        tx.description,
        csvEntryKind(tx, accountKind),
        tx.categoryId ? categoryName.get(tx.categoryId) ?? "" : "",
        (tx.amountMinor / 100).toFixed(2),
        String(tx.amountMinor),
        tx.currency,
        tx.fromAccountId ? accountName.get(tx.fromAccountId) ?? "" : "",
        tx.toAccountId ? accountName.get(tx.toAccountId) ?? "" : "",
        tx.source,
        tx.note ?? "",
      ]
        .map((cell) => escapeCell(String(cell)))
        .join(","),
    );

  return [header, ...rows].join("\n") + "\n";
}
