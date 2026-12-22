"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "firebase/auth";
import { doc, setDoc, Timestamp, type DocumentSnapshot } from "firebase/firestore";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Briefcase,
  Bus,
  Check,
  Copy,
  Download,
  HeartPulse,
  Landmark,
  Laptop,
  LogOut,
  Pencil,
  PiggyBank,
  Plus,
  ReceiptText,
  Search,
  Send,
  ShoppingBag,
  Smartphone,
  Sunrise,
  Tag,
  Trash2,
  UtensilsCrossed,
  Wallet,
  X,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { Logo, ThemeToggle } from "@/components/Brand";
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
  listTransactionsInRange,
  listTransactionsPage,
  removeTransaction,
  updateTransaction,
} from "@/lib/transactions";
import { transactionsToCsv } from "@/lib/csv";
import { isClearConfirmed } from "@/lib/reset";
import { resetLedger } from "@/lib/reset-ledger";
import { formatMoney, minorToInput, parseAmountToMinor } from "@/lib/money";
import { currentMonthKey, previousMonthKey, type Period } from "@/lib/summary";
import { lagosDateKey, lagosDayRange, summariseDay } from "@/lib/day";
import {
  displayEntryKind,
  entryKindLabel,
  formEntryKindForTransaction,
  storageKindForFormKind,
  type DisplayEntryKind,
  type FormEntryKind,
} from "@/lib/entry-kind";
import { categoriesForEntryKind } from "@/lib/category-defaults";
import {
  resolveFormOccurredAt,
  sortTransactionsNewestFirst,
} from "@/lib/activity-order";
import type {
  LedgerAccount,
  LedgerCategory,
  MonthlySummary,
  TransactionRecord,
} from "@/lib/types";

const PAGE_SIZE = 50;

/* ---------------------------------------------------------------------------
   Category visuals — deterministic colour + icon from the category name, so
   chips are stable without storing anything new.
--------------------------------------------------------------------------- */
const CATEGORY_PALETTE = [
  { bg: "#fde8d7", ink: "#9a4a12" },
  { bg: "#dbeafe", ink: "#1d4ed8" },
  { bg: "#e2f1e8", ink: "#0a5c3c" },
  { bg: "#f3e8fd", ink: "#6d28a8" },
  { bg: "#fde2e2", ink: "#a82c2c" },
  { bg: "#fef3c7", ink: "#92600a" },
  { bg: "#d9f2f0", ink: "#0f6b64" },
  { bg: "#e8e8fb", ink: "#4444b8" },
];

function categoryVisual(name: string | undefined, kind: DisplayEntryKind) {
  const key = (name ?? "").toLowerCase();
  let Icon = Tag;
  if (/food|drink|eat|restaurant/.test(key)) Icon = UtensilsCrossed;
  else if (/transport|bike|bus|fuel|uber|bolt/.test(key)) Icon = Bus;
  else if (/data|airtime|phone|internet/.test(key)) Icon = Smartphone;
  else if (/bill|rent|electric|water|subscri/.test(key)) Icon = ReceiptText;
  else if (/shop|market|cloth/.test(key)) Icon = ShoppingBag;
  else if (/health|medical|pharm/.test(key)) Icon = HeartPulse;
  else if (/salary|pay/.test(key)) Icon = Briefcase;
  else if (/freelance|gig|work/.test(key)) Icon = Laptop;
  else if (kind === "income") Icon = ArrowDownLeft;
  else if (kind === "save" || kind === "legacy-move") Icon = PiggyBank;

  let hash = 0;
  for (const ch of key || kind) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const colour = CATEGORY_PALETTE[hash % CATEGORY_PALETTE.length];
  return { Icon, ...colour };
}

function accountIcon(kind: LedgerAccount["kind"]) {
  if (kind === "savings") return PiggyBank;
  if (kind === "bank") return Landmark;
  return Wallet;
}

/* Day grouping (Africa/Lagos calendar days) -------------------------------- */
function dayKey(date: Date) {
  return lagosDateKey(date);
}

function dayLabel(date: Date) {
  const now = new Date();
  if (dayKey(date) === lagosDayRange(now, 0).dateKey) return "Today";
  if (dayKey(date) === lagosDayRange(now, -1).dateKey) return "Yesterday";
  return date.toLocaleDateString("en-NG", {
    timeZone: "Africa/Lagos",
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(lagosDateKey(date).slice(0, 4) !== lagosDateKey(now).slice(0, 4)
      ? { year: "numeric" }
      : {}),
  });
}

type TxForm = {
  id: string | null;
  kind: FormEntryKind;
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

const inputClass =
  "min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-[15px] text-[var(--ink)] placeholder:text-[var(--muted)] transition focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)]";
const labelClass = "block text-[13px] font-semibold text-[var(--ink-2)]";

export default function Home() {
  const router = useRouter();
  const { user, loading, configured } = useAuth();

  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [todayTransactions, setTodayTransactions] = useState<
    TransactionRecord[]
  >([]);
  const [now, setNow] = useState(() => new Date());
  const [cursor, setCursor] = useState<DocumentSnapshot | null>(null);
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [categories, setCategories] = useState<LedgerCategory[]>([]);
  const [summary, setSummary] = useState<MonthlySummary | null>(null);
  const [period, setPeriod] = useState<Period>("month");
  const [search, setSearch] = useState("");
  const [form, setForm] = useState<TxForm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dataLoading, setDataLoading] = useState(true);
  const [linkCode, setLinkCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [newCategory, setNewCategory] = useState("");
  const [newCategoryKind, setNewCategoryKind] =
    useState<"expense" | "income">("expense");
  const [newAccount, setNewAccount] = useState("");
  const [newAccountKind, setNewAccountKind] =
    useState<LedgerAccount["kind"]>("cash");
  const [openingBalance, setOpeningBalance] = useState("");
  const [clearInput, setClearInput] = useState("");
  const [clearDone, setClearDone] = useState<string | null>(null);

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
      const todayRange = lagosDayRange(new Date(), 0);
      const [accountList, categoryList, page, todayList] = await Promise.all([
        listAccounts(user.uid),
        listCategories(user.uid),
        listTransactionsPage(user.uid, null, PAGE_SIZE),
        listTransactionsInRange(user.uid, todayRange.start, todayRange.end),
      ]);
      setAccounts(accountList);
      setCategories(categoryList);
      setTransactions(page.transactions);
      setTodayTransactions(todayList);
      setCursor(page.cursor);
      await loadSummary(user.uid, period);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your ledger.");
    } finally {
      setDataLoading(false);
    }
  }, [user, period, loadSummary]);

  useEffect(() => {
    // Fetching ledger data from Firestore when the user or period changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (user) void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, period]);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const lagosTodayKey = lagosDateKey(now);
  useEffect(() => {
    // Crossing Lagos midnight with the dashboard open: refetch so the
    // Today card rolls to the new day's starting balance.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (user) void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lagosTodayKey]);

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
  const accountKindById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a.kind])),
    [accounts],
  );

  const totalBalance = activeAccounts.reduce((sum, a) => sum + a.balanceMinor, 0);
  const savedBalance = activeAccounts
    .filter((a) => a.kind === "savings")
    .reduce((sum, a) => sum + a.balanceMinor, 0);
  const available = totalBalance - savedBalance;

  const todaySummary = useMemo(
    () => summariseDay(activeAccounts, todayTransactions, now, 0),
    // activeAccounts is derived each render; key on its contents via accounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [accounts, todayTransactions, lagosTodayKey],
  );

  // Newest first by actual entry time (occurredAt, then createdAt),
  // consistently for bot and dashboard entries, search included.
  const visibleTransactions = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = transactions.filter((tx) => {
      if (!query) return true;
      const categoryName = tx.categoryId
        ? categoryById.get(tx.categoryId)?.name
        : undefined;
      const accountNames = [tx.fromAccountId, tx.toAccountId]
        .map((id) => (id ? accountById.get(id)?.name : undefined))
        .filter(Boolean)
        .join(" ");
      return [tx.description, categoryName, accountNames, entryKindLabel(displayEntryKind(tx, accountKindById))]
        .filter(Boolean)
        .some((value) => value!.toLowerCase().includes(query));
    });
    return sortTransactionsNewestFirst(filtered);
  }, [transactions, search, categoryById, accountById, accountKindById]);

  const grouped = useMemo(() => {
    const groups: Array<{
      key: string;
      label: string;
      netMinor: number;
      items: TransactionRecord[];
    }> = [];
    for (const tx of visibleTransactions) {
      const key = dayKey(tx.occurredAt);
      let group = groups.find((g) => g.key === key);
      if (!group) {
        group = { key, label: dayLabel(tx.occurredAt), netMinor: 0, items: [] };
        groups.push(group);
      }
      group.items.push(tx);
      if (tx.kind === "income") group.netMinor += tx.amountMinor;
      if (tx.kind === "expense") group.netMinor -= tx.amountMinor;
    }
    return groups;
  }, [visibleTransactions]);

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
      kind: formEntryKindForTransaction(tx, accountKindById),
      description: tx.description,
      amount: minorToInput(tx.amountMinor),
      categoryId: tx.categoryId ?? "",
      fromAccountId: tx.fromAccountId ?? "",
      toAccountId: tx.toAccountId ?? "",
      date: tx.occurredAt.toISOString().slice(0, 10),
      note: tx.note ?? "",
    });
  }

  function switchFormKind(kind: FormEntryKind) {
    if (!form) return;
    const next: TxForm = { ...form, kind };
    if (kind === "expense" || kind === "income") {
      if (!activeCategories.some((c) => c.id === next.categoryId && c.kind === kind)) {
        next.categoryId = activeCategories.find((c) => c.kind === kind)?.id ?? "";
      }
      // Changing kind while editing (e.g. fixing a misclassified entry)
      // must land on a real account, not an empty select.
      if (kind === "income" && !accountById.has(next.toAccountId)) {
        next.toAccountId =
          activeAccounts.find((a) => a.kind === "bank")?.id ??
          activeAccounts.find((a) => a.kind !== "savings")?.id ??
          activeAccounts[0]?.id ??
          "";
      }
      if (kind === "expense" && !accountById.has(next.fromAccountId)) {
        next.fromAccountId =
          activeAccounts.find((a) => a.kind === "cash")?.id ??
          activeAccounts[0]?.id ??
          "";
      }
    }
    if (kind === "save") {
      // Save always lands in a savings account.
      if (accountById.get(next.toAccountId)?.kind !== "savings") {
        next.toAccountId =
          activeAccounts.find((a) => a.kind === "savings")?.id ?? next.toAccountId;
      }
      if (accountById.get(next.fromAccountId)?.kind === "savings") {
        next.fromAccountId =
          activeAccounts.find((a) => a.kind !== "savings")?.id ?? next.fromAccountId;
      }
      if (!next.description.trim()) next.description = "Savings";
    }
    setForm(next);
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
      const previous = form.id
        ? transactions.find((tx) => tx.id === form.id)
        : undefined;
      if (form.id && !previous) {
        throw new Error("Transaction not found. Refresh and retry.");
      }
      const input = {
        description: form.description,
        amountMinor,
        // Save is stored with the existing transfer-to-savings mechanics.
        kind: storageKindForFormKind(form.kind),
        categoryId:
          form.kind === "save" || form.kind === "legacy-move"
            ? null
            : form.categoryId || null,
        fromAccountId:
          form.kind === "income" ? null : form.fromAccountId || null,
        toAccountId:
          form.kind === "expense" ? null : form.toAccountId || null,
        fromIsSavings:
          accountById.get(form.fromAccountId)?.kind === "savings",
        toIsSavings: accountById.get(form.toAccountId)?.kind === "savings",
        // Real entry time for today's entries (like the bot), original
        // timestamp preserved on edits — never an artificial midday stamp.
        occurredAt: resolveFormOccurredAt(form.date, previous ?? null),
        note: form.note || null,
        source: "web" as const,
      };
      if (form.id && previous) {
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
      setCopied(false);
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
        kind: newCategoryKind,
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

  async function handleClearAll() {
    if (!user || !isClearConfirmed(clearInput)) return;
    if (
      !window.confirm(
        "Delete ALL entries and reset every balance to ₦0? Accounts, categories and your Telegram link stay. This cannot be undone.",
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    setClearDone(null);
    try {
      const deleted = await resetLedger(user.uid);
      setClearInput("");
      setClearDone(
        `Cleared — ${deleted} ${deleted === 1 ? "entry" : "entries"} deleted, balances are ₦0. Enter your real values now.`,
      );
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not clear entries.");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-5 text-center">
        <Logo size="lg" />
        <p className="mt-6 text-sm text-[var(--muted)]">
          {configured
            ? "Loading your ledger…"
            : "Firebase is not configured yet — see the README setup steps."}
        </p>
        {configured && (
          <div className="mt-8 w-full space-y-3" aria-hidden="true">
            <div className="skeleton h-36 rounded-[var(--radius-card)]" />
            <div className="skeleton h-14 rounded-[var(--radius-card)]" />
            <div className="skeleton h-14 rounded-[var(--radius-card)]" />
          </div>
        )}
      </main>
    );
  }

  const periodLabel =
    period === "month"
      ? "this month"
      : period === "last-month"
        ? "last month"
        : "all time";
  const income = summary?.incomeMinor ?? 0;
  const expense = summary?.expenseMinor ?? 0;
  const left = income - expense;
  const spentShare =
    income > 0 ? Math.min(100, Math.round((expense / income) * 100)) : null;
  const firstName = (user.displayName || user.email || "").split(/[\s@]/)[0];
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Africa/Lagos",
      hour: "2-digit",
      hour12: false,
    }).format(now),
  );
  const greeting =
    hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  return (
    <div className="min-h-screen">
      {/* Sticky app bar */}
      <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[color-mix(in_srgb,var(--bg)_86%,transparent)] backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <Logo />
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <button
              type="button"
              onClick={openNewForm}
              className="hidden min-h-11 items-center gap-2 rounded-full bg-[var(--accent)] px-5 text-sm font-semibold text-white shadow-[var(--shadow-hero)] transition hover:bg-[var(--accent-hover)] active:scale-[0.98] sm:inline-flex"
            >
              <Plus size={17} strokeWidth={2.5} /> Add entry
            </button>
            <button
              type="button"
              onClick={() => auth && void signOut(auth)}
              aria-label="Sign out"
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 text-sm font-medium text-[var(--ink-2)] transition hover:border-[var(--line-strong)] hover:text-[var(--ink)] active:scale-[0.98]"
            >
              <LogOut size={16} />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-28 pt-6 sm:px-6 sm:pb-16 sm:pt-8">
        <div className="animate-rise">
          <p className="text-sm font-medium text-[var(--muted)]">
            {now.toLocaleDateString("en-NG", {
              timeZone: "Africa/Lagos",
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
          </p>
          <h1 className="mt-1 text-[28px] font-bold leading-tight tracking-tight sm:text-4xl">
            {greeting}
            {firstName ? `, ${firstName}` : ""}.
          </h1>
          <p className="mt-1 text-[15px] text-[var(--muted)]">
            Every naira, accounted for — even the pure water.
          </p>
        </div>

        {error && (
          <p
            role="alert"
            className="animate-fade mt-5 rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger-soft)] p-4 text-sm font-medium text-[var(--danger)]"
          >
            {error}
          </p>
        )}

        {/* Balance hero */}
        <section
          aria-label="Balance overview"
          className="animate-rise mt-6 overflow-hidden rounded-[1.75rem] bg-gradient-to-br from-[var(--hero-from)] to-[var(--hero-to)] p-6 text-[var(--hero-ink)] shadow-[var(--shadow-hero)] sm:p-8"
          style={{ animationDelay: "60ms" }}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-[var(--hero-muted)]">
                Available balance
              </p>
              <p className="mt-2 text-[40px] font-bold leading-none tracking-tight tabular-nums sm:text-5xl">
                {formatMoney(available)}
              </p>
              <p className="mt-2.5 text-sm text-[var(--hero-muted)]">
                Across {activeAccounts.filter((a) => a.kind !== "savings").length}{" "}
                spending account
                {activeAccounts.filter((a) => a.kind !== "savings").length === 1
                  ? ""
                  : "s"}
                {" · "}
                {formatMoney(savedBalance)} set aside
              </p>
            </div>
            <div
              className="flex rounded-full bg-white/15 p-1 backdrop-blur-sm"
              role="tablist"
              aria-label="Summary period"
            >
              {(
                [
                  ["month", "This month"],
                  ["last-month", "Last month"],
                  ["all", "All time"],
                ] as Array<[Period, string]>
              ).map(([value, label]) => (
                <button
                  key={value}
                  role="tab"
                  aria-selected={period === value}
                  onClick={() => setPeriod(value)}
                  className={`min-h-9 rounded-full px-3 text-[13px] font-semibold transition sm:px-3.5 ${
                    period === value
                      ? "bg-white text-[var(--hero-from)] shadow-sm"
                      : "text-white/85 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-7 grid grid-cols-3 gap-3 sm:gap-4">
            <div className="rounded-2xl bg-white/10 p-3 backdrop-blur-sm sm:p-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--hero-muted)]">
                <ArrowDownLeft size={14} /> Money in
              </p>
              <p className="mt-1.5 whitespace-nowrap text-[12px] font-bold tabular-nums min-[420px]:text-base sm:text-xl">
                {formatMoney(income)}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--hero-muted)]">
                {periodLabel}
              </p>
            </div>
            <div className="rounded-2xl bg-white/10 p-3 backdrop-blur-sm sm:p-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--hero-muted)]">
                <ArrowUpRight size={14} /> Money out
              </p>
              <p className="mt-1.5 whitespace-nowrap text-[12px] font-bold tabular-nums min-[420px]:text-base sm:text-xl">
                {formatMoney(expense)}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--hero-muted)]">
                {periodLabel}
              </p>
            </div>
            <div className="rounded-2xl bg-white/10 p-3 backdrop-blur-sm sm:p-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--hero-muted)]">
                <PiggyBank size={14} /> Left over
              </p>
              <p className="mt-1.5 whitespace-nowrap text-[12px] font-bold tabular-nums min-[420px]:text-base sm:text-xl">
                {formatMoney(left)}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--hero-muted)]">
                {formatMoney(summary?.savedNetMinor ?? 0)} saved {periodLabel}
              </p>
            </div>
          </div>

          {spentShare !== null && (
            <div className="mt-6">
              <div
                className="h-2 overflow-hidden rounded-full bg-white/20"
                role="progressbar"
                aria-valuenow={spentShare}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`Spent ${spentShare}% of income ${periodLabel}`}
              >
                <div
                  className="h-full rounded-full bg-white transition-[width] duration-700 ease-out"
                  style={{ width: `${spentShare}%` }}
                />
              </div>
              <p className="mt-2 text-xs font-medium text-[var(--hero-muted)]">
                You&apos;ve spent {spentShare}% of what came in {periodLabel}.
              </p>
            </div>
          )}
        </section>

        {/* Today: new-day starting balance (balances roll over, bank-style) */}
        <section
          aria-label="Today"
          className="animate-rise mt-5 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] sm:p-6"
          style={{ animationDelay: "90ms" }}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent-ink)]">
                  <Sunrise size={16} />
                </span>
                Today
              </h2>
              <p className="mt-1 text-[13px] text-[var(--muted)]">
                {todaySummary.entryCount === 0
                  ? "New day — your balance rolled over from yesterday. Nothing logged yet today."
                  : `${todaySummary.entryCount} ${todaySummary.entryCount === 1 ? "entry" : "entries"} so far today.`}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">
                Starting today
              </p>
              <p className="mt-0.5 text-2xl font-bold tabular-nums tracking-tight">
                {formatMoney(todaySummary.openingAvailableMinor)}
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-3">
            <div className="rounded-2xl bg-[var(--surface-2)] p-3 sm:p-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--muted)]">
                <ArrowDownLeft size={14} /> Came in
              </p>
              <p className="mt-1.5 whitespace-nowrap text-[13px] font-bold tabular-nums min-[420px]:text-base">
                {formatMoney(todaySummary.incomeTodayMinor)}
              </p>
            </div>
            <div className="rounded-2xl bg-[var(--surface-2)] p-3 sm:p-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--muted)]">
                <ArrowUpRight size={14} /> Spent
              </p>
              <p className="mt-1.5 whitespace-nowrap text-[13px] font-bold tabular-nums min-[420px]:text-base">
                {formatMoney(todaySummary.expenseTodayMinor)}
              </p>
            </div>
            <div className="rounded-2xl bg-[var(--surface-2)] p-3 sm:p-4">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--muted)]">
                <Wallet size={14} /> Available now
              </p>
              <p className="mt-1.5 whitespace-nowrap text-[13px] font-bold tabular-nums min-[420px]:text-base">
                {formatMoney(todaySummary.availableNowMinor)}
              </p>
            </div>
          </div>

          {todaySummary.setAsideTodayMinor !== 0 && (
            <p className="mt-3 text-[13px] font-medium text-[var(--muted)]">
              {todaySummary.setAsideTodayMinor > 0
                ? `${formatMoney(todaySummary.setAsideTodayMinor)} set aside into savings today.`
                : `${formatMoney(-todaySummary.setAsideTodayMinor)} brought back from savings today.`}
            </p>
          )}

          {todaySummary.accounts.length > 0 && (
            <ul className="mt-4 divide-y divide-[var(--line)] border-t border-[var(--line)]">
              {todaySummary.accounts.map((account) => (
                <li
                  key={account.accountId}
                  className="flex items-center justify-between gap-3 py-2.5 text-sm"
                >
                  <span className="font-medium text-[var(--ink-2)]">
                    {account.name}
                  </span>
                  <span className="tabular-nums text-[var(--muted)]">
                    {formatMoney(account.openingMinor)}
                    <span aria-hidden="true"> → </span>
                    <span className="font-bold text-[var(--ink)]">
                      {formatMoney(account.currentMinor)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Accounts strip */}
        {activeAccounts.length > 0 && (
          <section aria-label="Accounts" className="animate-rise mt-5" style={{ animationDelay: "120ms" }}>
            <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
              {activeAccounts.map((account) => {
                const Icon = accountIcon(account.kind);
                return (
                  <div
                    key={account.id}
                    className="min-w-[168px] flex-1 rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)]"
                  >
                    <p className="flex items-center gap-2 text-[13px] font-semibold text-[var(--muted)]">
                      <span className="grid h-8 w-8 place-items-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent-ink)]">
                        <Icon size={16} />
                      </span>
                      {account.name}
                      {account.name.toLowerCase() !== account.kind && (<span className="font-normal capitalize">· {account.kind}</span>)}
                    </p>
                    <p className="mt-2.5 text-lg font-bold tabular-nums tracking-tight">
                      {formatMoney(account.balanceMinor)}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Transactions */}
        <section
          aria-label="Transactions"
          className="animate-rise mt-6 overflow-hidden rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--surface)] shadow-[var(--shadow-card)]"
          style={{ animationDelay: "180ms" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-4 pt-5 sm:px-6">
            <div>
              <h2 className="text-lg font-bold tracking-tight">Activity</h2>
              <p className="mt-0.5 text-[13px] text-[var(--muted)]">
                {summary
                  ? `${summary.transactionCount} ${summary.transactionCount === 1 ? "entry" : "entries"} ${periodLabel}`
                  : "Your latest entries"}
                {search ? ` · matching “${search}”` : ""}
              </p>
            </div>
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <label className="relative flex-1 sm:flex-none">
                <span className="sr-only">Search transactions</span>
                <Search
                  size={16}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--muted)]"
                />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search entries…"
                  className="min-h-11 w-full rounded-full border border-[var(--line)] bg-[var(--surface-2)] pl-10 pr-4 text-sm placeholder:text-[var(--muted)] transition focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)] sm:w-52"
                />
              </label>
              <button
                type="button"
                onClick={handleExport}
                disabled={busy}
                className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-[var(--line)] px-4 text-sm font-semibold text-[var(--ink-2)] transition hover:border-[var(--line-strong)] hover:text-[var(--ink)] active:scale-[0.98] disabled:opacity-50"
              >
                <Download size={16} />
                <span className="hidden sm:inline">Export CSV</span>
                <span className="sm:hidden">CSV</span>
              </button>
            </div>
          </div>

          {dataLoading ? (
            <div className="space-y-3 px-5 pb-6 sm:px-6" aria-label="Loading transactions">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="flex items-center gap-3">
                  <div className="skeleton h-11 w-11 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <div className="skeleton h-3.5 w-2/5 rounded-full" />
                    <div className="skeleton h-3 w-1/4 rounded-full" />
                  </div>
                  <div className="skeleton h-4 w-16 rounded-full" />
                </div>
              ))}
            </div>
          ) : visibleTransactions.length === 0 ? (
            <div className="px-5 pb-8 pt-2 text-center sm:px-6">
              <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-ink)]">
                <Wallet size={28} />
              </span>
              <h3 className="mt-4 text-base font-bold">
                {search ? "No entries match that search" : "Your ledger is ready"}
              </h3>
              {search ? (
                <p className="mx-auto mt-1.5 max-w-sm text-sm leading-relaxed text-[var(--muted)]">
                  Try a different word, or clear the search to see everything
                  loaded.
                </p>
              ) : (
                <>
                  <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-[var(--muted)]">
                    Log expenses the moment they happen — the small ones add
                    up. Tap <strong className="text-[var(--ink-2)]">Add entry</strong>,
                    or message your Telegram bot like this:
                  </p>
                  <div className="mx-auto mt-4 flex max-w-md flex-wrap justify-center gap-2">
                    {["bike 100", "pure water 200", "save 5000", "+ freelance 35000"].map(
                      (example) => (
                        <code
                          key={example}
                          className="rounded-full bg-[var(--surface-2)] px-3.5 py-2 text-[13px] font-semibold text-[var(--ink-2)]"
                        >
                          {example}
                        </code>
                      ),
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={openNewForm}
                    className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--accent)] px-6 text-sm font-semibold text-white shadow-[var(--shadow-hero)] transition hover:bg-[var(--accent-hover)] active:scale-[0.98]"
                  >
                    <Plus size={17} strokeWidth={2.5} /> Add your first entry
                  </button>
                </>
              )}
            </div>
          ) : (
            <div>
              <table className="w-full table-fixed border-collapse text-left">
                <colgroup>
                  <col className="hidden w-[16%] sm:table-column" />
                  <col className="w-[56%] sm:w-[29%]" />
                  <col className="hidden w-[17%] sm:table-column" />
                  <col className="hidden w-[16%] sm:table-column" />
                  <col className="w-[22%] sm:w-[15%]" />
                  <col className="w-[22%] sm:w-[7%]" />
                </colgroup>
                <thead className="hidden sm:table-header-group">
                  <tr className="border-y border-[var(--line)] text-[11px] font-bold uppercase tracking-[0.1em] text-[var(--muted)]">
                    <th scope="col" className="py-2.5 pl-6 pr-3 font-bold">Date / time</th>
                    <th scope="col" className="px-3 py-2.5 font-bold">Description</th>
                    <th scope="col" className="px-3 py-2.5 font-bold">Category</th>
                    <th scope="col" className="px-3 py-2.5 font-bold">Account</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-bold">Amount</th>
                    <th scope="col" className="py-2.5 pl-3 pr-4">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                {grouped.map((group) => (
                  <tbody key={group.key} className="divide-y divide-[var(--line)]">
                    <tr>
                      <th
                        scope="colgroup"
                        colSpan={6}
                        className="sticky top-16 z-10 border-y border-[var(--line)] bg-[color-mix(in_srgb,var(--surface-2)_94%,transparent)] px-5 py-2 backdrop-blur-sm sm:px-6"
                      >
                        <span className="flex items-center justify-between gap-3">
                          <span className="text-[13px] font-bold uppercase tracking-wide text-[var(--ink-2)]">
                            {group.label}
                          </span>
                          <span
                            className={`text-[13px] font-semibold tabular-nums ${
                              group.netMinor > 0
                                ? "text-[var(--income)]"
                                : "text-[var(--muted)]"
                            }`}
                          >
                            {group.netMinor > 0 ? "+" : group.netMinor < 0 ? "−" : ""}
                            {formatMoney(Math.abs(group.netMinor))}
                          </span>
                        </span>
                      </th>
                    </tr>
                    {group.items.map((tx) => {
                      const displayKind = displayEntryKind(tx, accountKindById);
                      const categoryName =
                        displayKind === "save" || displayKind === "legacy-move"
                          ? entryKindLabel(displayKind)
                          : tx.categoryId
                            ? (categoryById.get(tx.categoryId)?.name ?? "Uncategorised")
                            : "Uncategorised";
                      const visual = categoryVisual(
                        displayKind === "expense" || displayKind === "income"
                          ? categoryName
                          : undefined,
                        displayKind,
                      );
                      const Icon = visual.Icon;
                      const fromName = tx.fromAccountId
                        ? accountById.get(tx.fromAccountId)?.name
                        : undefined;
                      const toName = tx.toAccountId
                        ? accountById.get(tx.toAccountId)?.name
                        : undefined;
                      const accountLabel =
                        displayKind === "save" || displayKind === "legacy-move"
                          ? `${fromName ?? "?"} → ${toName ?? "?"}`
                          : displayKind === "income"
                            ? (toName ?? "—")
                            : (fromName ?? "—");
                      const timeLabel = tx.occurredAt.toLocaleTimeString("en-NG", {
                        timeZone: "Africa/Lagos",
                        hour: "numeric",
                        minute: "2-digit",
                      });
                      const dateLabel = tx.occurredAt.toLocaleDateString("en-NG", {
                        timeZone: "Africa/Lagos",
                        day: "numeric",
                        month: "short",
                      });
                      return (
                        <tr
                          key={tx.id}
                          className="transition hover:bg-[var(--surface-2)]/60"
                        >
                          <td className="hidden py-3 pl-6 pr-3 align-middle sm:table-cell">
                            <span className="block text-sm font-medium tabular-nums">
                              {dateLabel}
                            </span>
                            <span className="block text-xs tabular-nums text-[var(--muted)]">
                              {timeLabel}
                            </span>
                          </td>
                          <td className="min-w-0 py-3 pl-5 pr-2 align-middle sm:px-3">
                            <span className="flex min-w-0 items-center gap-2.5">
                              <span
                                className="hidden h-9 w-9 shrink-0 place-items-center rounded-full min-[420px]:grid"
                                style={{ backgroundColor: visual.bg, color: visual.ink }}
                                aria-hidden="true"
                              >
                                <Icon size={16} />
                              </span>
                              <span className="min-w-0">
                                <span className="flex min-w-0 items-center gap-1.5">
                                  <span className="truncate text-[15px] font-semibold leading-snug">
                                    {tx.description}
                                  </span>
                                  {tx.source === "telegram" && (
                                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-ink)]">
                                      <Send size={10} /> bot
                                    </span>
                                  )}
                                </span>
                                <span className="mt-0.5 block truncate text-[13px] text-[var(--muted)] sm:hidden">
                                  {categoryName} · {accountLabel} · {timeLabel}
                                  {tx.note ? ` · ${tx.note}` : ""}
                                </span>
                                {tx.note && (
                                  <span className="mt-0.5 hidden truncate text-[13px] text-[var(--muted)] sm:block">
                                    {tx.note}
                                  </span>
                                )}
                              </span>
                            </span>
                          </td>
                          <td className="hidden truncate px-3 py-3 align-middle text-sm text-[var(--ink-2)] sm:table-cell">
                            {categoryName}
                          </td>
                          <td className="hidden truncate px-3 py-3 align-middle text-sm text-[var(--ink-2)] sm:table-cell">
                            {accountLabel}
                          </td>
                          <td
                            className={`whitespace-nowrap px-2 py-3 text-right align-middle text-[15px] font-bold tabular-nums sm:px-3 ${
                              displayKind === "income"
                                ? "text-[var(--income)]"
                                : displayKind === "save"
                                  ? "text-[var(--savings)]"
                                  : displayKind === "legacy-move"
                                    ? "text-[var(--moved)]"
                                    : "text-[var(--ink)]"
                            }`}
                          >
                            {displayKind === "income"
                              ? "+"
                              : displayKind === "expense"
                                ? "−"
                                : ""}
                            {formatMoney(tx.amountMinor)}
                          </td>
                          <td className="py-3 pl-1 pr-3 align-middle sm:pr-4">
                            <span className="flex justify-end">
                              <button
                                type="button"
                                onClick={() => openEditForm(tx)}
                                aria-label={`Edit ${tx.description}`}
                                className="grid h-11 w-8 place-items-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--surface-3)] hover:text-[var(--ink)] active:scale-95 sm:w-9"
                              >
                                <Pencil size={16} />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDelete(tx)}
                                aria-label={`Delete ${tx.description}`}
                                className="grid h-11 w-8 place-items-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] active:scale-95 sm:w-9"
                              >
                                <Trash2 size={16} />
                              </button>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                ))}
              </table>
              {cursor && (
                <div className="border-t border-[var(--line)] px-5 py-4 text-center">
                  <button
                    type="button"
                    onClick={handleLoadMore}
                    disabled={busy}
                    className="min-h-11 rounded-full px-5 text-sm font-semibold text-[var(--accent-ink)] transition hover:bg-[var(--accent-soft)] disabled:opacity-50"
                  >
                    {busy ? "Loading…" : "Load older entries"}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Manage: Telegram, accounts, categories */}
        <div className="mt-6 grid gap-4 lg:grid-cols-3">
          <section className="animate-rise rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] sm:p-6" style={{ animationDelay: "220ms" }}>
            <h2 className="flex items-center gap-2.5 text-base font-bold tracking-tight">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-ink)]">
                <Send size={17} />
              </span>
              Telegram bot
            </h2>
            <ol className="mt-4 space-y-3 text-sm leading-relaxed text-[var(--muted)]">
              <li className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--surface-2)] text-xs font-bold text-[var(--ink-2)]">1</span>
                <span>Generate a one-time link code below.</span>
              </li>
              <li className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--surface-2)] text-xs font-bold text-[var(--ink-2)]">2</span>
                <span>
                  Send{" "}
                  <code className="rounded-md bg-[var(--surface-2)] px-1.5 py-0.5 font-semibold text-[var(--ink-2)]">
                    /link CODE
                  </code>{" "}
                  to your Pocket Ledger bot.
                </span>
              </li>
              <li className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--surface-2)] text-xs font-bold text-[var(--ink-2)]">3</span>
                <span>
                  Then just message{" "}
                  <code className="rounded-md bg-[var(--surface-2)] px-1.5 py-0.5 font-semibold text-[var(--ink-2)]">
                    bike 100
                  </code>{" "}
                  and tap confirm. It lands here.
                </span>
              </li>
            </ol>
            {linkCode ? (
              <div className="animate-fade mt-5 rounded-2xl bg-[var(--accent-soft)] p-4 text-center">
                <p className="text-lg font-bold tracking-[0.18em] text-[var(--accent-ink)]">
                  /link {linkCode}
                </p>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  Expires in 15 minutes. One use only.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard
                      ?.writeText(`/link ${linkCode}`)
                      .then(() => setCopied(true))
                      .catch(() => setCopied(false));
                  }}
                  className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--surface)] px-4 text-sm font-semibold text-[var(--accent-ink)] transition active:scale-[0.98]"
                >
                  {copied ? <Check size={15} /> : <Copy size={15} />}
                  {copied ? "Copied" : "Copy command"}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleGenerateLinkCode}
                disabled={busy}
                className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--accent)] px-5 text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)] active:scale-[0.98] disabled:opacity-50"
              >
                Generate link code
              </button>
            )}
            <p className="mt-4 text-[13px] leading-relaxed text-[var(--muted)]">
              Linking only stores your numeric Telegram ID against this
              account — no session, password or phone number — and the bot
              can only see messages sent directly to it. Send it{" "}
              <code className="rounded-md bg-[var(--surface-2)] px-1.5 py-0.5 font-semibold text-[var(--ink-2)]">
                /unlink
              </code>{" "}
              any time to disconnect.
            </p>
          </section>

          <section className="animate-rise rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] sm:p-6" style={{ animationDelay: "260ms" }}>
            <h2 className="text-base font-bold tracking-tight">Accounts</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-[var(--muted)]">
              Where your money sits. Expenses leave an account, income lands
              in one, and Save sets money aside into Savings.
            </p>
            <ul className="mt-3 divide-y divide-[var(--line)]">
              {activeAccounts.map((account) => {
                const Icon = accountIcon(account.kind);
                return (
                  <li key={account.id} className="flex items-center gap-3 py-2.5">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-2)] text-[var(--ink-2)]">
                      <Icon size={16} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">
                        {account.name}
                      </span>
                      <span className="block text-xs capitalize text-[var(--muted)]">
                        {account.kind}
                      </span>
                    </span>
                    <span className="text-sm font-bold tabular-nums">
                      {formatMoney(account.balanceMinor)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void archiveAccount(user.uid, account.id).then(reload)
                      }
                      aria-label={`Archive ${account.name}`}
                      className="grid h-11 w-9 place-items-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    >
                      <Trash2 size={15} />
                    </button>
                  </li>
                );
              })}
            </ul>
            <form onSubmit={handleAddAccount} className="mt-4 space-y-2">
              <label className="sr-only" htmlFor="new-account-name">New account name</label>
              <input
                id="new-account-name"
                value={newAccount}
                onChange={(e) => setNewAccount(e.target.value)}
                placeholder="New account name"
                className={inputClass}
              />
              <div className="flex gap-2">
                <label className="sr-only" htmlFor="new-account-kind">Account kind</label>
                <select
                  id="new-account-kind"
                  value={newAccountKind}
                  onChange={(e) =>
                    setNewAccountKind(e.target.value as LedgerAccount["kind"])
                  }
                  className="min-h-11 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 text-sm"
                >
                  <option value="cash">Cash</option>
                  <option value="bank">Bank</option>
                  <option value="savings">Savings</option>
                  <option value="other">Other</option>
                </select>
                <label className="sr-only" htmlFor="opening-balance">Opening balance in naira</label>
                <input
                  id="opening-balance"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                  placeholder="Opening ₦"
                  inputMode="decimal"
                  className={inputClass}
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-11 shrink-0 rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)] active:scale-[0.98] disabled:opacity-50"
                >
                  Add
                </button>
              </div>
            </form>
          </section>

          <section className="animate-rise rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] sm:p-6" style={{ animationDelay: "300ms" }}>
            <h2 className="text-base font-bold tracking-tight">Categories</h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {activeCategories.map((category) => {
                const visual = categoryVisual(
                  category.name,
                  category.kind === "income" ? "income" : "expense",
                );
                const Icon = visual.Icon;
                return (
                  <li
                    key={category.id}
                    className="group inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] py-1 pl-1.5 pr-1 text-[13px] font-semibold"
                  >
                    <span
                      className="grid h-6 w-6 place-items-center rounded-full"
                      style={{ backgroundColor: visual.bg, color: visual.ink }}
                      aria-hidden="true"
                    >
                      <Icon size={13} />
                    </span>
                    {category.name}
                    <button
                      type="button"
                      onClick={() =>
                        void archiveCategory(user.uid, category.id).then(reload)
                      }
                      aria-label={`Archive ${category.name}`}
                      className="grid h-8 w-8 place-items-center rounded-full text-[var(--muted)] transition hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    >
                      <X size={14} />
                    </button>
                  </li>
                );
              })}
            </ul>
            <form onSubmit={handleAddCategory} className="mt-4 flex gap-2">
              <label className="sr-only" htmlFor="new-category-kind">Category type</label>
              <select
                id="new-category-kind"
                value={newCategoryKind}
                onChange={(e) =>
                  setNewCategoryKind(e.target.value as "expense" | "income")
                }
                className="min-h-11 shrink-0 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 text-sm"
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
              </select>
              <label className="sr-only" htmlFor="new-category">New category name</label>
              <input
                id="new-category"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                placeholder={
                  newCategoryKind === "income"
                    ? "New income category"
                    : "New expense category"
                }
                className={inputClass}
              />
              <button
                type="submit"
                disabled={busy}
                className="min-h-11 shrink-0 rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-white transition hover:bg-[var(--accent-hover)] active:scale-[0.98] disabled:opacity-50"
              >
                Add
              </button>
            </form>
            <p className="mt-3 text-[13px] leading-relaxed text-[var(--muted)]">
              Expense and income have their own categories. The bot
              remembers the last category you used for each description —
              separately for money out and money in — so repeat entries
              confirm in one tap. Save needs no category; it goes into
              Savings.
            </p>
          </section>
        </div>

        {/* Danger zone: fresh start */}
        <section
          aria-label="Clear all entries"
          className="animate-rise mt-6 rounded-[var(--radius-card)] border border-[var(--danger)]/30 bg-[var(--surface)] p-5 shadow-[var(--shadow-card)] sm:p-6"
        >
          <h2 className="text-base font-bold tracking-tight text-[var(--danger)]">
            Start fresh
          </h2>
          <p className="mt-1 max-w-xl text-sm leading-relaxed text-[var(--muted)]">
            Clear all entries and reset every balance to ₦0, ready for real
            values. Your accounts, categories and Telegram link are kept.
            This cannot be undone. Type{" "}
            <strong className="text-[var(--ink-2)]">CLEAR</strong> to enable
            the button.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <label className="sr-only" htmlFor="clear-confirm">
              Type CLEAR to confirm
            </label>
            <input
              id="clear-confirm"
              value={clearInput}
              onChange={(e) => setClearInput(e.target.value)}
              placeholder="Type CLEAR"
              autoComplete="off"
              className="min-h-11 w-44 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-[15px] font-semibold uppercase tracking-widest placeholder:font-normal placeholder:normal-case placeholder:tracking-normal"
            />
            <button
              type="button"
              onClick={() => void handleClearAll()}
              disabled={busy || !isClearConfirmed(clearInput)}
              className="min-h-11 rounded-full bg-[var(--danger)] px-5 text-sm font-semibold text-white transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy ? "Clearing…" : "Clear all entries"}
            </button>
          </div>
          {clearDone && (
            <p role="status" className="mt-3 text-sm font-semibold text-[var(--accent-ink)]">
              {clearDone}
            </p>
          )}
        </section>

        <p className="mt-10 text-center text-[13px] text-[var(--muted)]">
          A quiet place to keep track. No noise, no judgement.
        </p>
      </main>

      {/* Mobile quick-add FAB */}
      <button
        type="button"
        onClick={openNewForm}
        aria-label="Add entry"
        className="fixed bottom-6 right-5 z-30 grid h-16 w-16 place-items-center rounded-full bg-[var(--accent)] text-white shadow-[var(--shadow-hero)] transition hover:bg-[var(--accent-hover)] active:scale-95 sm:hidden"
        style={{ marginBottom: "env(safe-area-inset-bottom)" }}
      >
        <Plus size={28} strokeWidth={2.5} />
      </button>

      {/* Add / edit sheet */}
      {form && (
        <div
          className="animate-fade fixed inset-0 z-40 flex items-end justify-center bg-black/45 backdrop-blur-[2px] sm:items-center sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={form.id ? "Edit transaction" : "Add transaction"}
          onClick={(e) => {
            if (e.target === e.currentTarget) setForm(null);
          }}
        >
          <form
            onSubmit={handleSaveTransaction}
            className="animate-sheet max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-[1.75rem] bg-[var(--surface)] p-6 shadow-[var(--shadow-pop)] sm:rounded-[1.75rem]"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold tracking-tight">
                {form.id ? "Edit entry" : "Add entry"}
              </h2>
              <button
                type="button"
                onClick={() => setForm(null)}
                aria-label="Close"
                className="grid h-11 w-11 place-items-center rounded-full bg-[var(--surface-2)] text-[var(--ink-2)] transition hover:text-[var(--ink)] active:scale-95"
              >
                <X size={18} />
              </button>
            </div>

            <div
              className="mt-5 grid grid-cols-3 gap-1 rounded-full bg-[var(--surface-2)] p-1"
              role="tablist"
              aria-label="Entry type"
            >
              {(
                [
                  ["expense", "Expense"],
                  ["income", "Income"],
                  ["save", "Save"],
                ] as Array<[FormEntryKind, string]>
              ).map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  role="tab"
                  aria-selected={form.kind === kind}
                  onClick={() => switchFormKind(kind)}
                  className={`min-h-11 rounded-full text-sm font-semibold transition ${
                    form.kind === kind
                      ? "bg-[var(--surface)] text-[var(--ink)] shadow-sm"
                      : "text-[var(--muted)] hover:text-[var(--ink)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <p className="mt-3 text-center text-[13px] text-[var(--muted)]">
              {form.kind === "expense"
                ? "Money out — it leaves the account you pick."
                : form.kind === "income"
                  ? "Money in — it lands in the account you pick."
                  : form.kind === "save"
                    ? "Set money aside into Savings."
                    : "An older entry that moved money between accounts. Pick Expense, Income or Save above to change it, or save it as it is."}
            </p>

            <div className="mt-5 space-y-4">
              <div>
                <label className={labelClass} htmlFor="tx-amount">
                  Amount (₦)
                </label>
                <input
                  id="tx-amount"
                  required
                  autoFocus
                  inputMode="decimal"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  placeholder="800 or 2.5k"
                  className={`${inputClass} mt-1.5 py-3 text-xl font-bold tabular-nums`}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="tx-description">
                  Description
                </label>
                <input
                  id="tx-description"
                  required
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder={
                    form.kind === "income"
                      ? "Freelance payment"
                      : form.kind === "save"
                        ? "Savings"
                        : form.kind === "legacy-move"
                          ? "Moved money"
                          : "Bike to campus"
                  }
                  className={`${inputClass} mt-1.5`}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {(form.kind === "expense" || form.kind === "income") && (
                  <div>
                    <label className={labelClass} htmlFor="tx-category">
                      Category
                    </label>
                    <select
                      id="tx-category"
                      value={form.categoryId}
                      onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                      className={`${inputClass} mt-1.5`}
                    >
                      <option value="">No category</option>
                      {(form.kind === "expense" || form.kind === "income"
                        ? categoriesForEntryKind(activeCategories, form.kind)
                        : []
                      ).map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}
                {form.kind !== "income" && (
                  <div>
                    <label className={labelClass} htmlFor="tx-from">
                      {form.kind === "save"
                        ? "Save from"
                        : form.kind === "legacy-move"
                          ? "From account"
                          : "Paid from"}
                    </label>
                    <select
                      id="tx-from"
                      value={form.fromAccountId}
                      onChange={(e) => setForm({ ...form, fromAccountId: e.target.value })}
                      className={`${inputClass} mt-1.5`}
                    >
                      {activeAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {form.kind !== "expense" && (
                  <div>
                    <label className={labelClass} htmlFor="tx-to">
                      {form.kind === "save"
                        ? "Into savings"
                        : form.kind === "legacy-move"
                          ? "To account"
                          : "Received into"}
                    </label>
                    <select
                      id="tx-to"
                      value={form.toAccountId}
                      onChange={(e) => setForm({ ...form, toAccountId: e.target.value })}
                      className={`${inputClass} mt-1.5`}
                    >
                      {(form.kind === "save"
                        ? activeAccounts.filter((a) => a.kind === "savings")
                        : activeAccounts
                      ).map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className={labelClass} htmlFor="tx-date">
                    Date
                  </label>
                  <input
                    id="tx-date"
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className={`${inputClass} mt-1.5`}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelClass} htmlFor="tx-note">
                    Note <span className="font-normal text-[var(--muted)]">(optional)</span>
                  </label>
                  <input
                    id="tx-note"
                    value={form.note}
                    onChange={(e) => setForm({ ...form, note: e.target.value })}
                    className={`${inputClass} mt-1.5`}
                  />
                </div>
              </div>
            </div>

            <div className="mt-6 flex gap-2 pb-[env(safe-area-inset-bottom)]">
              <button
                type="submit"
                disabled={busy}
                className="min-h-12 flex-1 rounded-full bg-[var(--accent)] px-5 text-[15px] font-semibold text-white shadow-[var(--shadow-hero)] transition hover:bg-[var(--accent-hover)] active:scale-[0.99] disabled:opacity-50"
              >
                {busy ? "Saving…" : form.id ? "Save changes" : "Save entry"}
              </button>
              <button
                type="button"
                onClick={() => setForm(null)}
                className="min-h-12 rounded-full border border-[var(--line)] px-5 text-[15px] font-semibold text-[var(--ink-2)] transition hover:border-[var(--line-strong)] active:scale-[0.99]"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
