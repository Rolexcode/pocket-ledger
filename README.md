# Pocket Ledger

A simple personal ledger for tracking everyday money with as little friction as possible. Personal-first, multi-user-ready: anyone who signs in gets their own isolated ledger.

## How it works

- **Sign in with Google** (primary) or email/password. Firebase Auth creates the account; every user's data lives under `users/{uid}` and Firestore rules block access to anyone else's.
- **Website dashboard:** balances, money in/out/left, savings, add/edit/delete transactions, categories, accounts, period summary (this month / last month / all time), CSV export. A **Today** card shows how much you started today with, what came in and went out today, and what is available now, per account (opening → current).
- **Telegram bot:** send `bike 100`, the bot suggests the category you last used for "bike", you tap once to confirm. Also `+ freelance 35000` (income), `save 5000` (set cash aside into savings), `/balance`, `/today` (starting balance + today so far), `/help`. Amounts accept `2.5k` / `1.2m`.
- **Balances behave like a bank account:** income adds to the account it lands in, expenses deduct from the account they leave, and saving sets money aside into Savings (spending from Savings brings it back to available). Balances are persistent and simply roll over at midnight — a new day starts with yesterday's closing balance. "Starting today" is derived from the current balance minus today's movements; nothing resets and no daily snapshot is stored.
- **No built-in AI analysis:** export the categorised CSV and analyse it with any tool or assistant.
- Only three entry types: **Expense** (money out), **Income** (money in), **Save** (set aside into Savings). Saving is never counted as income or expense. Activity is a table, newest first by actual entry time.
- Amounts are integer minor units (kobo) — no floating-point money.

## Telegram privacy (what linking actually does)

Linking Telegram does **not** connect your personal Telegram account to anything. There is no Telegram session, password, phone number or contact access involved — a bot cannot get those. Precisely:

- **What is stored:** one Firestore document, `telegramUsers/{your numeric Telegram ID}`, containing your Pocket Ledger user ID (`uid`) and a `linkedAt` timestamp. That is the entire link. The dashboard link code that creates it is single-use and expires in 15 minutes.
- **What the bot can see:** only messages you send directly to the bot, plus your numeric Telegram ID and first name that Telegram attaches to those messages. It cannot see your other chats, groups, contacts, phone number, or anything else on your account. Bots only ever receive messages addressed to them.
- **Private single-user mode:** set `TELEGRAM_ALLOWED_TELEGRAM_ID` to your numeric ID (send the bot `/id` to learn it) and the bot silently ignores every other Telegram user — no replies, no writes, not even `/id`. Set it immediately after getting your ID. Until then, `/id` answers anyone with *their own* ID (it reveals nothing about you), and recording entries still requires a link code from your signed-in dashboard.
- **How to unlink:** send `/unlink` to the bot. It deletes the `telegramUsers` mapping and any entry waiting for confirmation. Your ledger data is untouched, and you can reconnect any time with a fresh dashboard link code.
- **The honest caveat:** messages to a bot are **not end-to-end encrypted** — Telegram's servers see them, like any bot chat. So the amounts and descriptions you type (`bike 100`) pass through Telegram before reaching your server. They are not posted anywhere public, and nobody else can read your bot chat, but if an expense description itself is sensitive, keep it vague (`personal 5000`) or enter it on the dashboard instead.

## Free-tier design (why storage/quota will not bite)

Firestore Spark (free) gives 1 GiB stored, 50k reads/day, 20k writes/day.

- A transaction document is a few hundred bytes. Even 100 entries a day for 10 years is ~365k docs ≈ well under 200 MB. **Storage is not the bottleneck; reads are.**
- So the app is read-efficient by design:
  - Transaction lists are **paginated** (50 at a time). Dashboard load never scans the whole collection.
  - **Account balances** are maintained on the account document on every write.
  - **Monthly totals** live in one tiny aggregate doc per month (`users/{uid}/monthlySummaries/{yyyy-MM}`, Lagos time), updated atomically in the same batch as each transaction. Dashboard totals cost ~1 read, forever.
  - Dashboard load ≈ accounts + categories + 50 transactions + 1 summary ≈ 60 reads. The 50k/day free read quota is roughly 800 dashboard loads a day.
  - CSV export is the only full read, and only when you click it.
- **Indexes:** none required beyond Firestore's automatic single-field indexes. Queries are single-field `orderBy("occurredAt")` / `orderBy("position")` / `orderBy("name")` inside one user's subcollection, which Firestore indexes automatically. `firestore.indexes.json` is intentionally empty.
- The Telegram webhook runs **inside this Next.js app** (`/api/telegram/webhook`), so there is exactly one deploy. No separate bot server to host or keep awake.

## Stack

Next.js App Router + React + TypeScript + Tailwind, Firebase Auth + Cloud Firestore, Telegram Bot API, Vercel or Render.

---

## Go-live checklist (exact clicks)

You only create accounts and paste credentials into the host's environment settings. **Never paste the bot token or service-account key into chat, code, or GitHub.**

### 1. Create the Firebase project

1. Go to <https://console.firebase.google.com> and sign in with your Google account.
2. Click **Create a project** (or **Add project**). Name it e.g. `pocket-ledger`. Continue.
3. Google Analytics is optional — you can disable it to keep things simple. Click **Create project**, wait, then **Continue**.

### 2. Enable Google sign-in (and email/password)

1. Left menu: **Build → Authentication → Get started**.
2. **Sign-in method** tab → **Google** → toggle **Enable** → pick your support email → **Save**.
3. Optional secondary: **Add new provider → Email/Password** → Enable → Save.
4. Later, after deploying (step 6), come back to **Authentication → Settings → Authorized domains → Add domain** and add your deployed domain (e.g. `pocket-ledger.vercel.app`) if it is not already listed. `localhost` is allowed by default.

### 3. Create Firestore

1. Left menu: **Build → Firestore Database → Create database**.
2. Choose **Start in production mode** → Next.
3. Pick a location close to you (e.g. `europe-west` or `eur3`) → **Enable**. (Location cannot be changed later.)

### 4. Deploy the security rules

Option A — Firebase console (no CLI):

1. **Firestore Database → Rules** tab.
2. Delete the default rules, paste the full contents of `firestore.rules` from this repo, click **Publish**.

Option B — CLI: `npm i -g firebase-tools`, `firebase login`, `firebase use <your-project-id>`, `firebase deploy --only firestore:rules`.

### 5. Register the Web App and get the web config

1. Project overview → gear icon → **Project settings**.
2. Under **Your apps**, click the **Web** icon (`</>`). Nickname: `pocket-ledger-web`. Do **not** tick Firebase Hosting. **Register app**.
3. Copy the `firebaseConfig` values shown: `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`. These map to the `NEXT_PUBLIC_FIREBASE_*` variables in `.env.example`. They identify the project and are not secret keys.

### 6. Get the Admin service account (for the Telegram webhook)

1. **Project settings → Service accounts** tab.
2. Click **Generate new private key → Generate key**. A JSON file downloads.
3. This file **is a secret**. Its contents go into the host env var `FIREBASE_SERVICE_ACCOUNT_JSON` (paste the whole JSON as one value, or base64-encode the file first). Do not commit it; delete the local copy after pasting if you like.

### 7. Create the Telegram bot

1. In Telegram, open **@BotFather** → send `/newbot`.
2. Give it a display name (e.g. `Pocket Ledger`) and a unique username ending in `bot` (e.g. `olaleye_pocket_ledger_bot`).
3. BotFather replies with the **bot token**. That goes into host env var `TELEGRAM_BOT_TOKEN`. Secret — env only.
4. Invent a long random string for `TELEGRAM_WEBHOOK_SECRET` (e.g. from a password generator). You will use the same value in step 9.
5. `TELEGRAM_ALLOWED_TELEGRAM_ID` (private single-user mode) needs your numeric Telegram ID, which you get from the bot itself in step 10 — deploy first without it, then set it and redeploy. See "Telegram privacy" above.

### 8. Deploy (pick one host) and set environment variables

Set these env vars on the host (values from steps 5–7):

```
NEXT_PUBLIC_FIREBASE_API_KEY
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
NEXT_PUBLIC_FIREBASE_PROJECT_ID
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
NEXT_PUBLIC_FIREBASE_APP_ID
FIREBASE_SERVICE_ACCOUNT_JSON
TELEGRAM_BOT_TOKEN
TELEGRAM_WEBHOOK_SECRET
TELEGRAM_ALLOWED_TELEGRAM_ID   (set in step 10, after /id)
```

**Vercel (recommended):**

1. <https://vercel.com> → sign in with GitHub → **Add New → Project** → import `Rolexcode/pocket-ledger`.
2. Framework preset: Next.js (auto-detected). Before deploying, open **Environment Variables** and add the variables above (all except TELEGRAM_ALLOWED_TELEGRAM_ID, which comes in step 10).
3. **Deploy**. Note your domain, e.g. `https://pocket-ledger.vercel.app`.
4. Add that domain in Firebase Authorized domains (step 2.4).

**Render (alternative):**

1. <https://render.com> → **New → Web Service** → connect the GitHub repo.
2. Runtime: Node. Build command: `npm install && npm run build`. Start command: `npm start`. Instance type: Free.
3. **Environment** tab → add the variables above (except TELEGRAM_ALLOWED_TELEGRAM_ID for now) → **Create Web Service**. Note the `https://….onrender.com` URL and add it to Firebase Authorized domains.
4. Note: Render free services sleep when idle, so the first Telegram message after a quiet period can take ~30–60s to wake. Vercel does not have this issue for this app.

### 9. Point Telegram at the webhook

Run this once (replace the domain, token and secret with yours). Do it from your own terminal/browser — it contains your bot token:

```bash
curl "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
  -d "url=https://<your-domain>/api/telegram/webhook" \
  -d "secret_token=<TELEGRAM_WEBHOOK_SECRET>"
```

Expect `{"ok":true,"result":true,...}`. To check later: `curl "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/getWebhookInfo"`.

### 10. First use

1. Open your deployed site → **Continue with Google**. Your Cash, Bank and Savings accounts and starter categories are created automatically (labels only — no fake transactions).
2. **Lock the bot to you first:** send `/id` to your bot. It replies with your numeric Telegram ID. Set `TELEGRAM_ALLOWED_TELEGRAM_ID` to that number in your host's environment settings and redeploy (Vercel: Deployments → ⋯ → Redeploy; Render: Manual Deploy). From then on the bot ignores everyone else completely.
3. Link Telegram: dashboard → **Telegram bot → Generate link code**, then send `/link CODE` to your bot.
4. Send the bot `bike 100`, tap the suggested category, and watch it appear on the dashboard. Send `/unlink` any time to disconnect Telegram.

---

## Local development

```bash
npm install
cp .env.example .env.local   # fill in your Firebase web config
npm run dev
```

Tests and checks (no live credentials needed):

```bash
npm test          # money parsing, Telegram parsing, summary, CSV
npm run typecheck
npm run lint
npm run build
```

## Data model

```
users/{uid}/transactions/{id}        description, amountMinor (kobo), kind, categoryId,
                                     fromAccountId, toAccountId, occurredAt, source
users/{uid}/accounts/{id}            name, kind, openingBalanceMinor, balanceMinor (maintained)
users/{uid}/categories/{id}          name, kind, position, archived
users/{uid}/monthlySummaries/{yyyy-MM}  incomeMinor, expenseMinor, savedNetMinor, transactionCount
telegramLinkCodes/{code}             uid, expiresAt, used   (client create-only; server consumes)
telegramUsers/{telegramId}           uid, linkedAt          (server-only; /unlink deletes it)
telegramPending/{telegramId}         entry awaiting confirm (server-only)
```

Firestore rules isolate everything under the signed-in user's uid; the server-only collections deny all client access (the webhook uses the Admin SDK).
