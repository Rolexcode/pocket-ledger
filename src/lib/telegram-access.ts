/**
 * Private single-user mode for the Telegram bot.
 *
 * When TELEGRAM_ALLOWED_TELEGRAM_ID is set to a numeric Telegram user ID,
 * the webhook silently ignores every other Telegram user — no reply, no
 * database reads or writes — including link attempts, entries and button
 * callbacks. The one exception that exists while the allowlist is NOT set
 * is /id, which replies to a sender with their own numeric ID so the owner
 * can learn theirs and set the allowlist. Once the allowlist is set, even
 * /id from anyone else is ignored.
 */

/**
 * Parse the TELEGRAM_ALLOWED_TELEGRAM_ID env value.
 * - unset/empty  -> null (open mode; link code still required to record)
 * - digits       -> that numeric Telegram user ID
 * - anything else -> -1, an ID no real user has, so a typo fails closed
 *   (bot ignores everyone) instead of silently opening the bot up.
 */
export function parseAllowedTelegramId(
  value: string | undefined | null,
): number | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) return -1;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : -1;
}

/** True if this sender may use the bot at all under the given allowlist. */
export function isTelegramSenderAllowed(
  senderId: number,
  allowedId: number | null,
): boolean {
  return allowedId === null || senderId === allowedId;
}
