import { parseAmountToMinor } from "./money";
import type { TransactionKind } from "./types";

export type ParsedTelegramEntry = {
  kind: TransactionKind;
  description: string;
  amountMinor: number;
  /** Account names as typed, resolved against the user's accounts server-side. */
  fromAccountName: string | null;
  toAccountName: string | null;
};

export type TelegramCommand =
  | { type: "start" }
  | { type: "help" }
  | { type: "id" }
  | { type: "unlink" }
  | { type: "link"; code: string }
  | { type: "balance" }
  | { type: "today" }
  | { type: "clearall" }
  | { type: "entry"; entry: ParsedTelegramEntry }
  | { type: "unknown"; text: string };

// Amount as it appears inside a sentence: 20, ₦20, 20 naira, 2.5k, 1,500
const AMOUNT_SRC = String.raw`(?:₦|ngn\s*)?\d[\d,]*(?:\.\d+)?[km]?(?:\s*(?:naira|ngn))?`;

function cleanDescription(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^(?:for|on)\s+/i, "")
    .replace(/[.!]+$/, "")
    .trim();
  // A lone connector word is not a description ("for 20" is ambiguous).
  return /^(?:for|on|from)$/i.test(cleaned) ? "" : cleaned;
}

function entry(
  kind: TransactionKind,
  description: string,
  amountText: string,
): TelegramCommand | null {
  const amountMinor = parseAmountToMinor(
    amountText.replace(/\s*(?:naira|ngn)$/i, ""),
  );
  const cleaned = cleanDescription(description);
  if (!amountMinor || !cleaned || /^\d/.test(cleaned)) return null;
  return {
    type: "entry",
    entry: {
      kind,
      description: cleaned,
      amountMinor,
      fromAccountName: kind === "expense" ? "cash" : null,
      toAccountName: kind === "income" ? "bank" : null,
    },
  };
}

/**
 * Parse a Telegram message into a command or a ledger entry.
 *
 * Entry formats (natural phrasing welcome — confirm tap still required):
 *   bike 100 / bike 100 naira         -> expense
 *   20 naira for chewing gum          -> expense
 *   chewing gum for 20 naira          -> expense
 *   spent 20 on chewing gum           -> expense
 *   bought chewing gum for 20         -> expense
 *   paid 500 for bike                 -> expense
 *   ₦20 chewing gum                   -> expense
 *   + freelance 35000                 -> income
 *   income salary 250000              -> income
 *   received 5000 from Tunde          -> income
 *   Tunde sent me 5000                -> income
 *   save 5000                         -> set aside cash -> savings
 *   save 5000 from bank               -> set aside bank -> savings
 *   transfer 5000 from cash to savings -> legacy wording, still parses
 *                                         (not advertised in help)
 */
export function parseTelegramMessage(raw: string): TelegramCommand {
  const text = (raw ?? "").trim();
  if (!text) return { type: "unknown", text };

  const lower = text.toLowerCase();

  // Commands may arrive as "/id" or "/id@your_bot" (group-style suffix).
  const commandWord = lower.split(/\s+/)[0].replace(/@.*$/, "");
  if (commandWord === "/start") return { type: "start" };
  if (commandWord === "/help") return { type: "help" };
  if (commandWord === "/balance") return { type: "balance" };
  if (commandWord === "/today") return { type: "today" };
  if (commandWord === "/clearall") return { type: "clearall" };
  if (commandWord === "/id" || commandWord === "/whoami") return { type: "id" };
  if (commandWord === "/unlink") return { type: "unlink" };

  const linkMatch = text.match(/^\/link\s+([A-Za-z0-9-]{4,32})$/i);
  if (linkMatch) return { type: "link", code: linkMatch[1].toUpperCase() };
  if (lower.startsWith("/link")) return { type: "unknown", text };
  if (lower.startsWith("/")) return { type: "unknown", text };

  // Legacy wording kept for backward compatibility; help shows save only.
  const transferMatch = text.match(
    /^transfer\s+(.+?)\s+from\s+(.+?)\s+to\s+(.+)$/i,
  );
  if (transferMatch) {
    const amountMinor = parseAmountToMinor(transferMatch[1]);
    if (amountMinor) {
      return {
        type: "entry",
        entry: {
          kind: "transfer",
          description:
            transferMatch[3].trim().toLowerCase() === "savings"
              ? "Savings"
              : `Moved to ${transferMatch[3].trim()}`,
          amountMinor,
          fromAccountName: transferMatch[2].trim(),
          toAccountName: transferMatch[3].trim(),
        },
      };
    }
    return { type: "unknown", text };
  }

  // save 5000 [from bank]
  const saveMatch = text.match(/^save\s+(.+?)(?:\s+from\s+(.+))?$/i);
  if (saveMatch) {
    const amountMinor = parseAmountToMinor(saveMatch[1]);
    if (amountMinor) {
      return {
        type: "entry",
        entry: {
          kind: "transfer",
          description: "Savings",
          amountMinor,
          fromAccountName: saveMatch[2]?.trim() ?? "cash",
          toAccountName: "savings",
        },
      };
    }
    return { type: "unknown", text };
  }


  // Natural phrasing. Every match still goes through category suggestion
  // and one-tap confirm in the webhook — parsing never saves by itself.
  const sentMe = text.match(
    new RegExp(`^(.+?)\\s+sent\\s+(?:me\\s+)?(${AMOUNT_SRC})$`, "i"),
  );
  if (sentMe) {
    const parsed = entry("income", sentMe[1], sentMe[2]);
    if (parsed) return parsed;
  }

  const received = text.match(
    new RegExp(
      `^(?:received|got|earned)\\s+(${AMOUNT_SRC})(?:\\s+from\\s+(.+))?$`,
      "i",
    ),
  );
  if (received) {
    const parsed = entry("income", received[2] ?? "Income", received[1]);
    if (parsed) return parsed;
  }


  // Direction is explicit in these phrases — never infer it from word
  // order alone. "Tunde sent me 2k" is income; "sent Tunde 2k" is expense.
  const creditAlert = text.match(
    new RegExp(
      `^credit\\s+alert\\s+(${AMOUNT_SRC})(?:\\s+from\\s+(.+))?$`,
      "i",
    ),
  );
  if (creditAlert) {
    const parsed = entry("income", creditAlert[2] ?? "Credit alert", creditAlert[1]);
    if (parsed) return parsed;
  }

  const plusAmount = text.match(
    new RegExp(`^\\+\\s*(${AMOUNT_SRC})(?:\\s+(.+))?$`, "i"),
  );
  if (plusAmount) {
    const parsed = entry("income", plusAmount[2] ?? "Income", plusAmount[1]);
    if (parsed) return parsed;
  }

  const sentTo = text.match(
    new RegExp(`^sent\\s+(${AMOUNT_SRC})\\s+to\\s+(.+)$`, "i"),
  );
  if (sentTo) {
    const parsed = entry("expense", sentTo[2], sentTo[1]);
    if (parsed) return parsed;
  }

  const sentPerson = text.match(
    new RegExp(`^(?:sent|paid|gave)\\s+(.+?)\\s+(${AMOUNT_SRC})$`, "i"),
  );
  if (sentPerson) {
    const parsed = entry("expense", sentPerson[1], sentPerson[2]);
    if (parsed) return parsed;
  }

  const spentPaid = text.match(
    new RegExp(`^(?:spent|paid)\\s+(${AMOUNT_SRC})\\s+(?:on|for)\\s+(.+)$`, "i"),
  );
  if (spentPaid) {
    const parsed = entry("expense", spentPaid[2], spentPaid[1]);
    if (parsed) return parsed;
  }

  const bought = text.match(
    new RegExp(`^bought\\s+(.+?)\\s+(?:for\\s+)?(${AMOUNT_SRC})$`, "i"),
  );
  if (bought) {
    const parsed = entry("expense", bought[1], bought[2]);
    if (parsed) return parsed;
  }

  // Amount first: "20 naira for chewing gum", "20 for chewing gum",
  // "₦20 chewing gum".
  const amountFirst = text.match(
    new RegExp(`^(${AMOUNT_SRC})\\s+(?:for\\s+|on\\s+)?(.+)$`, "i"),
  );
  if (amountFirst && !/^\+/.test(text)) {
    const parsed = entry("expense", amountFirst[2], amountFirst[1]);
    if (parsed) return parsed;
  }

  // income: "+ freelance 35000" or "income salary 250000"
  let kind: TransactionKind = "expense";
  let body = text;
  if (body.startsWith("+")) {
    kind = "income";
    body = body.slice(1).trim();
  } else if (/^income\s+/i.test(body)) {
    kind = "income";
    body = body.replace(/^income\s+/i, "").trim();
  }

  // Description first, amount last: "bike 100", "bike 100 naira",
  // "chewing gum for 20 naira".
  const descFirst = body.match(
    new RegExp(`^(.+?)(?:\\s+for)?\\s+(${AMOUNT_SRC})$`, "i"),
  );
  if (!descFirst) return { type: "unknown", text };

  const amountMinor = parseAmountToMinor(
    descFirst[2].replace(/\s*(?:naira|ngn)$/i, ""),
  );
  if (!amountMinor) return { type: "unknown", text };

  const description = cleanDescription(descFirst[1]);
  if (!description || /^\d/.test(description)) {
    return { type: "unknown", text };
  }

  return {
    type: "entry",
    entry: {
      kind,
      description,
      amountMinor,
      fromAccountName: kind === "expense" ? "cash" : null,
      toAccountName: kind === "income" ? "bank" : null,
    },
  };
}
