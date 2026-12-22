import type { TransactionRecord } from "./types";

/**
 * Activity ordering: newest first by actual entry time.
 *
 * Root cause this guards against: dashboard entries used to be stamped
 * at midday of the picked date (the form only had a date), while bot
 * entries carry the real time they were sent. Same-day entries therefore
 * sorted by that artificial noon stamp — an income logged in the morning
 * could appear below expenses logged later, and several dashboard entries
 * on one day all tied at noon and ordered arbitrarily.
 *
 * Rules now:
 * - A new entry for today is stamped with the real current time, bot or web.
 * - Editing an entry without changing its date keeps its original time.
 * - Ties on occurredAt break by createdAt (when it was actually entered),
 *   then by id, so ordering is stable and deterministic.
 */
export function compareTransactionsNewestFirst(
  a: Pick<TransactionRecord, "occurredAt" | "createdAt" | "id">,
  b: Pick<TransactionRecord, "occurredAt" | "createdAt" | "id">,
): number {
  const byOccurred = b.occurredAt.getTime() - a.occurredAt.getTime();
  if (byOccurred !== 0) return byOccurred;
  const byCreated = b.createdAt.getTime() - a.createdAt.getTime();
  if (byCreated !== 0) return byCreated;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function sortTransactionsNewestFirst<T extends TransactionRecord>(
  transactions: readonly T[],
): T[] {
  return [...transactions].sort(compareTransactionsNewestFirst);
}

function dateKeyUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Resolve the occurredAt timestamp for a dashboard form submission.
 *
 * - Editing, date unchanged: keep the entry's original timestamp exactly
 *   (so fixing a typo never moves it in the activity order).
 * - Editing, date changed: that date at the entry's original time of day.
 * - New entry dated today: right now (real entry time, like the bot).
 * - New entry backdated/future-dated: midday of that date.
 */
export function resolveFormOccurredAt(
  formDate: string,
  previous: Pick<TransactionRecord, "occurredAt"> | null,
  now: Date = new Date(),
): Date {
  if (previous) {
    if (formDate === dateKeyUtc(previous.occurredAt)) {
      return previous.occurredAt;
    }
    const time = previous.occurredAt;
    const pad = (n: number) => String(n).padStart(2, "0");
    return new Date(
      `${formDate}T${pad(time.getHours())}:${pad(time.getMinutes())}:${pad(time.getSeconds())}`,
    );
  }
  if (formDate === dateKeyUtc(now)) return now;
  return new Date(`${formDate}T12:00:00`);
}
