/**
 * MindSphere AI — Firebase Configuration & Initialization
 *
 * Replace the placeholder values below with your Firebase Web App config
 * from Firebase Console -> Project Settings -> Your apps -> Web app.
 *
 * Note: Firebase web config values (apiKey, authDomain, projectId) are safe
 * client identifiers. Your LLM API key (Gemini/Claude) MUST NEVER go here;
 * keep it strictly inside Firebase Cloud Functions (functions/index.js).
 */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

export const firebaseConfig = {
  apiKey: "YOUR_FIREBASE_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_APP_ID",
};

// Cloud Function endpoint (uses Firebase Hosting rewrite /api/chat by default)
export const CHAT_API_URL = "/api/chat";

export const isFirebaseConfigured =
  Boolean(firebaseConfig.apiKey) &&
  !firebaseConfig.apiKey.startsWith("YOUR_") &&
  !firebaseConfig.projectId.startsWith("YOUR_");

let app = null;
let auth = null;
let db = null;

if (isFirebaseConfigured) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
}

export { app, auth, db };
