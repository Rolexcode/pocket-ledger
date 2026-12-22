import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  writeBatch,
} from "firebase/firestore";
import { requireFirebase } from "./firebase";
import { chunkIds } from "./reset";

/**
 * Dashboard clear-all: delete all transactions + monthly summaries and
 * reset every account balance to zero, in batches under Firestore's
 * 500-write limit. Accounts, categories and the Telegram link stay.
 * (Pending bot confirmations are server-only; the bot's /clearall
 * clears those, and any stale pending entry expires on next use.)
 */
export async function resetLedger(userId: string): Promise<number> {
  const { db } = requireFirebase();
  let deleted = 0;

  for (const sub of ["transactions", "monthlySummaries"] as const) {
    for (;;) {
      const snapshot = await getDocs(
        query(collection(db, "users", userId, sub), limit(400)),
      );
      if (snapshot.empty) break;
      for (const chunk of chunkIds(snapshot.docs)) {
        const batch = writeBatch(db);
        for (const document of chunk) batch.delete(document.ref);
        await batch.commit();
        if (sub === "transactions") deleted += chunk.length;
      }
      if (snapshot.docs.length < 400) break;
    }
  }

  const accounts = await getDocs(
    collection(db, "users", userId, "accounts"),
  );
  for (const chunk of chunkIds(accounts.docs)) {
    const batch = writeBatch(db);
    for (const account of chunk) {
      batch.update(doc(db, "users", userId, "accounts", account.id), {
        balanceMinor: 0,
        openingBalanceMinor: 0,
      });
    }
    await batch.commit();
  }
  return deleted;
}
