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
  | { type: "entry"; entry: ParsedTelegramEntry }
  | { type: "unknown"; text: string };

const AMOUNT_TOKEN = /^(?:₦|ngn)?\s*\d[\d,]*(?:\.\d+)?[km]?$/i;

/**
 * Parse a Telegram message into a command or a ledger entry.
 *
 * Entry formats:
 *   bike 100                          -> expense
 *   pure water 200                    -> expense
 *   + freelance 35000                 -> income
 *   income salary 250000              -> income
 *   transfer 5000 from cash to savings
 *   save 5000                         -> transfer cash -> savings
 *   save 5000 from bank               -> transfer bank -> savings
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
  if (commandWord === "/id" || commandWord === "/whoami") return { type: "id" };
  if (commandWord === "/unlink") return { type: "unlink" };

  const linkMatch = text.match(/^\/link\s+([A-Za-z0-9-]{4,32})$/i);
  if (linkMatch) return { type: "link", code: linkMatch[1].toUpperCase() };
  if (lower.startsWith("/link")) return { type: "unknown", text };
  if (lower.startsWith("/")) return { type: "unknown", text };

  // transfer 5000 from cash to savings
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
          description: `Transfer to ${transferMatch[3].trim()}`,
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

  // Amount is the last token; everything before it is the description.
  const tokens = body.split(/\s+/);
  if (tokens.length < 2) return { type: "unknown", text };

  const last = tokens[tokens.length - 1];
  if (!AMOUNT_TOKEN.test(last)) return { type: "unknown", text };

  const amountMinor = parseAmountToMinor(last);
  if (!amountMinor) return { type: "unknown", text };

  const description = tokens.slice(0, -1).join(" ").trim();
  if (!description) return { type: "unknown", text };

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
