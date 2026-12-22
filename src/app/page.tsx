"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "firebase/auth";
import { doc, setDoc, Timestamp, type DocumentSnapshot } from "firebase/firestore";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Download,
  LogOut,
  Pencil,
  Plus,
  Search,
  Send,
  Trash2,
  Wallet,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { auth, requireFirebase } from "@/lib/firebase";
import { ensureDefaults } from "@/lib/defaults";
import { listAccounts, saveAccount, archiveAccount } from "@/lib/accounts";
import {
  archiveCategory,
  listCategories,
  saveCategory,
} from "@/lib/categories";
import {
  createTransaction,
  getMonthlySummary,
  listAllTransactions,
  listMonthlySummaries,
  listTransactionsPage,
  removeTransaction,
  updateTransaction,
} from "@/lib/transactions";
import { transactionsToCsv } from "@/lib/csv";
import { formatMoney, minorToInput, parseAmountToMinor } from "@/lib/money";
import { currentMonthKey, previousMonthKey, type Period } from "@/lib/summary";
import type {
  LedgerAccount,
  LedgerCategory,
  MonthlySummary,
  TransactionKind,
  TransactionRecord,
} from "@/lib/types";

const PAGE_SIZE = 50;

function Metric({
  label,
  value,
  note,
  icon,
}: {
  label: string;
  value: string;
  note: string;
  icon: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-[var(--line)] bg-white p-5">
      <div className="flex items-center justify-between">
        <p className="text-sm text-[var(--muted)]">{label}</p>
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f1f5f2] text-[var(--green)]">
          {icon}
        </span>
      </div>
      <p className="mt-4 text-2xl font-semibold tracking-tight">{value}</p>
      <p className="mt-1 text-xs text-[var(--muted)]">{note}</p>
    </section>
  );
}

type TxForm = {
  id: string | null;
  kind: TransactionKind;
  description: string;
  amount: string;
  categoryId: string;
  fromAccountId: string;
  toAccountId: string;
  date: string;
  note: string;
};

const emptyForm = (): TxForm => ({
  id: null,
  kind: "expense",
  description: "",
  amount: "",
  categoryId: "",
  fromAccountId: "",
  toAccountId: "",
  date: new Date().toISOString().slice(0, 10),
  note: "",
});

export default function Home() {
  const router = useRouter();
  const { user, loading, configured } = useAuth();

  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [cursor, setCursor] = useState<DocumentSnapshot | null>(null);
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [categories, setCategories] = useState<LedgerCategory[]>([]);
  const [summary, setSummary] = useState<MonthlySummary | null>(null);
  const [period, setPeriod] = useState<Period>("month");
  const [search, setSearch] = useState("");
  const [form, setForm] = useState<TxForm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [linkCode, setLinkCode] = useState<string | null>(null);
  const [newCategory, setNewCategory] = useState("");
  const [newAccount, setNewAccount] = useState("");
  const [newAccountKind, setNewAccountKind] =
    useState<LedgerAccount["kind"]>("cash");
  const [openingBalance, setOpeningBalance] = useState("");

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  const loadSummary = useCallback(
    async (uid: string, selected: Period) => {
      if (selected === "all") {
        const all = await listMonthlySummaries(uid);
        setSummary({
          month: "all",
          incomeMinor: all.reduce((sum, m) => sum + m.incomeMinor, 0),
          expenseMinor: all.reduce((sum, m) => sum + m.expenseMinor, 0),
          savedNetMinor: all.reduce((sum, m) => sum + m.savedNetMinor, 0),
          transactionCount: all.reduce((sum, m) => sum + m.transactionCount, 0),
        });
      } else {
        const key =
          selected === "month" ? currentMonthKey() : previousMonthKey();
        setSummary(await getMonthlySummary(uid, key));
      }
    },
    [],
  );

  const reload = useCallback(async () => {
    if (!user) return;
    setError(null);
    try {
      await ensureDefaults(user.uid);
      const [accountList, categoryList, page] = await Promise.all([
        listAccounts(user.uid),
        listCategories(user.uid),
        listTransactionsPage(user.uid, null, PAGE_SIZE),
      ]);
      setAccounts(accountList);
      setCategories(categoryList);
      setTransactions(page.transactions);
      setCursor(page.cursor);
      await loadSummary(user.uid, period);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your ledger.");
    }
  }, [user, period, loadSummary]);

  useEffect(() => {
    // Fetching ledger data from Firestore when the user or period changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (user) void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, period]);

  const activeAccounts = accounts.filter((a) => !a.archived);
  const activeCategories = categories.filter((c) => !c.archived);
  const accountById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts],
  );
  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const totalBalance = activeAccounts.reduce((sum, a) => sum + a.balanceMinor, 0);
  const savedBalance = activeAccounts
    .filter((a) => a.kind === "savings")
    .reduce((sum, a) => sum + a.balanceMinor, 0);
  const available = totalBalance - savedBalance;

  const visibleTransactions = transactions.filter(
    (tx) =>
      !search ||
      tx.description.toLowerCase().includes(search.toLowerCase()) ||
      (tx.categoryId &&
        categoryById
          .get(tx.categoryId)
          ?.name.toLowerCase()
          .includes(search.toLowerCase())),
  );

  function openNewForm() {
    const next = emptyForm();
    next.fromAccountId =
      activeAccounts.find((a) => a.kind === "cash")?.id ??
      activeAccounts[0]?.id ??
      "";
    next.toAccountId =
      activeAccounts.find((a) => a.kind === "savings")?.id ??
      activeAccounts[0]?.id ??
      "";
    next.categoryId =
      activeCategories.find((c) => c.kind === "expense")?.id ?? "";
    setForm(next);
  }

  function openEditForm(tx: TransactionRecord) {
    setForm({
      id: tx.id,
      kind: tx.kind,
      description: tx.description,
      amount: minorToInput(tx.amountMinor),
      categoryId: tx.categoryId ?? "",
      fromAccountId: tx.fromAccountId ?? "",
      toAccountId: tx.toAccountId ?? "",
      date: tx.occurredAt.toISOString().slice(0, 10),
      note: tx.note ?? "",
    });
  }

  async function handleSaveTransaction(event: FormEvent) {
    event.preventDefault();
    if (!user || !form) return;
    const amountMinor = parseAmountToMinor(form.amount);
    if (!amountMinor) {
      setError("Enter an amount greater than zero, e.g. 1500 or 2.5k.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const input = {
        description: form.description,
        amountMinor,
        kind: form.kind,
        categoryId: form.kind === "transfer" ? null : form.categoryId || null,
        fromAccountId:
          form.kind === "income" ? null : form.fromAccountId || null,
        toAccountId:
          form.kind === "expense" ? null : form.toAccountId || null,
        fromIsSavings:
          accountById.get(form.fromAccountId)?.kind === "savings",
        toIsSavings: accountById.get(form.toAccountId)?.kind === "savings",
        occurredAt: new Date(`${form.date}T12:00:00`),
        note: form.note || null,
        source: "web" as const,
      };
      if (form.id) {
        const previous = transactions.find((tx) => tx.id === form.id);
        if (!previous) throw new Error("Transaction not found. Refresh and retry.");
        await updateTransaction(user.uid, form.id, input, previous, {
          fromIsSavings:
            previous.fromAccountId !== null &&
            accountById.get(previous.fromAccountId)?.kind === "savings",
          toIsSavings:
            previous.toAccountId !== null &&
            accountById.get(previous.toAccountId)?.kind === "savings",
        });
      } else {
        await createTransaction(user.uid, input);
      }
      setForm(null);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save transaction.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(tx: TransactionRecord) {
    if (!user) return;
    if (!window.confirm(`Delete "${tx.description}" (${formatMoney(tx.amountMinor)})?`)) {
      return;
    }
    setBusy(true);
    try {
      await removeTransaction(user.uid, tx, {
        fromIsSavings:
          tx.fromAccountId !== null &&
          accountById.get(tx.fromAccountId)?.kind === "savings",
        toIsSavings:
          tx.toAccountId !== null &&
          accountById.get(tx.toAccountId)?.kind === "savings",
      });
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete transaction.");
    } finally {
      setBusy(false);
    }
  }

  async function handleLoadMore() {
    if (!user || !cursor) return;
    setBusy(true);
    try {
      const page = await listTransactionsPage(user.uid, cursor, PAGE_SIZE);
      setTransactions((prev) => [...prev, ...page.transactions]);
      setCursor(page.cursor);
    } finally {
      setBusy(false);
    }
  }

  async function handleExport() {
    if (!user) return;
    setBusy(true);
    try {
      const all = await listAllTransactions(user.uid);
      const csv = transactionsToCsv(all, categories, accounts);
      const url = URL.createObjectURL(
        new Blob([csv], { type: "text/csv;charset=utf-8" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `pocket-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateLinkCode() {
    if (!user) return;
    setBusy(true);
    setError(null);
    try {
      const { db } = requireFirebase();
      const code = Array.from(
        crypto.getRandomValues(new Uint8Array(6)),
        (byte) => "ABCDEFGHJKMNPQRSTUVWXYZ23456789"[byte % 31],
      ).join("");
      await setDoc(doc(db, "telegramLinkCodes", code), {
        uid: user.uid,
        code,
        createdAt: Timestamp.now(),
        expiresAt: Timestamp.fromMillis(Date.now() + 15 * 60 * 1000),
        used: false,
      });
      setLinkCode(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create a link code.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddCategory(event: FormEvent) {
    event.preventDefault();
    if (!user || !newCategory.trim()) return;
    setBusy(true);
    try {
      await saveCategory(user.uid, {
        name: newCategory,
        kind: "expense",
        position: categories.length + 1,
      });
      setNewCategory("");
      await reload();
    } finally {
      setBusy(false);
    }
  }

  async function handleAddAccount(event: FormEvent) {
    event.preventDefault();
    if (!user || !newAccount.trim()) return;
    setBusy(true);
    try {
      await saveAccount(user.uid, {
        name: newAccount,
        kind: newAccountKind,
        openingBalanceMinor: parseAmountToMinor(openingBalance) ?? 0,
      });
      setNewAccount("");
      setOpeningBalance("");
      await reload();
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) {
    return (
      <main className="mx-auto max-w-6xl px-5 py-16 text-sm text-[var(--muted)]">
        {configured ? "Loading your ledger…" : "Firebase is not configured yet — see the README setup steps."}
      </main>
    );
  }

  const periodLabel =
    period === "month"
      ? "this month"
      : period === "last-month"
        ? "last month"
        : "all time";

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-5 py-8 sm:px-8 lg:py-12">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--green)] text-white">
              <Wallet size={19} />
            </span>
            <span className="text-lg font-semibold tracking-tight">pocket ledger</span>
          </div>
          <p className="mt-2 text-sm text-[var(--muted)]">
            {user.displayName || user.email}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={openNewForm}
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--green)] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#10583d]"
          >
            <Plus size={17} /> Add transaction
          </button>
          <button
            onClick={() => auth && void signOut(auth)}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--line)] bg-white px-3.5 py-2.5 text-sm"
          >
            <LogOut size={16} /> Sign out
          </button>
        </div>
      </header>

      {error && (
        <p className="mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </p>
      )}

      <div className="mt-10 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-[var(--muted)]">Your overview</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Know where it goes.
          </h1>
        </div>
        <select
          value={period}
          onChange={(e) => setPeriod(e.target.value as Period)}
          className="rounded-xl border border-[var(--line)] bg-white px-3.5 py-2.5 text-sm"
          aria-label="Period"
        >
          <option value="month">This month</option>
          <option value="last-month">Last month</option>
          <option value="all">All time</option>
        </select>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric
          label="Available balance"
          value={formatMoney(available)}
          note={`Across ${activeAccounts.filter((a) => a.kind !== "savings").length} spending account(s)`}
          icon={<Wallet size={18} />}
        />
        <Metric
          label="Money in"
          value={formatMoney(summary?.incomeMinor ?? 0)}
          note={`Income ${periodLabel}`}
          icon={<ArrowDownLeft size={18} />}
        />
        <Metric
          label="Money out"
          value={formatMoney(summary?.expenseMinor ?? 0)}
          note={`Expenses ${periodLabel} · left ${formatMoney((summary?.incomeMinor ?? 0) - (summary?.expenseMinor ?? 0))}`}
          icon={<ArrowUpRight size={18} />}
        />
        <Metric
          label="Set aside"
          value={formatMoney(savedBalance)}
          note={`${formatMoney(summary?.savedNetMinor ?? 0)} net saved ${periodLabel}`}
          icon={<Wallet size={18} />}
        />
      </div>

      {form && (
        <form
          onSubmit={handleSaveTransaction}
          className="mt-8 rounded-2xl border border-[var(--line)] bg-white p-5 sm:p-6"
        >
          <h2 className="font-semibold">
            {form.id ? "Edit transaction" : "Add transaction"}
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-sm font-medium">
              Type
              <select
                value={form.kind}
                onChange={(e) =>
                  setForm({ ...form, kind: e.target.value as TransactionKind })
                }
                className="mt-1 w-full rounded-xl border border-[var(--line)] px-3.5 py-2.5"
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
                <option value="transfer">Transfer / savings</option>
              </select>
            </label>
            <label className="text-sm font-medium">
              Description
              <input
                required
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Bike to campus"
                className="mt-1 w-full rounded-xl border border-[var(--line)] px-3.5 py-2.5"
              />
            </label>
            <label className="text-sm font-medium">
              Amount (₦)
              <input
                required
                inputMode="decimal"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                placeholder="800 or 2.5k"
                className="mt-1 w-full rounded-xl border border-[var(--line)] px-3.5 py-2.5"
              />
            </label>
            {form.kind !== "transfer" && (
              <label className="text-sm font-medium">
                Category
                <select
                  value={form.categoryId}
                  onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-[var(--line)] px-3.5 py-2.5"
                >
                  <option value="">No category</option>
                  {activeCategories
                    .filter((c) => c.kind === form.kind)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {form.kind !== "income" && (
              <label className="text-sm font-medium">
                {form.kind === "transfer" ? "From account" : "Paid from"}
                <select
                  value={form.fromAccountId}
                  onChange={(e) => setForm({ ...form, fromAccountId: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-[var(--line)] px-3.5 py-2.5"
                >
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {form.kind !== "expense" && (
              <label className="text-sm font-medium">
                {form.kind === "transfer" ? "To account" : "Received into"}
                <select
                  value={form.toAccountId}
                  onChange={(e) => setForm({ ...form, toAccountId: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-[var(--line)] px-3.5 py-2.5"
                >
                  {activeAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="text-sm font-medium">
              Date
              <input
                type="date"
                required
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                className="mt-1 w-full rounded-xl border border-[var(--line)] px-3.5 py-2.5"
              />
            </label>
            <label className="text-sm font-medium">
              Note (optional)
              <input
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
                className="mt-1 w-full rounded-xl border border-[var(--line)] px-3.5 py-2.5"
              />
            </label>
          </div>
          <div className="mt-5 flex gap-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-[var(--green)] px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50"
            >
              {busy ? "Saving…" : "Save transaction"}
            </button>
            <button
              type="button"
              onClick={() => setForm(null)}
              className="rounded-xl border border-[var(--line)] px-4 py-2.5 text-sm"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <section className="mt-8 overflow-hidden rounded-2xl border border-[var(--line)] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] px-5 py-4 sm:px-6">
          <div>
            <h2 className="font-semibold">Transactions</h2>
            <p className="mt-1 text-xs text-[var(--muted)]">
              Showing {visibleTransactions.length} loaded
              {summary ? ` · ${summary.transactionCount} recorded ${periodLabel}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="relative">
              <Search
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#657168]"
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search loaded"
                className="h-9 rounded-lg border border-[var(--line)] pl-9 pr-3 text-sm"
              />
            </label>
            <button
              onClick={handleExport}
              disabled={busy}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--line)] px-3 text-xs font-medium disabled:opacity-50"
            >
              <Download size={15} /> Export CSV
            </button>
          </div>
        </div>

        {visibleTransactions.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-[var(--muted)]">
            Nothing here yet. Add your first transaction, or send
            &ldquo;bike 100&rdquo; to your Telegram bot.
          </p>
        ) : (
          <div className="divide-y divide-[var(--line)]">
            {visibleTransactions.map((tx) => (
              <div
                key={tx.id}
                className="flex items-center justify-between gap-4 px-5 py-4 sm:px-6"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${
                      tx.kind === "income"
                        ? "bg-[#e8f3ed] text-[var(--green)]"
                        : "bg-[#f4f5f3] text-[#68736c]"
                    }`}
                  >
                    {tx.kind === "income" ? (
                      <ArrowDownLeft size={18} />
                    ) : tx.kind === "transfer" ? (
                      <ArrowLeftRight size={18} />
                    ) : (
                      <ArrowUpRight size={18} />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{tx.description}</p>
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      {tx.kind === "transfer"
                        ? `${accountById.get(tx.fromAccountId ?? "")?.name ?? "?"} → ${accountById.get(tx.toAccountId ?? "")?.name ?? "?"}`
                        : (tx.categoryId
                            ? categoryById.get(tx.categoryId)?.name
                            : "Uncategorised")}{" "}
                      ·{" "}
                      {tx.occurredAt.toLocaleDateString("en-NG", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}{" "}
                      · {tx.source}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <p
                    className={`text-sm font-semibold tabular-nums ${
                      tx.kind === "income" ? "text-[var(--green)]" : "text-[#27332c]"
                    }`}
                  >
                    {tx.kind === "income" ? "+" : tx.kind === "expense" ? "−" : ""}
                    {formatMoney(tx.amountMinor)}
                  </p>
                  <button
                    onClick={() => openEditForm(tx)}
                    aria-label={`Edit ${tx.description}`}
                    className="grid h-8 w-8 place-items-center rounded-lg border border-[var(--line)] text-[#657168]"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    onClick={() => void handleDelete(tx)}
                    aria-label={`Delete ${tx.description}`}
                    className="grid h-8 w-8 place-items-center rounded-lg border border-[var(--line)] text-[#657168]"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {cursor && (
          <div className="border-t border-[var(--line)] px-5 py-4 text-center">
            <button
              onClick={handleLoadMore}
              disabled={busy}
              className="text-sm font-medium text-[var(--green)] disabled:opacity-50"
            >
              Load more
            </button>
          </div>
        )}
      </section>

      <div className="mt-8 grid gap-4 lg:grid-cols-3">
        <section className="rounded-2xl border border-[var(--line)] bg-white p-5">
          <h2 className="font-semibold">Accounts</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {activeAccounts.map((account) => (
              <li key={account.id} className="flex items-center justify-between gap-2">
                <span>
                  {account.name}{" "}
                  <span className="text-xs text-[var(--muted)]">({account.kind})</span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="font-medium tabular-nums">
                    {formatMoney(account.balanceMinor)}
                  </span>
                  <button
                    onClick={() =>
                      void archiveAccount(user.uid, account.id).then(reload)
                    }
                    aria-label={`Archive ${account.name}`}
                    className="text-[#657168]"
                  >
                    <Trash2 size={14} />
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <form onSubmit={handleAddAccount} className="mt-4 space-y-2">
            <input
              value={newAccount}
              onChange={(e) => setNewAccount(e.target.value)}
              placeholder="New account name"
              className="w-full rounded-xl border border-[var(--line)] px-3.5 py-2.5 text-sm"
            />
            <div className="flex gap-2">
              <select
                value={newAccountKind}
                onChange={(e) =>
                  setNewAccountKind(e.target.value as LedgerAccount["kind"])
                }
                className="rounded-xl border border-[var(--line)] px-3 py-2.5 text-sm"
              >
                <option value="cash">Cash</option>
                <option value="bank">Bank</option>
                <option value="savings">Savings</option>
                <option value="other">Other</option>
              </select>
              <input
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                placeholder="Opening ₦"
                inputMode="decimal"
                className="w-full rounded-xl border border-[var(--line)] px-3.5 py-2.5 text-sm"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-[var(--green)] px-3.5 py-2.5 text-sm font-medium text-white disabled:opacity-50"
              >
                Add
              </button>
            </div>
          </form>
        </section>

        <section className="rounded-2xl border border-[var(--line)] bg-white p-5">
          <h2 className="font-semibold">Categories</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {activeCategories.map((category) => (
              <li key={category.id} className="flex items-center justify-between gap-2">
                <span>
                  {category.name}{" "}
                  <span className="text-xs text-[var(--muted)]">({category.kind})</span>
                </span>
                <button
                  onClick={() =>
                    void archiveCategory(user.uid, category.id).then(reload)
                  }
                  aria-label={`Archive ${category.name}`}
                  className="text-[#657168]"
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
          <form onSubmit={handleAddCategory} className="mt-4 flex gap-2">
            <input
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              placeholder="New expense category"
              className="w-full rounded-xl border border-[var(--line)] px-3.5 py-2.5 text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-[var(--green)] px-3.5 py-2.5 text-sm font-medium text-white disabled:opacity-50"
            >
              Add
            </button>
          </form>
        </section>

        <section className="rounded-2xl border border-[var(--line)] bg-white p-5">
          <h2 className="flex items-center gap-2 font-semibold">
            <Send size={17} /> Telegram bot
          </h2>
          <p className="mt-3 text-sm text-[var(--muted)]">
            Generate a one-time code, then send{" "}
            <code className="rounded bg-[#f4f5f3] px-1.5 py-0.5">/link CODE</code>{" "}
            to your Pocket Ledger bot. After that, messages like
            &ldquo;bike 100&rdquo; land here after you tap confirm. Linking
            only stores your numeric Telegram ID against this account — no
            session, password or phone number — and the bot can only see
            messages sent directly to it. Send it <code className="rounded bg-[#f4f5f3] px-1.5 py-0.5">/unlink</code> any
            time to disconnect.
          </p>
          {linkCode ? (
            <p className="mt-4 rounded-xl bg-[#e8f3ed] p-4 text-center text-lg font-semibold tracking-widest">
              /link {linkCode}
              <span className="mt-1 block text-xs font-normal tracking-normal text-[var(--muted)]">
                Expires in 15 minutes. One use only.
              </span>
            </p>
          ) : (
            <button
              onClick={handleGenerateLinkCode}
              disabled={busy}
              className="mt-4 rounded-xl bg-[var(--green)] px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50"
            >
              Generate link code
            </button>
          )}
        </section>
      </div>

      <p className="mt-6 text-center text-xs text-[var(--muted)]">
        A quiet place to keep track. No noise, no judgement.
      </p>
    </main>
  );
}
