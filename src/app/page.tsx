import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  Download,
  Plus,
  Search,
  Wallet,
} from "lucide-react";

const transactions = [
  { name: "Lunch", category: "Food & Drinks", date: "Today, 1:24 PM", amount: "₦2,500", kind: "expense" },
  { name: "Bike to campus", category: "Transportation", date: "Today, 9:10 AM", amount: "₦800", kind: "expense" },
  { name: "Freelance payment", category: "Income", date: "Yesterday", amount: "₦35,000", kind: "income" },
  { name: "Mobile data", category: "Internet", date: "Yesterday", amount: "₦1,500", kind: "expense" },
];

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
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#f1f5f2] text-[var(--green)]">{icon}</span>
      </div>
      <p className="mt-4 text-2xl font-semibold tracking-tight">{value}</p>
      <p className="mt-1 text-xs text-[var(--muted)]">{note}</p>
    </section>
  );
}

export default function Home() {
  return (
    <main className="mx-auto min-h-screen max-w-6xl px-5 py-8 sm:px-8 lg:py-12">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--green)] text-white"><Wallet size={19} /></span>
            <span className="text-lg font-semibold tracking-tight">pocket ledger</span>
          </div>
          <p className="mt-2 text-sm text-[var(--muted)]">A clearer picture of your everyday money.</p>
        </div>
        <button className="inline-flex items-center gap-2 rounded-xl bg-[var(--green)] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#10583d]">
          <Plus size={17} /> Add transaction
        </button>
      </header>

      <div className="mt-10 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-[var(--muted)]">Your overview</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Good afternoon.</h1>
        </div>
        <button className="inline-flex items-center gap-2 rounded-xl border border-[var(--line)] bg-white px-3.5 py-2.5 text-sm text-[#45534b]">
          <CalendarDays size={16} /> This month <ChevronDown size={15} />
        </button>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Available balance" value="₦0.00" note="Set your opening balance to begin" icon={<Wallet size={18} />} />
        <Metric label="Money in" value="₦0.00" note="Total income this month" icon={<ArrowDownLeft size={18} />} />
        <Metric label="Money out" value="₦0.00" note="Total expenses this month" icon={<ArrowUpRight size={18} />} />
        <Metric label="Set aside" value="₦0.00" note="Savings and transfers this month" icon={<Wallet size={18} />} />
      </div>

      <section className="mt-8 overflow-hidden rounded-2xl border border-[var(--line)] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] px-5 py-4 sm:px-6">
          <div>
            <h2 className="font-semibold">Recent transactions</h2>
            <p className="mt-1 text-xs text-[var(--muted)]">Your latest money movements in one place.</p>
          </div>
          <div className="flex gap-2">
            <button aria-label="Search transactions" className="grid h-9 w-9 place-items-center rounded-lg border border-[var(--line)] text-[#657168]"><Search size={16} /></button>
            <button className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--line)] px-3 text-xs font-medium text-[#45534b]"><Download size={15} /> Export</button>
          </div>
        </div>
        <div className="divide-y divide-[var(--line)]">
          {transactions.map((transaction) => (
            <div key={transaction.name} className="flex items-center justify-between gap-4 px-5 py-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${transaction.kind === "income" ? "bg-[#e8f3ed] text-[var(--green)]" : "bg-[#f4f5f3] text-[#68736c]"}`}>
                  {transaction.kind === "income" ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{transaction.name}</p>
                  <p className="mt-1 text-xs text-[var(--muted)]">{transaction.category} · {transaction.date}</p>
                </div>
              </div>
              <p className={`shrink-0 text-sm font-semibold tabular-nums ${transaction.kind === "income" ? "text-[var(--green)]" : "text-[#27332c]"}`}>
                {transaction.kind === "income" ? "+" : "−"}{transaction.amount}
              </p>
            </div>
          ))}
        </div>
        <div className="border-t border-[var(--line)] px-5 py-4 text-center sm:px-6">
          <button className="text-sm font-medium text-[var(--green)]">View all transactions</button>
        </div>
      </section>

      <p className="mt-6 text-center text-xs text-[var(--muted)]">A quiet place to keep track. No noise, no judgement.</p>
    </main>
  );
}
