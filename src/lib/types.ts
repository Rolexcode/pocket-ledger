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
  /**
   * Current balance, maintained on every transaction write so the dashboard
   * never has to scan transactions to compute balances (read-efficient).
   */
  balanceMinor: number;
  currency: string;
  archived: boolean;
};

/**
 * One small aggregate doc per user per month, maintained on write.
 * Dashboard period totals cost one read instead of scanning transactions.
 * Doc id / month key: "yyyy-MM" in Africa/Lagos time.
 */
export type MonthlySummary = {
  month: string;
  incomeMinor: number;
  expenseMinor: number;
  /** Net moved into savings accounts that month. */
  savedNetMinor: number;
  transactionCount: number;
};

export type CreateTransactionInput = {
  description: string;
  amountMinor: number;
  currency?: string;
  kind: TransactionKind;
  categoryId?: string | null;
  fromAccountId?: string | null;
  toAccountId?: string | null;
  /** Whether the from/to account is a savings account (for aggregates). */
  fromIsSavings?: boolean;
  toIsSavings?: boolean;
  occurredAt?: Date;
  note?: string | null;
  source?: TransactionRecord["source"];
};
