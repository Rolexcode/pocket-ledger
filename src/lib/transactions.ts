import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
} from "firebase/firestore";
import { requireFirebase } from "./firebase";
import type { CreateTransactionInput, TransactionRecord } from "./types";

function transactionsCollection(userId: string) {
  const { db } = requireFirebase();
  return collection(db, "users", userId, "transactions");
}

function validateTransaction(input: CreateTransactionInput) {
  if (!input.description.trim()) {
    throw new Error("Add a description for this transaction.");
  }

  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    throw new Error("Amount must be a positive whole number of minor currency units.");
  }

  if (input.kind === "transfer" && (!input.fromAccountId || !input.toAccountId)) {
    throw new Error("Choose both the account money leaves and the account it enters.");
  }

  if (
    input.kind === "transfer" &&
    input.fromAccountId === input.toAccountId
  ) {
    throw new Error("A transfer must move money between two different accounts.");
  }
}

export async function createTransaction(
  userId: string,
  input: CreateTransactionInput,
): Promise<string> {
  validateTransaction(input);
  const collectionRef = transactionsCollection(userId);

  const result = await addDoc(collectionRef, {
    userId,
    description: input.description.trim(),
    amountMinor: input.amountMinor,
    currency: input.currency ?? "NGN",
    kind: input.kind,
    categoryId: input.kind === "transfer" ? null : input.categoryId ?? null,
    fromAccountId: input.fromAccountId ?? null,
    toAccountId: input.toAccountId ?? null,
    occurredAt: Timestamp.fromDate(input.occurredAt ?? new Date()),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    note: input.note?.trim() || null,
    source: input.source ?? "web",
  });

  return result.id;
}

export async function listTransactions(
  userId: string,
): Promise<TransactionRecord[]> {
  const result = await getDocs(
    query(transactionsCollection(userId), orderBy("occurredAt", "desc")),
  );

  return result.docs.map((snapshot) => {
    const data = snapshot.data();
    return {
      id: snapshot.id,
      userId: data.userId,
      description: data.description,
      amountMinor: data.amountMinor,
      currency: data.currency,
      kind: data.kind,
      categoryId: data.categoryId ?? null,
      fromAccountId: data.fromAccountId ?? null,
      toAccountId: data.toAccountId ?? null,
      occurredAt: (data.occurredAt as Timestamp).toDate(),
      createdAt: (data.createdAt as Timestamp | undefined)?.toDate() ?? new Date(),
      updatedAt: (data.updatedAt as Timestamp | undefined)?.toDate() ?? new Date(),
      note: data.note ?? null,
      source: data.source ?? "web",
    } as TransactionRecord;
  });
}

export async function updateTransaction(
  userId: string,
  transactionId: string,
  input: CreateTransactionInput,
) {
  validateTransaction(input);
  const { db } = requireFirebase();

  await updateDoc(doc(db, "users", userId, "transactions", transactionId), {
    description: input.description.trim(),
    amountMinor: input.amountMinor,
    currency: input.currency ?? "NGN",
    kind: input.kind,
    categoryId: input.kind === "transfer" ? null : input.categoryId ?? null,
    fromAccountId: input.fromAccountId ?? null,
    toAccountId: input.toAccountId ?? null,
    occurredAt: Timestamp.fromDate(input.occurredAt ?? new Date()),
    updatedAt: serverTimestamp(),
    note: input.note?.trim() || null,
    source: input.source ?? "web",
  });
}

export async function removeTransaction(userId: string, transactionId: string) {
  const { db } = requireFirebase();
  await deleteDoc(doc(db, "users", userId, "transactions", transactionId));
}
