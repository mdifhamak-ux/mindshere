import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BASE_SYSTEM_PROMPT =
  "You are MindSphere, a warm, empathetic, non-judgmental wellness companion. " +
  "Listen actively, ask gentle follow-up questions, and suggest simple coping " +
  "techniques such as breathing, grounding, journaling, and short walks. You are " +
  "not a doctor and must not diagnose or prescribe. If the user mentions self-harm " +
  "or suicide, respond with compassion and encourage them to contact a local " +
  "helpline or emergency services right away.";

const CRISIS_REGEX =
  /\b(suicide|suicidal|kill myself|end my life|self[- ]?harm|hurt myself|want to die|don't want to live)\b/i;

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function buildFallbackReply(
  userMessage: string,
  latestMood: { mood: string; emoji: string } | null,
  latestStress: { score: number; level: string } | null
): string {
  if (CRISIS_REGEX.test(userMessage)) {
    return (
      "I'm really glad you reached out, and I'm so sorry you're carrying this much pain right now. " +
      "You deserve care and support—you don't have to go through this alone.\n\n" +
      "Please contact someone who can help right away:\n" +
      "• India Tele-MANAS: 14416 or 1800-891-4416 (24/7 free & confidential)\n" +
      "• Kiran Helpline: 1800-599-0019\n" +
      "• US & Canada: Call or text 988\n" +
      "• Or reach out to a trusted friend, family member, or local emergency services right now."
    );
  }

  const contextBits: string[] = [];
  if (latestMood) contextBits.push(`feeling ${latestMood.mood.toLowerCase()}`);
  if (latestStress) {
    contextBits.push(
      `a ${latestStress.level.toLowerCase()} stress score (${latestStress.score}/40)`
    );
  }
  const contextLine = contextBits.length
    ? `Keeping your recent check-in in mind (${contextBits.join(" and ")}), `
    : "";

  const lower = userMessage.toLowerCase();
  if (lower.includes("anxious") || lower.includes("panic") || lower.includes("worry")) {
    return (
      `${contextLine}it's completely okay to feel anxious when a lot is on your plate. Let's pause for 30 seconds together.\n\n` +
      "Try the 5-4-3-2-1 grounding check:\n" +
      "• 5 things you can see\n• 4 things you can touch\n• 3 things you can hear\n• 2 things you can smell\n• 1 slow breath out.\n\n" +
      "What feels like the biggest weight on your mind right now?"
    );
  }

  if (lower.includes("relax") || lower.includes("breath")) {
    return (
      `${contextLine}let's try a gentle 2-minute Box Breathing reset:\n\n` +
      "1. Inhale softly through your nose for 4 seconds.\n" +
      "2. Hold gently for 4 seconds.\n" +
      "3. Exhale slowly through your mouth for 4 seconds.\n" +
      "4. Rest for 4 seconds, and repeat 4 rounds.\n\n" +
      "How does your body feel after a couple of slow breaths?"
    );
  }

  return (
    `${contextLine}thank you for sharing that with me. I'm here to listen without judgment.\n\n` +
    "Sometimes putting feelings into words, jotting a quick journal note, or taking a short 5-minute walk helps create a little breathing room. " +
    "Would you like to talk a bit more about what's happening, or try a short grounding exercise?"
  );
}

async function callGemini(
  apiKey: string,
  systemInstruction: string,
  history: Array<{ role: string; text: string }>,
  userMessage: string
): Promise<string> {
  const contents = [];
  for (const msg of history.slice(-10)) {
    if (!msg || typeof msg.text !== "string") continue;
    contents.push({
      role: msg.role === "assistant" ? "model" : "user",
      parts: [{ text: msg.text.slice(0, 2000) }],
    });
  }
  contents.push({ role: "user", parts: [{ text: userMessage }] });

  const resp = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: {
          temperature: 0.75,
          topP: 0.9,
          maxOutputTokens: 500,
        },
      }),
    }
  );

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Gemini API error (${resp.status}): ${errText}`);
  }

  const data = await resp.json();
  const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
  if (!reply) throw new Error("Empty response from Gemini API.");
  return reply;
}

async function callClaude(
  apiKey: string,
  systemInstruction: string,
  history: Array<{ role: string; text: string }>,
  userMessage: string
): Promise<string> {
  const messages = [];
  for (const msg of history.slice(-10)) {
    if (!msg || typeof msg.text !== "string") continue;
    messages.push({
      role: msg.role === "assistant" ? "assistant" : "user",
      content: msg.text.slice(0, 2000),
    });
  }
  messages.push({ role: "user", content: userMessage });

  const resp = await fetch("https://api.anthropic.com/v1/messages", {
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

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Claude API error (${resp.status}): ${errText}`);
  }

  const data = await resp.json();
  const reply = data?.content?.[0]?.text?.trim() || "";
  if (!reply) throw new Error("Empty response from Claude API.");
  return reply;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed. Use POST." }, 405);
  }

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return jsonResponse({ error: "Please sign in to chat with MindSphere AI." }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const token = authHeader.replace("Bearer ", "").trim();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser(token);

    if (userError || !user) {
      return jsonResponse(
        { error: "Your session has expired. Please sign in again." },
        401
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawMessage = typeof body?.message === "string" ? body.message.trim() : "";
    const history = Array.isArray(body?.history) ? body.history : [];

    if (!rawMessage) {
      return jsonResponse({ error: "Please enter a message first." }, 400);
    }
    const cleanMessage = rawMessage.slice(0, 2000);

    // Fetch latest stress score & mood entry using RLS-scoped client
    const [{ data: stressRows }, { data: moodRows }] = await Promise.all([
      supabase
        .from("stress_results")
        .select("score, level, created_at")
        .order("created_at", { ascending: false })
        .limit(1),
      supabase
        .from("mood_entries")
        .select("mood, emoji, note, created_at")
        .order("created_at", { ascending: false })
        .limit(1),
    ]);

    const latestStress = stressRows?.[0] ?? null;
    const latestMood = moodRows?.[0] ?? null;

    const contextParts: string[] = [];
    if (latestStress) {
      const d = String(latestStress.created_at).split("T")[0];
      contextParts.push(
        `Latest PSS-10 Stress Check (${d}): ${latestStress.score}/40 (${latestStress.level} stress).`
      );
    }
    if (latestMood) {
      const d = String(latestMood.created_at).split("T")[0];
      const noteInfo = latestMood.note ? ` Note: "${latestMood.note}"` : "";
      contextParts.push(`Latest Mood Check-in (${d}): ${latestMood.mood}.${noteInfo}`);
    }

    const systemInstruction = contextParts.length
      ? `${BASE_SYSTEM_PROMPT}\n\nUser's current private wellness context (use gently to personalize your empathy without sounding robotic): ${contextParts.join(" ")}`
      : BASE_SYSTEM_PROMPT;

    const geminiKey = Deno.env.get("GEMINI_API_KEY");
    const claudeKey = Deno.env.get("ANTHROPIC_API_KEY");

    let reply: string;
    let provider = "fallback";

    if (geminiKey) {
      reply = await callGemini(geminiKey, systemInstruction, history, cleanMessage);
      provider = "gemini";
    } else if (claudeKey) {
      reply = await callClaude(claudeKey, systemInstruction, history, cleanMessage);
      provider = "claude";
    } else {
      reply = buildFallbackReply(cleanMessage, latestMood, latestStress);
    }

    return jsonResponse({
      reply,
      provider,
      contextUsed: contextParts.length > 0,
    });
  } catch (err) {
    console.error("chat-with-mindsphere error:", err);
    return jsonResponse(
      {
        error:
          "MindSphere is taking a brief pause and couldn't respond right now. Please try again in a moment.",
      },
      502
    );
  }
});
