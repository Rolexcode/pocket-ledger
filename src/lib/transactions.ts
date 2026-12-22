import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  Timestamp,
  where,
  writeBatch,
  type DocumentSnapshot,
  type Firestore,
  type WriteBatch,
} from "firebase/firestore";
import { requireFirebase } from "./firebase";
import { monthKey } from "./summary";
import { accountBalanceDeltas } from "./balance";
import type {
  CreateTransactionInput,
  MonthlySummary,
  TransactionRecord,
} from "./types";

/**
 * Read-efficient design (Firestore free tier longevity):
 * - Transaction lists are paginated; the dashboard never scans the whole
 *   collection on load.
 * - Account balances and monthly totals are maintained on write with
 *   atomic increments in the same batch as the transaction, so dashboard
 *   totals cost a handful of reads no matter how many transactions exist.
 */

function transactionsCollection(db: Firestore, userId: string) {
  return collection(db, "users", userId, "transactions");
}

export function validateTransaction(input: CreateTransactionInput) {
  if (!input.description.trim()) {
    throw new Error("Add a description for this transaction.");
  }
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new Error("Amount must be a positive whole number of minor currency units.");
  }
  // Bank-like guarantee: every entry must name the account it moves, or
  // it would count in summaries without changing any balance.
  if (input.kind === "expense" && !input.fromAccountId) {
    throw new Error("Choose the account this expense comes from.");
  }
  if (input.kind === "income" && !input.toAccountId) {
    throw new Error("Choose the account this income lands in.");
  }
  if (input.kind === "transfer" && (!input.fromAccountId || !input.toAccountId)) {
    throw new Error("Choose where the money comes from and where it goes.");
  }
  if (input.kind === "transfer" && input.fromAccountId === input.toAccountId) {
    throw new Error("Money must move between two different accounts — pick a different account to save from.");
  }
}

type Movement = {
  kind: CreateTransactionInput["kind"];
  amountMinor: number;
  fromAccountId: string | null;
  toAccountId: string | null;
  fromIsSavings?: boolean;
  toIsSavings?: boolean;
  occurredAt: Date;
};

/** Apply (sign=+1) or reverse (sign=-1) balance + monthly aggregate effects. */
function applyEffects(
  batch: WriteBatch,
  db: Firestore,
  userId: string,
  movement: Movement,
  sign: 1 | -1,
) {
  const amount = movement.amountMinor * sign;

  for (const delta of accountBalanceDeltas(movement, sign)) {
    batch.update(doc(db, "users", userId, "accounts", delta.accountId), {
      balanceMinor: increment(delta.deltaMinor),
    });
  }

  const month = monthKey(movement.occurredAt);
  const summaryRef = doc(db, "users", userId, "monthlySummaries", month);
  const savedNet =
    movement.kind === "transfer"
      ? (movement.toIsSavings ? amount : 0) - (movement.fromIsSavings ? amount : 0)
      : 0;
  batch.set(
    summaryRef,
    {
      month,
      incomeMinor: increment(movement.kind === "income" ? amount : 0),
      expenseMinor: increment(movement.kind === "expense" ? amount : 0),
      savedNetMinor: increment(savedNet),
      transactionCount: increment(sign),
    },
    { merge: true },
  );
}

function toRecord(snapshot: DocumentSnapshot): TransactionRecord {
  const data = snapshot.data() ?? {};
  return {
    id: snapshot.id,
    userId: data.userId,
    description: data.description,
    amountMinor: data.amountMinor,
    currency: data.currency ?? "NGN",
    kind: data.kind,
    categoryId: data.categoryId ?? null,
    fromAccountId: data.fromAccountId ?? null,
    toAccountId: data.toAccountId ?? null,
    occurredAt: (data.occurredAt as Timestamp).toDate(),
    createdAt: (data.createdAt as Timestamp | undefined)?.toDate() ?? new Date(),
    updatedAt: (data.updatedAt as Timestamp | undefined)?.toDate() ?? new Date(),
    note: data.note ?? null,
    source: data.source ?? "web",
  };
}

export async function createTransaction(
  userId: string,
  input: CreateTransactionInput,
): Promise<string> {
  validateTransaction(input);
  const { db } = requireFirebase();
  const occurredAt = input.occurredAt ?? new Date();
  const ref = doc(transactionsCollection(db, userId));

  const batch = writeBatch(db);
  batch.set(ref, {
    userId,
    description: input.description.trim(),
    amountMinor: input.amountMinor,
    currency: input.currency ?? "NGN",
    kind: input.kind,
    categoryId: input.kind === "transfer" ? null : input.categoryId ?? null,
    fromAccountId: input.fromAccountId ?? null,
    toAccountId: input.toAccountId ?? null,
    occurredAt: Timestamp.fromDate(occurredAt),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    note: input.note?.trim() || null,
    source: input.source ?? "web",
  });
  applyEffects(
    batch,
    db,
    userId,
    {
      kind: input.kind,
      amountMinor: input.amountMinor,
      fromAccountId: input.fromAccountId ?? null,
      toAccountId: input.toAccountId ?? null,
      fromIsSavings: input.fromIsSavings,
      toIsSavings: input.toIsSavings,
      occurredAt,
    },
    1,
  );
  await batch.commit();
  return ref.id;
}

export type TransactionPage = {
  transactions: TransactionRecord[];
  /** Pass back in to fetch the next page; null when exhausted. */
  cursor: DocumentSnapshot | null;
};

export async function listTransactionsPage(
  userId: string,
  cursor: DocumentSnapshot | null = null,
  pageSize = 50,
): Promise<TransactionPage> {
  const { db } = requireFirebase();
  const base = query(
    transactionsCollection(db, userId),
    orderBy("occurredAt", "desc"),
    limit(pageSize),
  );
  const result = await getDocs(cursor ? query(base, startAfter(cursor)) : base);
  return {
    transactions: result.docs.map(toRecord),
    cursor:
      result.docs.length === pageSize
        ? result.docs[result.docs.length - 1]
        : null,
  };
}

/**
 * Transactions inside [start, end) — used for the Today card, which needs
 * every entry today even if more than one page was logged. Range + orderBy
 * on the same field needs no composite index.
 */
export async function listTransactionsInRange(
  userId: string,
  start: Date,
  end: Date,
): Promise<TransactionRecord[]> {
  const { db } = requireFirebase();
  const result = await getDocs(
    query(
      transactionsCollection(db, userId),
      where("occurredAt", ">=", Timestamp.fromDate(start)),
      where("occurredAt", "<", Timestamp.fromDate(end)),
      orderBy("occurredAt", "desc"),
    ),
  );
  return result.docs.map(toRecord);
}

/** Full list, page by page. Used only for CSV export, never on dashboard load. */
export async function listAllTransactions(
  userId: string,
): Promise<TransactionRecord[]> {
  const all: TransactionRecord[] = [];
  let cursor: DocumentSnapshot | null = null;
  do {
    const page = await listTransactionsPage(userId, cursor, 500);
    all.push(...page.transactions);
    cursor = page.cursor;
  } while (cursor);
  return all;
}

export async function updateTransaction(
  userId: string,
  transactionId: string,
  input: CreateTransactionInput,
  previous: TransactionRecord,
  previousSavings: { fromIsSavings?: boolean; toIsSavings?: boolean },
) {
  validateTransaction(input);
  const { db } = requireFirebase();
  const occurredAt = input.occurredAt ?? previous.occurredAt;
  const ref = doc(db, "users", userId, "transactions", transactionId);

  const batch = writeBatch(db);
  // Reverse the old movement, then apply the new one: balances and monthly
  // aggregates stay correct even when amount/kind/month/account changes.
  applyEffects(
    batch,
    db,
    userId,
    {
      kind: previous.kind,
      amountMinor: previous.amountMinor,
      fromAccountId: previous.fromAccountId,
      toAccountId: previous.toAccountId,
      fromIsSavings: previousSavings.fromIsSavings,
      toIsSavings: previousSavings.toIsSavings,
      occurredAt: previous.occurredAt,
    },
    -1,
  );
  batch.update(ref, {
    description: input.description.trim(),
    amountMinor: input.amountMinor,
    currency: input.currency ?? "NGN",
    kind: input.kind,
    categoryId: input.kind === "transfer" ? null : input.categoryId ?? null,
    fromAccountId: input.fromAccountId ?? null,
    toAccountId: input.toAccountId ?? null,
    occurredAt: Timestamp.fromDate(occurredAt),
    updatedAt: serverTimestamp(),
    note: input.note?.trim() || null,
  });
  applyEffects(
    batch,
    db,
    userId,
    {
      kind: input.kind,
      amountMinor: input.amountMinor,
      fromAccountId: input.fromAccountId ?? null,
      toAccountId: input.toAccountId ?? null,
      fromIsSavings: input.fromIsSavings,
      toIsSavings: input.toIsSavings,
      occurredAt,
    },
    1,
  );
  await batch.commit();
}

export async function removeTransaction(
  userId: string,
  previous: TransactionRecord,
  previousSavings: { fromIsSavings?: boolean; toIsSavings?: boolean },
) {
  const { db } = requireFirebase();
  const batch = writeBatch(db);
  applyEffects(
    batch,
    db,
    userId,
    {
      kind: previous.kind,
      amountMinor: previous.amountMinor,
      fromAccountId: previous.fromAccountId,
      toAccountId: previous.toAccountId,
      fromIsSavings: previousSavings.fromIsSavings,
      toIsSavings: previousSavings.toIsSavings,
      occurredAt: previous.occurredAt,
    },
    -1,
  );
  batch.delete(doc(db, "users", userId, "transactions", previous.id));
  await batch.commit();
}

/** One read for a month's totals. Returns zeroes for a month with no data. */
export async function getMonthlySummary(
  userId: string,
  month: string,
): Promise<MonthlySummary> {
  const { db } = requireFirebase();
  const snapshot = await getDoc(
    doc(db, "users", userId, "monthlySummaries", month),
  );
  const data = snapshot.data();
  return {
    month,
    incomeMinor: data?.incomeMinor ?? 0,
    expenseMinor: data?.expenseMinor ?? 0,
    savedNetMinor: data?.savedNetMinor ?? 0,
    transactionCount: data?.transactionCount ?? 0,
  };
}

/** All monthly aggregates (one tiny doc per month) for the all-time view. */
export async function listMonthlySummaries(
  userId: string,
): Promise<MonthlySummary[]> {
  const { db } = requireFirebase();
  const result = await getDocs(
    collection(db, "users", userId, "monthlySummaries"),
  );
  return result.docs.map((snapshot) => {
    const data = snapshot.data();
    return {
      month: snapshot.id,
      incomeMinor: data.incomeMinor ?? 0,
      expenseMinor: data.expenseMinor ?? 0,
      savedNetMinor: data.savedNetMinor ?? 0,
      transactionCount: data.transactionCount ?? 0,
    };
  });
}
