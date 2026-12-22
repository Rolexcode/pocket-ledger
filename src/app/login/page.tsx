"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
} from "firebase/auth";
import { Wallet } from "lucide-react";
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
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-10">
      <div className="flex items-center gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--green)] text-white">
          <Wallet size={19} />
        </span>
        <span className="text-lg font-semibold tracking-tight">pocket ledger</span>
      </div>
      <h1 className="mt-8 text-2xl font-semibold tracking-tight">
        {mode === "signin" ? "Welcome back." : "Start tracking."}
      </h1>
      <p className="mt-2 text-sm text-[var(--muted)]">
        Your money records are private to your account.
      </p>

      {!configured && (
        <p className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          Firebase is not configured yet. Add the NEXT_PUBLIC_FIREBASE_* values
          from your Firebase Web App to .env.local (locally) or your Vercel
          project settings, then restart. See the README setup steps.
        </p>
      )}

      <button
        type="button"
        onClick={handleGoogle}
        disabled={busy || !configured}
        className="mt-6 w-full rounded-xl bg-[var(--green)] px-4 py-3 text-sm font-medium text-white transition hover:bg-[#10583d] disabled:opacity-50"
      >
        Continue with Google
      </button>
      <p className="mt-3 text-center text-xs text-[var(--muted)]">
        Recommended — one tap, no new password. Or use email below.
      </p>

      <form onSubmit={handleSubmit} className="mt-5 space-y-3">
        <label className="block text-sm font-medium">
          Email
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded-xl border border-[var(--line)] bg-white px-3.5 py-2.5"
            autoComplete="email"
          />
        </label>
        <label className="block text-sm font-medium">
          Password
          <input
            type="password"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded-xl border border-[var(--line)] bg-white px-3.5 py-2.5"
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
          />
        </label>
        {error && <p className="text-sm text-red-700">{error}</p>}
        <button
          type="submit"
          disabled={busy || !configured}
          className="w-full rounded-xl border border-[var(--line)] bg-white px-4 py-2.5 text-sm font-medium disabled:opacity-50"
        >
          {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
        </button>
      </form>

      <button
        type="button"
        onClick={() => {
          setMode(mode === "signin" ? "signup" : "signin");
          setError(null);
        }}
        className="mt-5 text-sm font-medium text-[var(--green)]"
      >
        {mode === "signin"
          ? "New here? Create an account"
          : "Already have an account? Sign in"}
      </button>
    </main>
  );
}
