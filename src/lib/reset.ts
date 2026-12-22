/**
 * Clear-all (fresh start) helpers.
 *
 * Deletes every transaction and monthly summary, resets account balances
 * (and opening balances) to zero. Accounts, categories and the Telegram
 * link are kept. Category "memory" is derived from past transactions, so
 * clearing entries clears that too.
 */

/** Firestore batches cap at 500 writes; stay safely under it. */
export const RESET_BATCH_SIZE = 400;

export function chunkIds<T>(items: T[], size = RESET_BATCH_SIZE): T[][] {
  if (size <= 0) throw new Error("Batch size must be positive.");
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/** Strong confirmation: the user must type CLEAR exactly (case-insensitive). */
export function isClearConfirmed(input: string): boolean {
  return input.trim().toUpperCase() === "CLEAR";
}
