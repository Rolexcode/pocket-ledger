import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { requireFirebase } from "./firebase";
import type { LedgerAccount } from "./types";

export async function listAccounts(userId: string): Promise<LedgerAccount[]> {
  const { db } = requireFirebase();
  const result = await getDocs(
    query(
      collection(db, "users", userId, "accounts"),
      orderBy("name", "asc"),
    ),
  );

  return result.docs.map((item) => {
    const data = item.data();
    return {
      id: item.id,
      ...data,
      balanceMinor: data.balanceMinor ?? data.openingBalanceMinor ?? 0,
    };
  }) as LedgerAccount[];
}

export async function saveAccount(
  userId: string,
  account: {
    id?: string;
    name: string;
    kind: LedgerAccount["kind"];
    openingBalanceMinor?: number;
    /** Explicit current balance; defaults to opening balance for new accounts. */
    balanceMinor?: number;
    currency?: string;
  },
) {
  const name = account.name.trim();
  if (!name) throw new Error("Account name cannot be empty.");

  const { db } = requireFirebase();
  const ref = account.id
    ? doc(db, "users", userId, "accounts", account.id)
    : doc(collection(db, "users", userId, "accounts"));

  await setDoc(
    ref,
    {
      name,
      kind: account.kind,
      openingBalanceMinor: account.openingBalanceMinor ?? 0,
      ...(account.balanceMinor !== undefined
        ? { balanceMinor: account.balanceMinor }
        : account.id
          ? {}
          : { balanceMinor: account.openingBalanceMinor ?? 0 }),
      currency: account.currency ?? "NGN",
      archived: false,
    },
    { merge: true },
  );

  return ref.id;
}

export async function archiveAccount(userId: string, accountId: string) {
  const { db } = requireFirebase();
  await updateDoc(doc(db, "users", userId, "accounts", accountId), {
    archived: true,
  });
}
