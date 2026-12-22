import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/server/firebase-admin";
import { parseTelegramMessage, type ParsedTelegramEntry } from "@/lib/telegram-parse";
import {
  isTelegramSenderAllowed,
  parseAllowedTelegramId,
} from "@/lib/telegram-access";
import { formatMoney } from "@/lib/money";
import { monthKey } from "@/lib/summary";
import { formatTodayMessage } from "@/lib/day";
import { accountBalanceDeltas } from "@/lib/balance";
import { chunkIds } from "@/lib/reset";
import {
  categoriesForEntryKind,
  missingDefaultCategories,
} from "@/lib/category-defaults";
import type { TransactionKind } from "@/lib/types";
import { loadDaySummaries } from "@/lib/server/day-ledger";
import { sendTelegramMessage, telegramApi } from "@/lib/server/telegram";

/**
 * Telegram webhook, hosted inside this Next.js app (one deploy).
 *
 * Flow:
 * 1. User generates a link code in the dashboard and sends "/link CODE".
 *    We map telegramUsers/{telegramId} -> uid. Codes are single-use, 15 min.
 * 2. User sends "bike 100". We parse it, suggest the category last used for
 *    a similar description, and reply with inline buttons. Nothing is
 *    written to the ledger until the user taps Confirm (or picks a category).
 * 3. Confirm writes the transaction and, in the same batch, updates the
 *    account balance and monthly aggregate (read-efficient dashboard).
 *
 * Security: Telegram sends the secret_token configured in setWebhook as the
 * x-telegram-bot-api-secret-token header; we reject anything else.
 *
 * Private single-user mode: when TELEGRAM_ALLOWED_TELEGRAM_ID is set, every
 * update from any other Telegram user is silently ignored (200, no reply,
 * no database access) — messages, link attempts and button callbacks alike.
 * While it is unset, /id replies to a sender with their own numeric ID so
 * the owner can set the allowlist; after that, /id from others is ignored
 * too. Linking stores only telegramId -> uid (+ linkedAt): no Telegram
 * session, password or phone number is ever collected, and the bot can only
 * see messages sent directly to it.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type TelegramUpdate = {
  message?: {
    message_id: number;
    text?: string;
    chat: { id: number };
    from?: { id: number; first_name?: string };
  };
  callback_query?: {
    id: string;
    data?: string;
    from: { id: number };
    message?: { message_id: number; chat: { id: number } };
  };
};

type AccountDoc = {
  id: string;
  name: string;
  kind: string;
  balanceMinor?: number;
  archived?: boolean;
};

type CategoryDoc = {
  id: string;
  name: string;
  kind: string;
  archived?: boolean;
};


const HELP_TEXT = [
  "Pocket Ledger bot — money out, money in, money saved:",
  "",
  "Expense:  bike 100",
  "          20 naira for chewing gum",
  "          spent 20 on chewing gum",
  "Income:   + freelance 35000",
  "          received 5000 from Tunde",
  "Save:     save 5000",
  "          save 5000 from bank",
  "",
  "/balance   account balances",
  "/today     starting balance + today so far",
  "/clearall  delete all entries, balances to zero (asks first)",
  "/help      this message",
  "",
  "Amounts accept 2.5k and 1.2m. I always ask you to confirm before saving — nothing is recorded until you tap.",
].join("\n");

async function loadAccounts(uid: string): Promise<AccountDoc[]> {
  const snapshot = await getAdminDb()
    .collection("users")
    .doc(uid)
    .collection("accounts")
    .get();
  return snapshot.docs
    .map((doc) => ({ id: doc.id, ...(doc.data() as Omit<AccountDoc, "id">) }))
    .filter((account) => !account.archived);
}

async function loadCategories(uid: string): Promise<CategoryDoc[]> {
  const db = getAdminDb();
  const collection = db.collection("users").doc(uid).collection("categories");
  const snapshot = await collection.get();
  const all = snapshot.docs.map((doc) => ({
    id: doc.id,
    ...(doc.data() as Omit<CategoryDoc, "id">),
  }));

  // Non-destructive backfill: a user with no active income categories
  // gets the income starters seeded here, so income entries always have
  // real category buttons. Archived names are never resurrected.
  const missing = missingDefaultCategories(
    all.map((c) => ({
      name: c.name,
      kind: c.kind as "expense" | "income",
      archived: Boolean(c.archived),
    })),
  );
  if (missing.length > 0) {
    const batch = db.batch();
    const created: CategoryDoc[] = [];
    let position = all.length + 1;
    for (const category of missing) {
      const ref = collection.doc();
      batch.set(ref, {
        name: category.name,
        kind: category.kind,
        color: "#6B8F79",
        icon: "circle",
        position: position++,
        archived: false,
      });
      created.push({ id: ref.id, name: category.name, kind: category.kind });
    }
    await batch.commit();
    all.push(...created);
  }
  return all.filter((category) => !category.archived);
}

function resolveAccount(
  accounts: AccountDoc[],
  name: string | null,
  fallbackKind: string,
): AccountDoc | null {
  if (name) {
    const wanted = name.trim().toLowerCase();
    const exact = accounts.find((a) => a.name.toLowerCase() === wanted);
    if (exact) return exact;
    const byKind = accounts.find((a) => a.kind === wanted);
    if (byKind) return byKind;
    const partial = accounts.find((a) =>
      a.name.toLowerCase().includes(wanted),
    );
    if (partial) return partial;
  }
  return (
    accounts.find((a) => a.kind === fallbackKind) ?? accounts[0] ?? null
  );
}

/** Category last used for a similar description, for one-tap confirmation. */
async function suggestCategory(
  uid: string,
  entry: ParsedTelegramEntry,
  categories: CategoryDoc[],
): Promise<CategoryDoc | null> {
  // Suggestion memory is per-kind: an expense category is never
  // suggested for income, and vice versa.
  const relevant =
    entry.kind === "transfer"
      ? []
      : categoriesForEntryKind(
          categories.map((c) => ({
            ...c,
            kind: c.kind as "expense" | "income",
            archived: Boolean(c.archived),
          })),
          entry.kind,
        );
  if (relevant.length === 0) return null;

  // Bounded read: only the 50 most recent transactions, only on bot entry.
  const recent = await getAdminDb()
    .collection("users")
    .doc(uid)
    .collection("transactions")
    .orderBy("occurredAt", "desc")
    .limit(50)
    .get();

  const wanted = entry.description.trim().toLowerCase();
  for (const doc of recent.docs) {
    const data = doc.data();
    if (
      data.kind === entry.kind &&
      typeof data.description === "string" &&
      data.description.trim().toLowerCase() === wanted &&
      data.categoryId
    ) {
      const match = relevant.find((c) => c.id === data.categoryId);
      if (match) return match;
    }
  }
  return relevant[0];
}

async function handleLink(chatId: number, telegramId: number, code: string) {
  const db = getAdminDb();
  const codeRef = db.collection("telegramLinkCodes").doc(code);
  const snapshot = await codeRef.get();
  const data = snapshot.data();

  if (
    !snapshot.exists ||
    !data ||
    data.used ||
    (data.expiresAt as Timestamp).toMillis() < Date.now()
  ) {
    await sendTelegramMessage(
      chatId,
      "That link code is invalid or expired. Generate a fresh one in the Pocket Ledger dashboard (Telegram bot section) and send /link CODE again.",
    );
    return;
  }

  const batch = db.batch();
  batch.set(db.collection("telegramUsers").doc(String(telegramId)), {
    uid: data.uid,
    linkedAt: FieldValue.serverTimestamp(),
  });
  batch.update(codeRef, { used: true });
  await batch.commit();

  await sendTelegramMessage(
    chatId,
    `Linked. Send me entries like "bike 100" and I'll record them after you confirm.\n\n${HELP_TEXT}`,
  );
}

async function handleEntry(
  chatId: number,
  telegramId: number,
  uid: string,
  entry: ParsedTelegramEntry,
) {
  const db = getAdminDb();
  const [accounts, categories] = await Promise.all([
    loadAccounts(uid),
    loadCategories(uid),
  ]);

  if (accounts.length === 0) {
    await sendTelegramMessage(
      chatId,
      "You have no accounts yet. Open the dashboard once so your Cash, Bank and Savings accounts are created, then try again.",
    );
    return;
  }

  const fromAccount =
    entry.kind === "income"
      ? null
      : resolveAccount(accounts, entry.fromAccountName, "cash");
  const toAccount =
    entry.kind === "expense"
      ? null
      : resolveAccount(
          accounts,
          entry.toAccountName,
          entry.kind === "transfer" ? "savings" : "bank",
        );

  if (
    (entry.kind !== "income" && !fromAccount) ||
    (entry.kind !== "expense" && !toAccount) ||
    (entry.kind === "transfer" && fromAccount?.id === toAccount?.id)
  ) {
    await sendTelegramMessage(
      chatId,
      `I couldn't match those accounts. Your accounts: ${accounts.map((a) => a.name).join(", ")}. Try "save 5000 from ${accounts[0].name}".`,
    );
    return;
  }

  const suggested =
    entry.kind === "transfer"
      ? null
      : await suggestCategory(uid, entry, categories);

  const pendingRef = db.collection("telegramPending").doc(String(telegramId));
  await pendingRef.set({
    uid,
    kind: entry.kind,
    description: entry.description,
    amountMinor: entry.amountMinor,
    categoryId: suggested?.id ?? null,
    fromAccountId: fromAccount?.id ?? null,
    toAccountId: toAccount?.id ?? null,
    fromIsSavings: fromAccount?.kind === "savings",
    toIsSavings: toAccount?.kind === "savings",
    createdAt: FieldValue.serverTimestamp(),
  });

  const isSave = entry.kind === "transfer" && toAccount?.kind === "savings";
  const summaryLine =
    entry.kind === "transfer"
      ? isSave
        ? `Save ${formatMoney(entry.amountMinor)} from ${fromAccount?.name} into ${toAccount?.name}`
        : `Move ${formatMoney(entry.amountMinor)} from ${fromAccount?.name} to ${toAccount?.name}`
      : `${entry.kind === "income" ? "Income" : "Expense"} — ${formatMoney(entry.amountMinor)} · ${entry.description}`;

  const buttons: Array<Array<{ text: string; callback_data: string }>> = [];
  if (entry.kind === "transfer") {
    buttons.push([
      {
        text: isSave ? "✅ Confirm save" : "✅ Confirm move",
        callback_data: "confirm",
      },
      { text: "✖️ Cancel", callback_data: "cancel" },
    ]);
  } else {
    if (suggested) {
      buttons.push([
        {
          text: `✅ ${suggested.name}`,
          callback_data: `cat:${suggested.id}`,
        },
      ]);
    }
    const others = categories
      .filter(
        (c) =>
          entry.kind !== "transfer" &&
          c.kind === entry.kind &&
          c.id !== suggested?.id,
      )
      .slice(0, 6);
    for (let i = 0; i < others.length; i += 2) {
      buttons.push(
        others.slice(i, i + 2).map((category) => ({
          text: category.name,
          callback_data: `cat:${category.id}`,
        })),
      );
    }
    buttons.push([{ text: "✖️ Cancel", callback_data: "cancel" }]);
  }

  await sendTelegramMessage(
    chatId,
    entry.kind === "transfer"
      ? `${summaryLine}\nConfirm?`
      : `${summaryLine}\nCategory? Tap to save as ${entry.kind}.`,
    { inline_keyboard: buttons },
  );
}

async function confirmPending(
  chatId: number,
  telegramId: number,
  categoryId: string | null,
) {
  const db = getAdminDb();
  const pendingRef = db.collection("telegramPending").doc(String(telegramId));
  const snapshot = await pendingRef.get();
  const pending = snapshot.data();
  if (!snapshot.exists || !pending) {
    await sendTelegramMessage(chatId, "Nothing waiting to confirm. Send an entry like \"bike 100\".");
    return;
  }

  const uid = pending.uid as string;
  const occurredAt = new Date();
  const amountMinor = pending.amountMinor as number;
  const kind = pending.kind as string;

  const batch = db.batch();
  const txRef = db
    .collection("users")
    .doc(uid)
    .collection("transactions")
    .doc();
  batch.set(txRef, {
    userId: uid,
    description: pending.description,
    amountMinor,
    currency: "NGN",
    kind,
    categoryId: kind === "transfer" ? null : categoryId ?? pending.categoryId ?? null,
    fromAccountId: pending.fromAccountId ?? null,
    toAccountId: pending.toAccountId ?? null,
    occurredAt: Timestamp.fromDate(occurredAt),
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
    note: null,
    source: "telegram",
  });

  for (const delta of accountBalanceDeltas({
    kind: kind as TransactionKind,
    amountMinor,
    fromAccountId: pending.fromAccountId ?? null,
    toAccountId: pending.toAccountId ?? null,
  })) {
    batch.update(
      db.collection("users").doc(uid).collection("accounts").doc(delta.accountId),
      { balanceMinor: FieldValue.increment(delta.deltaMinor) },
    );
  }

  const month = monthKey(occurredAt);
  const savedNet =
    kind === "transfer"
      ? (pending.toIsSavings ? amountMinor : 0) -
        (pending.fromIsSavings ? amountMinor : 0)
      : 0;
  batch.set(
    db.collection("users").doc(uid).collection("monthlySummaries").doc(month),
    {
      month,
      incomeMinor: FieldValue.increment(kind === "income" ? amountMinor : 0),
      expenseMinor: FieldValue.increment(kind === "expense" ? amountMinor : 0),
      savedNetMinor: FieldValue.increment(savedNet),
      transactionCount: FieldValue.increment(1),
    },
    { merge: true },
  );

  batch.delete(pendingRef);
  await batch.commit();

  const kindLabel =
    kind === "transfer"
      ? pending.toIsSavings
        ? "Save"
        : "Moved"
      : kind === "income"
        ? "Income"
        : "Expense";
  await sendTelegramMessage(
    chatId,
    `Saved: ${kindLabel} — ${formatMoney(amountMinor)} · ${pending.description}.`,
  );
}

/** Clear-all: entries + summaries deleted, balances zeroed, link kept. */
async function resetLedgerServer(uid: string, telegramId: number) {
  const db = getAdminDb();
  let deleted = 0;
  for (const sub of ["transactions", "monthlySummaries"] as const) {
    for (;;) {
      const snapshot = await db
        .collection("users").doc(uid).collection(sub).limit(400).get();
      if (snapshot.empty) break;
      for (const chunk of chunkIds(snapshot.docs)) {
        const batch = db.batch();
        for (const document of chunk) batch.delete(document.ref);
        await batch.commit();
        if (sub === "transactions") deleted += chunk.length;
      }
      if (snapshot.docs.length < 400) break;
    }
  }
  const accounts = await db
    .collection("users").doc(uid).collection("accounts").get();
  for (const chunk of chunkIds(accounts.docs)) {
    const batch = db.batch();
    for (const account of chunk) {
      batch.update(account.ref, { balanceMinor: 0, openingBalanceMinor: 0 });
    }
    await batch.commit();
  }
  await db.collection("telegramPending").doc(String(telegramId)).delete();
  return deleted;
}

export async function POST(request: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (
    secret &&
    request.headers.get("x-telegram-bot-api-secret-token") !== secret
  ) {
    return new Response("Forbidden", { status: 403 });
  }

  let update: TelegramUpdate;
  try {
    update = (await request.json()) as TelegramUpdate;
  } catch {
    return new Response("Bad request", { status: 400 });
  }

  // Private single-user gate: with an allowlist set, anyone else gets
  // silence — no reply, no callback answer, no database access.
  const allowedId = parseAllowedTelegramId(
    process.env.TELEGRAM_ALLOWED_TELEGRAM_ID,
  );
  const senderId =
    update.callback_query?.from.id ?? update.message?.from?.id;
  if (
    senderId === undefined ||
    !isTelegramSenderAllowed(senderId, allowedId)
  ) {
    return Response.json({ ok: true });
  }

  try {
    if (update.callback_query) {
      const callback = update.callback_query;
      const chatId = callback.message?.chat.id ?? callback.from.id;
      const data = callback.data ?? "";
      await telegramApi("answerCallbackQuery", {
        callback_query_id: callback.id,
      });
      if (data === "clearall-confirm" || data === "clearall-cancel") {
        if (data === "clearall-cancel") {
          await sendTelegramMessage(chatId, "Cancelled. Nothing was cleared.");
        } else {
          const linkSnapshot = await getAdminDb()
            .collection("telegramUsers")
            .doc(String(callback.from.id))
            .get();
          const uid = linkSnapshot.data()?.uid as string | undefined;
          if (!uid) {
            await sendTelegramMessage(chatId, "Not linked — nothing cleared.");
          } else {
            const deleted = await resetLedgerServer(uid, callback.from.id);
            await sendTelegramMessage(
              chatId,
              `Cleared. ${deleted} ${deleted === 1 ? "entry" : "entries"} deleted, all balances are now ₦0. Accounts, categories and this link are kept. Start entering real values.`,
            );
          }
        }
      } else if (data === "cancel") {
        await getAdminDb()
          .collection("telegramPending")
          .doc(String(callback.from.id))
          .delete();
        await sendTelegramMessage(chatId, "Cancelled. Nothing was saved.");
      } else if (data === "confirm") {
        await confirmPending(chatId, callback.from.id, null);
      } else if (data.startsWith("cat:")) {
        await confirmPending(chatId, callback.from.id, data.slice(4));
      }
      return Response.json({ ok: true });
    }

    const message = update.message;
    if (!message?.text || !message.from) {
      return Response.json({ ok: true });
    }
    const chatId = message.chat.id;
    const telegramId = message.from.id;
    const command = parseTelegramMessage(message.text);

    // /id needs no link and no database: it only tells the sender their
    // own numeric ID, so the owner can set TELEGRAM_ALLOWED_TELEGRAM_ID.
    // (With the allowlist set, non-owners never reach this — see gate above.)
    if (command.type === "id") {
      await sendTelegramMessage(
        chatId,
        `Your numeric Telegram ID is ${telegramId}.\n\nTo make this bot private to you, set TELEGRAM_ALLOWED_TELEGRAM_ID=${telegramId} in your host's environment variables and redeploy. After that, the bot ignores everyone else completely.`,
      );
      return Response.json({ ok: true });
    }

    if (command.type === "unlink") {
      const db = getAdminDb();
      await Promise.all([
        db.collection("telegramUsers").doc(String(telegramId)).delete(),
        db.collection("telegramPending").doc(String(telegramId)).delete(),
      ]);
      await sendTelegramMessage(
        chatId,
        "Unlinked. This Telegram account is no longer connected to Pocket Ledger, and any entry waiting for confirmation was discarded. Your ledger data is untouched. Send /link CODE from the dashboard to reconnect.",
      );
      return Response.json({ ok: true });
    }

    if (command.type === "link") {
      await handleLink(chatId, telegramId, command.code);
      return Response.json({ ok: true });
    }

    const linkSnapshot = await getAdminDb()
      .collection("telegramUsers")
      .doc(String(telegramId))
      .get();
    const uid = linkSnapshot.data()?.uid as string | undefined;

    if (!uid) {
      await sendTelegramMessage(
        chatId,
        "This Telegram account is not linked yet. Open Pocket Ledger, sign in with Google, generate a link code in the Telegram bot section, then send me /link CODE.",
      );
      return Response.json({ ok: true });
    }

    switch (command.type) {
      case "start":
      case "help":
        await sendTelegramMessage(chatId, HELP_TEXT);
        break;
      case "balance": {
        const accounts = await loadAccounts(uid);
        const lines = accounts.map(
          (a) => `${a.name}: ${formatMoney(a.balanceMinor ?? 0)}`,
        );
        await sendTelegramMessage(chatId, lines.join("\n") || "No accounts yet.");
        break;
      }
      case "today": {
        const { today } = await loadDaySummaries(uid);
        await sendTelegramMessage(chatId, formatTodayMessage(today));
        break;
      }
      case "clearall":
        await sendTelegramMessage(
          chatId,
          "Clear ALL entries and reset every balance to ₦0? Accounts, categories and this link stay. This cannot be undone.",
          {
            inline_keyboard: [
              [
                { text: "🗑 Yes, clear all", callback_data: "clearall-confirm" },
                { text: "✖️ Keep my entries", callback_data: "clearall-cancel" },
              ],
            ],
          },
        );
        break;
      case "entry":
        await handleEntry(chatId, telegramId, uid, command.entry);
        break;
      default:
        await sendTelegramMessage(
          chatId,
          `I didn't understand that.\n\n${HELP_TEXT}`,
        );
    }
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Telegram webhook error", error);
    // Return 200 so Telegram does not retry-storm; the error is logged.
    return Response.json({ ok: true });
  }
}
