import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

/**
 * Server-only Firebase Admin access for the Telegram webhook.
 * Credentials come from FIREBASE_SERVICE_ACCOUNT_JSON in the hosting
 * environment (raw JSON or base64-encoded JSON). Never expose this to
 * the browser and never commit it.
 */
let cachedDb: Firestore | null = null;

export function getAdminDb(): Firestore {
  if (cachedDb) return cachedDb;

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) {
    throw new Error(
      "FIREBASE_SERVICE_ACCOUNT_JSON is not set in the server environment.",
    );
  }

  const jsonText = raw.trim().startsWith("{")
    ? raw
    : Buffer.from(raw, "base64").toString("utf8");
  const serviceAccount = JSON.parse(jsonText) as {
    project_id: string;
    client_email: string;
    private_key: string;
  };

  const app: App =
    getApps()[0] ??
    initializeApp({
      credential: cert({
        projectId: serviceAccount.project_id,
        clientEmail: serviceAccount.client_email,
        privateKey: serviceAccount.private_key.replace(/\\n/g, "\n"),
      }),
    });

  cachedDb = getFirestore(app);
  return cachedDb;
}
