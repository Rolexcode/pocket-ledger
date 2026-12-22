"use client";

import { useEffect, useState } from "react";
import { Moon, Sun, Wallet } from "lucide-react";

export function Logo({ size = "md" }: { size?: "md" | "lg" }) {
  const box = size === "lg" ? "h-12 w-12 rounded-2xl" : "h-10 w-10 rounded-xl";
  return (
    <span className="inline-flex items-center gap-2.5">
      <span
        className={`grid ${box} shrink-0 place-items-center bg-[var(--accent)] text-white shadow-[var(--shadow-hero)]`}
        aria-hidden="true"
      >
        <Wallet size={size === "lg" ? 24 : 20} strokeWidth={2.2} />
      </span>
      <span
        className={`font-bold tracking-tight text-[var(--ink)] ${
          size === "lg" ? "text-2xl" : "text-lg"
        }`}
      >
        pocket&nbsp;ledger
      </span>
    </span>
  );
}

export function ThemeToggle() {
  const [dark, setDark] = useState<boolean | null>(null);

  useEffect(() => {
    // Theme is applied pre-paint by the layout script; sync the icon to it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  function toggle() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("pl-theme", next ? "dark" : "light");
    } catch {
      // Storage unavailable (private mode) — theme still applies this session.
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      className="grid h-11 w-11 place-items-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--ink-2)] transition hover:border-[var(--line-strong)] hover:text-[var(--ink)] active:scale-95"
    >
      {dark === null ? (
        <span className="h-[18px] w-[18px]" aria-hidden="true" />
      ) : dark ? (
        <Sun size={18} />
      ) : (
        <Moon size={18} />
      )}
    </button>
  );
}
