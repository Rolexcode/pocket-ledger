import { Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "./firebase-admin";
import {
  lagosDayRange,
  summariseDay,
  type DayAccount,
  type DaySummary,
  type DayTransaction,
} from "@/lib/day";

/**
 * Server-side day summary for the Telegram /today command. Reads are
 * bounded: the user's accounts (a handful) plus transactions inside the
 * requested Lagos day range only.
 */

export type ServerAccount = DayAccount & { archived?: boolean };

export async function loadServerAccounts(
  uid: string,
): Promise<ServerAccount[]> {
  const snapshot = await getAdminDb()
    .collection("users")
    .doc(uid)
    .collection("accounts")
    .get();
  return snapshot.docs
    .map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        name: data.name as string,
        kind: data.kind as string,
        balanceMinor: (data.balanceMinor as number | undefined) ?? 0,
        archived: data.archived as boolean | undefined,
      };
    })
    .filter((account) => !account.archived);
}

async function loadTransactionsInRange(
  uid: string,
  start: Date,
  end: Date,
): Promise<DayTransaction[]> {
  const snapshot = await getAdminDb()
    .collection("users")
    .doc(uid)
    .collection("transactions")
    .where("occurredAt", ">=", Timestamp.fromDate(start))
    .where("occurredAt", "<", Timestamp.fromDate(end))
    .orderBy("occurredAt", "desc")
    .get();
  return snapshot.docs.map((doc) => {
    const data = doc.data();
    return {
      kind: data.kind,
      amountMinor: data.amountMinor,
      fromAccountId: data.fromAccountId ?? null,
      toAccountId: data.toAccountId ?? null,
      occurredAt: (data.occurredAt as Timestamp).toDate(),
    } satisfies DayTransaction;
  });
}

/** Today + yesterday summaries from one bounded range read. */
export async function loadDaySummaries(
  uid: string,
  now = new Date(),
): Promise<{ today: DaySummary; yesterday: DaySummary }> {
  const yesterdayRange = lagosDayRange(now, -1);
  const todayRange = lagosDayRange(now, 0);
  const [accounts, transactions] = await Promise.all([
    loadServerAccounts(uid),
    loadTransactionsInRange(uid, yesterdayRange.start, todayRange.end),
  ]);
  return {
    today: summariseDay(accounts, transactions, now, 0),
    yesterday: summariseDay(accounts, transactions, now, -1),
  };
}
