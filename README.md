# Pocket Ledger

A simple personal ledger for tracking everyday money with as little friction as possible.

## Product direction

- **Website:** overview, transaction history, categories, reports, and CSV export.
- **Telegram bot:** quick transaction capture, with category suggestions that always require confirmation.
- **One shared backend:** each user's data is isolated by their authenticated user ID.
- **No built-in AI analysis:** users can export their records and analyze them with the tool of their choice.

## Stack

- Next.js App Router, React, TypeScript
- Tailwind CSS
- Firebase Authentication and Cloud Firestore
- Telegram Bot API
- Vercel

## Getting started

1. Install dependencies: `npm install`
2. Copy `.env.example` to `.env.local`
3. Add Firebase web app configuration values.
4. Start the development server: `npm run dev`

## Current status

Initial application scaffold and dashboard UI. Authentication, Firestore data model, transaction flows, reporting, CSV export, and Telegram integration are not implemented yet.
