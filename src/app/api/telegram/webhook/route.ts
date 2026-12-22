import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/server/firebase-admin";
import { parseTelegramMessage, type ParsedTelegramEntry } from "@/lib/telegram-parse";
import {
  isTelegramSenderAllowed,
  parseAllowedTelegramId,
} from "@/lib/telegram-access";
import { formatMoney } from "@/lib/money";
import { monthKey } from "@/lib/summary";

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

async function telegramApi(method: string, payload: Record<string, unknown>) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not set.");
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    console.error(`Telegram ${method} failed: ${response.status}`);
  }
  return response;
}

function sendMessage(
  chatId: number,
  text: string,
  replyMarkup?: Record<string, unknown>,
) {
  return telegramApi("sendMessage", {
    chat_id: chatId,
    text,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

const HELP_TEXT = [
  "Pocket Ledger bot — record money as it happens:",
  "",
  "bike 100            expense",
  "pure water 200      expense",
  "+ freelance 35000   income",
  "income salary 250k  income",
  "save 5000           move cash to savings",
  "transfer 5000 from bank to savings",
  "/balance            account balances",
  "/id                 your numeric Telegram ID",
  "/unlink             disconnect this Telegram account",
  "",
  "Amounts accept 2.5k and 1.2m. I always ask you to confirm the category before saving.",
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
  const snapshot = await getAdminDb()
    .collection("users")
    .doc(uid)
    .collection("categories")
    .get();
  return snapshot.docs
    .map((doc) => ({ id: doc.id, ...(doc.data() as Omit<CategoryDoc, "id">) }))
    .filter((category) => !category.archived);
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
  const relevant = categories.filter((c) => c.kind === entry.kind);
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
    await sendMessage(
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

  await sendMessage(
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
    await sendMessage(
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
    await sendMessage(
      chatId,
      `I couldn't match those accounts. Your accounts: ${accounts.map((a) => a.name).join(", ")}. Try "transfer 5000 from ${accounts[0].name} to ${accounts[accounts.length - 1].name}".`,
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

  const summaryLine =
    entry.kind === "transfer"
      ? `${formatMoney(entry.amountMinor)} from ${fromAccount?.name} to ${toAccount?.name}`
      : `${entry.description} — ${formatMoney(entry.amountMinor)} (${entry.kind})`;

  const buttons: Array<Array<{ text: string; callback_data: string }>> = [];
  if (entry.kind === "transfer") {
    buttons.push([
      { text: "✅ Confirm transfer", callback_data: "confirm" },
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
      .filter((c) => c.kind === entry.kind && c.id !== suggested?.id)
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

  await sendMessage(
    chatId,
    entry.kind === "transfer"
      ? `${summaryLine}\nConfirm?`
      : `${summaryLine}\nCategory? Tap to save.`,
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
    await sendMessage(chatId, "Nothing waiting to confirm. Send an entry like \"bike 100\".");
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

  const accountRef = (accountId: string) =>
    db.collection("users").doc(uid).collection("accounts").doc(accountId);
  if (kind === "expense" && pending.fromAccountId) {
    batch.update(accountRef(pending.fromAccountId), {
      balanceMinor: FieldValue.increment(-amountMinor),
    });
  }
  if (kind === "income" && pending.toAccountId) {
    batch.update(accountRef(pending.toAccountId), {
      balanceMinor: FieldValue.increment(amountMinor),
    });
  }
  if (kind === "transfer") {
    if (pending.fromAccountId) {
      batch.update(accountRef(pending.fromAccountId), {
        balanceMinor: FieldValue.increment(-amountMinor),
      });
    }
    if (pending.toAccountId) {
      batch.update(accountRef(pending.toAccountId), {
        balanceMinor: FieldValue.increment(amountMinor),
      });
    }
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

  await sendMessage(
    chatId,
    `Saved: ${pending.description} — ${formatMoney(amountMinor)} (${kind}).`,
  );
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
      if (data === "cancel") {
        await getAdminDb()
          .collection("telegramPending")
          .doc(String(callback.from.id))
          .delete();
        await sendMessage(chatId, "Cancelled. Nothing was saved.");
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
      await sendMessage(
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
      await sendMessage(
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
      await sendMessage(
        chatId,
        "This Telegram account is not linked yet. Open Pocket Ledger, sign in with Google, generate a link code in the Telegram bot section, then send me /link CODE.",
      );
      return Response.json({ ok: true });
    }

    switch (command.type) {
      case "start":
      case "help":
        await sendMessage(chatId, HELP_TEXT);
        break;
      case "balance": {
        const accounts = await loadAccounts(uid);
        const lines = accounts.map(
          (a) => `${a.name}: ${formatMoney(a.balanceMinor ?? 0)}`,
        );
        await sendMessage(chatId, lines.join("\n") || "No accounts yet.");
        break;
      }
      case "entry":
        await handleEntry(chatId, telegramId, uid, command.entry);
        break;
      default:
        await sendMessage(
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
