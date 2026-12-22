export function formatMoney(amountMinor: number, currency = "NGN") {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(amountMinor / 100);
}

export function toMinorUnits(amount: number) {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Enter an amount greater than zero.");
  }
  return Math.round(amount * 100);
}

/**
 * Parse a human amount into integer minor units (kobo).
 * Accepts: "100", "1,500", "₦2,500.50", "NGN 500", "2.5k", "1.2m".
 * Returns null when the text is not a positive amount.
 */
export function parseAmountToMinor(raw: string): number | null {
  if (!raw) return null;
  const text = raw
    .trim()
    .toLowerCase()
    .replace(/^(₦|ngn|n)\s*/i, "")
    .replace(/,/g, "")
    .trim();

  const match = text.match(/^(\d+(?:\.\d+)?)(k|m)?$/);
  if (!match) return null;

  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return null;

  const multiplier = match[2] === "k" ? 1_000 : match[2] === "m" ? 1_000_000 : 1;
  const minor = Math.round(value * multiplier * 100);
  return minor > 0 ? minor : null;
}

/** Minor units back to an editable major-unit string, e.g. 150050 -> "1500.50". */
export function minorToInput(amountMinor: number): string {
  return (amountMinor / 100).toFixed(2).replace(/\.00$/, "");
}
