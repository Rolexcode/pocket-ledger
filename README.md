# Pocket Ledger

A simple personal ledger for tracking everyday money with as little friction as possible.

## Product direction

- **Website:** overview, transaction history, categories, reports, and CSV export.
- **Telegram bot:** quick transaction capture, with category suggestions that always require confirmation.
- **One shared backend:** each user's data is isolated under their authenticated user ID.
- **No built-in AI analysis:** users can export their records and analyze them with the tool of their choice.

## Stack

- Next.js App Router, React, TypeScript
- Tailwind CSS
- Firebase Authentication and Cloud Firestore
- Telegram Bot API
- Vercel

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env.local`.
3. Create a Firebase project and register a Web App.
4. Fill in the `NEXT_PUBLIC_FIREBASE_*` values from the Firebase Web App configuration.
5. Enable the sign-in providers you intend to use in Firebase Authentication.
6. Deploy the included Firestore rules with `firebase deploy --only firestore:rules`.
7. Start the app with `npm run dev`.

Never put Firebase Admin credentials or the Telegram bot token in a `NEXT_PUBLIC_*` variable. The Telegram token belongs only in a trusted server environment.

## Data model

All personal records live below `users/{uid}`:

- `transactions/{transactionId}`
- `categories/{categoryId}`
- `accounts/{accountId}`

The Firestore rules allow a signed-in user to access only their own user document and subcollections. Keep these rules deployed; client-side user filtering is not a security boundary.

Amounts are stored as integer minor units (kobo for NGN) to avoid floating-point arithmetic errors. A transfer is a distinct transaction kind with source and destination accounts; it is not income or an expense.

## Current implementation

- Initial Next.js dashboard scaffold
- Firebase client initialization
- Transaction create, list, update, and delete functions
- Personal category and account data operations
- Firestore user-isolation rules

Authentication screens, connected dashboard state, reports, CSV export, and Telegram integration are still to be built.
