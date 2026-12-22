import type { TransactionKind } from "./types";

/**
 * Bank-like balance behaviour, in one place for every write path
 * (dashboard create/edit/delete and Telegram confirm):
 *
 *   income   adds to the receiving account
 *   expense  deducts from the paying account
 *   transfer deducts from one account and adds to the other
 *            (so moving money into Savings sets it aside, and moving it
 *            back makes it available again — total money unchanged)
 *
 * Account balances are persistent (`balanceMinor` on the account doc,
 * updated atomically with each transaction), so the balance simply rolls
 * over at midnight like a bank account. There is no daily reset and no
 * stored "opening balance" per day; a new day starts with whatever the
 * accounts held at the end of yesterday.
 */
export type BalanceMovement = {
  kind: TransactionKind;
  amountMinor: number;
  fromAccountId: string | null;
  toAccountId: string | null;
};

export type AccountDelta = { accountId: string; deltaMinor: number };

export function accountBalanceDeltas(
  movement: BalanceMovement,
  sign: 1 | -1 = 1,
): AccountDelta[] {
  const amount = movement.amountMinor * sign;
  const deltas: AccountDelta[] = [];
  if (movement.kind === "expense" && movement.fromAccountId) {
    deltas.push({ accountId: movement.fromAccountId, deltaMinor: -amount });
  }
  if (movement.kind === "income" && movement.toAccountId) {
    deltas.push({ accountId: movement.toAccountId, deltaMinor: amount });
  }
  if (movement.kind === "transfer") {
    if (movement.fromAccountId) {
      deltas.push({ accountId: movement.fromAccountId, deltaMinor: -amount });
    }
    if (movement.toAccountId) {
      deltas.push({ accountId: movement.toAccountId, deltaMinor: amount });
    }
  }
  return deltas;
}
