"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
} from "firebase/auth";
import { ArrowRight, Lock, Send } from "lucide-react";
import { Logo, ThemeToggle } from "@/components/Brand";
import { auth } from "@/lib/firebase";
import { useAuth } from "@/components/AuthProvider";

function friendlyError(error: unknown): string {
  const code = (error as { code?: string })?.code ?? "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Email or password is incorrect.";
    case "auth/email-already-in-use":
      return "That email already has an account. Sign in instead.";
    case "auth/weak-password":
      return "Password must be at least 6 characters.";
    case "auth/invalid-email":
      return "Enter a valid email address.";
    case "auth/operation-not-allowed":
      return "That sign-in method is not enabled in Firebase Authentication yet.";
    case "auth/popup-closed-by-user":
      return "Google sign-in was closed before finishing.";
    default:
      return error instanceof Error ? error.message : "Sign-in failed. Try again.";
  }
}

export default function LoginPage() {
  const router = useRouter();
  const { user, loading, configured } = useAuth();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && user) router.replace("/");
  }, [loading, user, router]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!auth) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === "signup") {
        await createUserWithEmailAndPassword(auth, email.trim(), password);
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
      router.replace("/");
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogle() {
    if (!auth) return;
    setBusy(true);
    setError(null);
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
      router.replace("/");
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative mx-auto flex min-h-dvh w-full max-w-6xl flex-col px-5 py-6 sm:px-8">
      <div className="flex items-center justify-between">
        <Logo />
        <ThemeToggle />
      </div>

      <div className="grid flex-1 items-center gap-12 py-10 lg:grid-cols-2 lg:gap-16">
        {/* Brand / story side */}
        <section className="animate-rise order-2 lg:order-1">
          <h1 className="max-w-md text-4xl font-bold leading-[1.08] tracking-tight sm:text-5xl">
            Know where every naira goes.
          </h1>
          <p className="mt-4 max-w-md text-base leading-relaxed text-[var(--muted)]">
            Log the small stuff the moment it happens — bike, pure water,
            data — and watch the full picture build itself, day by day.
          </p>

          <div className="mt-8 max-w-md space-y-3" aria-hidden="true">
            {[
              ["bike 100", "Transport", "−₦100"],
              ["pure water 200", "Food & Drinks", "−₦200"],
              ["+ freelance 35000", "Freelance", "+₦35,000"],
            ].map(([msg, cat, amt]) => (
              <div
                key={msg}
                className="flex items-center gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-3.5 shadow-[var(--shadow-card)]"
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-ink)]">
                  <Send size={15} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{msg}</span>
                  <span className="block text-xs text-[var(--muted)]">
                    {cat} · via Telegram bot
                  </span>
                </span>
                <span
                  className={`text-sm font-bold tabular-nums ${
                    amt.startsWith("+") ? "text-[var(--income)]" : "text-[var(--ink)]"
                  }`}
                >
                  {amt}
                </span>
              </div>
            ))}
          </div>

          <p className="mt-6 flex max-w-md items-start gap-2 text-[13px] leading-relaxed text-[var(--muted)]">
            <Lock size={15} className="mt-0.5 shrink-0" />
            Private to your account. No noise, no judgement — just your money,
            clearly kept.
          </p>
        </section>

        {/* Sign-in card */}
        <section
          className="animate-rise order-1 mx-auto w-full max-w-md rounded-[1.75rem] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[var(--shadow-card)] sm:p-8 lg:order-2"
          style={{ animationDelay: "80ms" }}
          aria-label="Sign in"
        >
          <h2 className="text-2xl font-bold tracking-tight">
            {mode === "signin" ? "Welcome back." : "Start tracking."}
          </h2>
          <p className="mt-1.5 text-sm text-[var(--muted)]">
            Your money records are private to your account.
          </p>

          {!configured && (
            <p className="mt-5 rounded-2xl bg-[var(--warning-soft)] p-4 text-sm leading-relaxed text-[var(--warning-ink)]">
              Firebase is not configured yet. Add the NEXT_PUBLIC_FIREBASE_*
              values from your Firebase Web App to .env.local (locally) or
              your Vercel project settings, then restart. See the README
              setup steps.
            </p>
          )}

          <button
            type="button"
            onClick={handleGoogle}
            disabled={busy || !configured}
            className="mt-6 flex min-h-12 w-full items-center justify-center gap-3 rounded-full bg-[var(--accent)] px-5 text-[15px] font-semibold text-white shadow-[var(--shadow-hero)] transition hover:bg-[var(--accent-hover)] active:scale-[0.99] disabled:opacity-50"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#fff" d="M12 11v3.6h5.1c-.45 2.4-2.5 3.9-5.1 3.9a5.9 5.9 0 1 1 0-11.8c1.5 0 2.8.55 3.8 1.45l2.7-2.7A9.5 9.5 0 1 0 12 21.5c4.6 0 9-3.35 9-9.5 0-.64-.06-1.26-.17-1.86H12z" opacity=".95"/>
            </svg>
            Continue with Google
          </button>
          <p className="mt-3 text-center text-[13px] text-[var(--muted)]">
            Recommended — one tap, no new password.
          </p>

          <div className="my-6 flex items-center gap-3" aria-hidden="true">
            <span className="h-px flex-1 bg-[var(--line)]" />
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
              or with email
            </span>
            <span className="h-px flex-1 bg-[var(--line)]" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-[13px] font-semibold text-[var(--ink-2)]">
                Email
              </label>
              <input
                id="login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-[15px] placeholder:text-[var(--muted)] transition focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)]"
                autoComplete="email"
              />
            </div>
            <div>
              <label htmlFor="login-password" className="block text-[13px] font-semibold text-[var(--ink-2)]">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="mt-1.5 min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-[15px] placeholder:text-[var(--muted)] transition focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-soft)]"
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
              />
            </div>
            {error && (
              <p role="alert" className="rounded-xl bg-[var(--danger-soft)] px-3.5 py-2.5 text-sm font-medium text-[var(--danger)]">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy || !configured}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full border border-[var(--line-strong)] px-5 text-[15px] font-semibold transition hover:border-[var(--accent)] hover:text-[var(--accent-ink)] active:scale-[0.99] disabled:opacity-50"
            >
              {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
              {!busy && <ArrowRight size={16} />}
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              setMode(mode === "signin" ? "signup" : "signin");
              setError(null);
            }}
            className="mt-5 min-h-11 w-full text-sm font-semibold text-[var(--accent-ink)] transition hover:underline"
          >
            {mode === "signin"
              ? "New here? Create an account"
              : "Already have an account? Sign in"}
          </button>
        </section>
      </div>
    </main>
  );
}
