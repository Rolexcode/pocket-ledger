export type TransactionKind = "expense" | "income" | "transfer";

export type TransactionRecord = {
  id: string;
  userId: string;
  description: string;
  amountMinor: number;
  currency: string;
  kind: TransactionKind;
  categoryId: string | null;
  fromAccountId: string | null;
  toAccountId: string | null;
  occurredAt: Date;
  createdAt: Date;
  updatedAt: Date;
  note: string | null;
  source: "web" | "telegram" | "import";
};

export type CategoryKind = "expense" | "income";

export type LedgerCategory = {
  id: string;
  name: string;
  kind: CategoryKind;
  color: string;
  icon: string;
  position: number;
  archived: boolean;
};

export type LedgerAccount = {
  id: string;
  name: string;
  kind: "cash" | "bank" | "savings" | "other";
  openingBalanceMinor: number;
  currency: string;
  archived: boolean;
};

export type CreateTransactionInput = {
  description: string;
  amountMinor: number;
  currency?: string;
  kind: TransactionKind;
  categoryId?: string | null;
  fromAccountId?: string | null;
  toAccountId?: string | null;
  occurredAt?: Date;
  note?: string | null;
  source?: TransactionRecord["source"];
};
