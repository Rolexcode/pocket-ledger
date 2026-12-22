import type { LedgerAccount, TransactionKind } from "./types";

/**
 * The only three entry types a person ever sees:
 *
 *   Expense — money out
 *   Income  — money in
 *   Save    — money set aside into Savings
 *
 * Internally a Save is stored as the existing "transfer" kind with the
 * destination set to a savings account, so all historical data, balances
 * and aggregates keep working with no migration. A stored transfer that
 * does not land in savings can only be a legacy entry from before this
 * simplification; it is shown gracefully as "Moved" and stays editable.
 */
export type EntryKind = "expense" | "income" | "save";

/** What an entry is called on screen. Legacy moves keep their own label. */
export type DisplayEntryKind = EntryKind | "legacy-move";

type KindFields = {
  kind: TransactionKind;
  toAccountId: string | null;
};

/** Storage kind for a user-facing entry type (Save -> transfer to savings). */
export function storageKindForEntryKind(kind: EntryKind): TransactionKind {
  return kind === "save" ? "transfer" : kind;
}

/**
 * User-facing type for a stored transaction. Needs to know whether the
 * destination account is a savings account to tell Save from a legacy move.
 */
export function displayEntryKind(
  tx: KindFields,
  accountKindById: ReadonlyMap<string, LedgerAccount["kind"] | undefined>,
): DisplayEntryKind {
  if (tx.kind !== "transfer") return tx.kind;
  const toKind = tx.toAccountId
    ? accountKindById.get(tx.toAccountId)
    : undefined;
  return toKind === "savings" ? "save" : "legacy-move";
}

export function isSaveEntry(
  tx: KindFields,
  accountKindById: ReadonlyMap<string, LedgerAccount["kind"] | undefined>,
): boolean {
  return displayEntryKind(tx, accountKindById) === "save";
}

export function entryKindLabel(kind: DisplayEntryKind): string {
  switch (kind) {
    case "expense":
      return "Expense";
    case "income":
      return "Income";
    case "save":
      return "Save";
    case "legacy-move":
      return "Moved";
  }
}

/**
 * Form state for editing a stored transaction. Save entries open as Save;
 * legacy moves open in their own graceful state so saving them back does
 * not silently rewrite what they were.
 */
export type FormEntryKind = EntryKind | "legacy-move";

export function formEntryKindForTransaction(
  tx: KindFields,
  accountKindById: ReadonlyMap<string, LedgerAccount["kind"] | undefined>,
): FormEntryKind {
  return displayEntryKind(tx, accountKindById);
}

/** Storage kind for whatever the form currently holds. */
export function storageKindForFormKind(kind: FormEntryKind): TransactionKind {
  return kind === "expense" || kind === "income" ? kind : "transfer";
}

/**
 * Kind written to the CSV export. Saves export as "save" (the user's
 * model); a legacy move keeps "transfer" so old exports stay truthful.
 */
export function csvEntryKind(
  tx: KindFields,
  accountKindById: ReadonlyMap<string, LedgerAccount["kind"] | undefined>,
): string {
  const display = displayEntryKind(tx, accountKindById);
  return display === "legacy-move" ? "transfer" : display;
}
