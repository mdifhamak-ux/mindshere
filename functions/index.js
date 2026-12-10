/**
 * MindSphere AI — Cloud Functions Backend
 *
 * Exposes `chatWithMindSphere` (HTTPS endpoint rewritten to /api/chat in firebase.json).
 * - Verifies the user's Firebase Auth ID token
 * - Reads the user's latest stress score and mood entry from Cloud Firestore
 * - Calls the Gemini API (or optional Claude API) with the API key kept securely server-side
 */

const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const logger = require("firebase-functions/logger");
const admin = require("firebase-admin");

admin.initializeApp();
const db = admin.firestore();

// Store API key safely in Firebase Secret Manager (or functions/.env locally)
const geminiApiKey = defineSecret("GEMINI_API_KEY");

const BASE_SYSTEM_PROMPT =
  "You are MindSphere, a warm, empathetic, non-judgmental wellness companion. " +
  "Listen actively, ask gentle follow-up questions, and suggest simple coping " +
  "techniques such as breathing, grounding, journaling, and short walks. You are " +
  "not a doctor and must not diagnose or prescribe. If the user mentions self-harm " +
  "or suicide, respond with compassion and encourage them to contact a local " +
  "helpline or emergency services right away.";

/**
 * Fetch the authenticated user's latest stress check and mood entry
 * directly from Firestore so context cannot be spoofed across users.
 */
async function getUserWellnessContext(uid) {
  const contextParts = [];

  try {
    const stressSnap = await db
      .collection("stressResults")
      .where("userId", "==", uid)
      .orderBy("createdAt", "desc")
      .limit(1)
      .get();

    if (!stressSnap.empty) {
      const latestStress = stressSnap.docs[0].data();
      const dateStr = latestStress.createdAt?.toDate
        ? latestStress.createdAt.toDate().toISOString().split("T")[0]
        : "recently";
      contextParts.push(
        `Latest PSS-10 Stress Check (${dateStr}): ${latestStress.score}/40 (${latestStress.level} stress).`
      );
    }

    const moodSnap = await db
      .collection("moodEntries")
      .where("userId", "==", uid)
      .orderBy("createdAt", "desc")
      .limit(1)
      .get();

    if (!moodSnap.empty) {
      const latestMood = moodSnap.docs[0].data();
      const dateStr = latestMood.createdAt?.toDate
        ? latestMood.createdAt.toDate().toISOString().split("T")[0]
        : "recently";
      const noteInfo = latestMood.note ? ` Note: "${latestMood.note}"` : "";
      contextParts.push(
        `Latest Mood Check-in (${dateStr}): ${latestMood.mood}.${noteInfo}`
      );
    }
  } catch (err) {
    logger.warn("Could not load full wellness context from Firestore", {
      uid,
      error: err.message,
    });
  }

  return contextParts.join(" ");
}

/**
 * Call Google Gemini API securely from the backend.
 */
async function callGemini({ apiKey, systemInstruction, history, userMessage }) {
  const contents = [];

  // Include recent turns for conversational continuity (max 10 turns)
  if (Array.isArray(history)) {
    for (const msg of history.slice(-10)) {
      if (!msg || typeof msg.text !== "string") continue;
      contents.push({
        role: msg.role === "assistant" ? "model" : "user",
        parts: [{ text: msg.text.slice(0, 2000) }],
      });
    }
  }

  contents.push({
    role: "user",
    parts: [{ text: userMessage }],
  });

  const url =
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemInstruction }],
      },
      contents,
      generationConfig: {
        temperature: 0.75,
        topP: 0.9,
        maxOutputTokens: 500,
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini API error (${response.status}): ${errText}`);
  }

  const data = await response.json();
  const reply =
    data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";

  if (!reply) {
    throw new Error("Empty response returned by Gemini API.");
  }

  return reply;
}

/**
 * Optional Anthropic Claude API helper (if LLM_PROVIDER=claude is configured).
 */
async function callClaude({ apiKey, systemInstruction, history, userMessage }) {
  const messages = [];

  if (Array.isArray(history)) {
    for (const msg of history.slice(-10)) {
      if (!msg || typeof msg.text !== "string") continue;
      messages.push({
        role: msg.role === "assistant" ? "assistant" : "user",
        content: msg.text.slice(0, 2000),
      });
    }
  }

  messages.push({ role: "user", content: userMessage });

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-3-5-haiku-latest",
      max_tokens: 500,
      system: systemInstruction,
      messages,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Claude API error (${response.status}): ${errText}`);
  }

  const data = await response.json();
  const reply = data?.content?.[0]?.text?.trim() || "";
  if (!reply) {
    throw new Error("Empty response returned by Claude API.");
  }
  return reply;
}

exports.chatWithMindSphere = onRequest(
  {
    region: "us-central1",
    cors: true,
    secrets: [geminiApiKey],
    maxInstances: 10,
  },
  async (req, res) => {
    if (req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed. Use POST." });
    }

    // 1. Authenticate caller via Firebase ID Token
    const authHeader = req.headers.authorization || "";
    if (!authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        error: "Please sign in to chat with MindSphere AI.",
      });
    }

    const idToken = authHeader.slice(7).trim();
    let decodedToken;
    try {
      decodedToken = await admin.auth().verifyIdToken(idToken);
    } catch (err) {
      logger.warn("Invalid Firebase ID token", { error: err.message });
      return res.status(401).json({
        error: "Your session has expired. Please sign in again.",
      });
    }

    // 2. Validate request body
    const { message, history } = req.body || {};
    if (typeof message !== "string" || !message.trim()) {
      return res.status(400).json({ error: "Please enter a message first." });
    }

    const cleanMessage = message.trim().slice(0, 2000);

    // 3. Build personalized system prompt using user's latest Firestore stress & mood
    const wellnessContext = await getUserWellnessContext(decodedToken.uid);
    const systemInstruction = wellnessContext
      ? `${BASE_SYSTEM_PROMPT}\n\nUser's current private wellness context (use gently to personalize your empathy without sounding robotic): ${wellnessContext}`
      : BASE_SYSTEM_PROMPT;

    // 4. Call configured LLM provider (default: Gemini)
    try {
      const provider = (process.env.LLM_PROVIDER || "gemini").toLowerCase();
      let reply;

      if (provider === "claude" && process.env.ANTHROPIC_API_KEY) {
        reply = await callClaude({
          apiKey: process.env.ANTHROPIC_API_KEY,
          systemInstruction,
          history,
          userMessage: cleanMessage,
        });
      } else {
        const apiKey = geminiApiKey.value() || process.env.GEMINI_API_KEY;
        if (!apiKey) {
          logger.error("GEMINI_API_KEY secret is not configured.");
          return res.status(500).json({
            error:
              "MindSphere AI is not configured yet. Please set GEMINI_API_KEY in Firebase Secrets.",
          });
        }
        reply = await callGemini({
          apiKey,
          systemInstruction,
          history,
          userMessage: cleanMessage,
        });
      }

      return res.status(200).json({
        reply,
        contextUsed: Boolean(wellnessContext),
      });
    } catch (err) {
      logger.error("LLM request failed", { error: err.message });
      return res.status(502).json({
        error:
          "MindSphere is taking a brief pause and couldn't respond right now. Please try again in a moment.",
      });
    }
  }
);
