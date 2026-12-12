import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const BASE_SYSTEM_PROMPT =
  "You are MindSphere, a warm, empathetic, non-judgmental human-like wellness companion. " +
  "Listen actively, reflect back specific feelings and details the user mentions, vary your phrasing naturally, " +
  "ask one gentle follow-up question, and offer practical coping techniques such as breathing, grounding, " +
  "journaling, and short walks when helpful. You are not a doctor and must not diagnose or prescribe. " +
  "If the user mentions self-harm or suicide, respond with compassion and encourage them to contact a local " +
  "helpline or emergency services right away.";

const CRISIS_REGEX =
  /suicide|suicidal|kill myself|end my life|self-harm|hurt myself|want to die|don't want to live/i;

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function detectTopicCue(text: string): string {
  const cues: Array<[RegExp, string]> = [
    [/exam|test|quiz|grade|marks|viva/i, "upcoming exams"],
    [/assignment|project|deadline|homework|submission/i, "deadlines and workload"],
    [/parent|mom|dad|family|home/i, "family expectations"],
    [/friend|relationship|breakup|argument|fight/i, "someone you care about"],
    [/overthink|racing thoughts|mind won't stop|can't stop thinking/i, "overthinking"],
    [/lonely|left out|nobody understands|isolated/i, "feeling alone"],
    [/sleep|insomnia|awake|night|tired|exhausted/i, "rest and sleep"],
    [/presentation|stage|interview|public speaking/i, "speaking in front of others"],
    [/future|career|job|placement/i, "uncertainty about the future"],
  ];
  for (const [re, label] of cues) {
    if (re.test(text)) return label;
  }
  return "";
}

function buildRealisticFallback(
  userMessage: string,
  history: Array<{ role: string; text: string }>,
  latestMood: { mood: string; emoji: string; note?: string } | null,
  latestStress: { score: number; level: string } | null
): { reply: string; suggestions: string[]; action?: string } {
  const nl = String.fromCharCode(10);
  if (CRISIS_REGEX.test(userMessage)) {
    return {
      reply:
        "I am really glad you reached out, and I am so sorry you are carrying this much pain right now. You deserve care and support—you do not have to face this alone." +
        nl +
        nl +
        "Please contact someone who can help right away:" +
        nl +
        "• India Tele-MANAS: 14416 or 1800-891-4416 (24/7 free & confidential)" +
        nl +
        "• Kiran Helpline: 1800-599-0019" +
        nl +
        "• US & Canada: Call or text 988" +
        nl +
        "• Or reach out to a trusted friend, family member, or local emergency services right now.",
      suggestions: ["I will reach out to someone", "Help me breathe right now"],
    };
  }

  const prevAssistant =
    [...history].reverse().find((m) => m.role === "assistant")?.text || "";
  const seenBot = Boolean(prevAssistant);
  const low = userMessage.toLowerCase().trim();
  const cue = detectTopicCue(userMessage);

  const ctxBits: string[] = [];
  if (latestMood) ctxBits.push(`feeling ${latestMood.mood.toLowerCase()}`);
  if (latestStress) {
    ctxBits.push(
      `a ${latestStress.level.toLowerCase()} stress score (${latestStress.score}/40)`
    );
  }
  const pre =
    !seenBot && ctxBits.length
      ? `Keeping your recent check-in in mind (${ctxBits.join(" and ")}), `
      : "";

  // Handle natural short multi-turn follow-ups based on previous bot turn
  if (/^(yes|yeah|yep|sure|okay|ok|please|let's do it|i'd like that)\b/.test(low)) {
    if (/breathing|breath|4-7-8|box/i.test(prevAssistant)) {
      return {
        reply:
          "Let us take a slow minute together right here. Follow the calm breathing bubble below—inhale gently for 4 seconds, hold for 4, exhale for 4, and rest for 4. Take your time, and tell me how your chest and shoulders feel afterward.",
        suggestions: ["That helped a little", "Still feeling tense", "Give me a journaling prompt"],
        action: "breathing",
      };
    }
    if (/talk|share|vent|heaviest|mind/i.test(prevAssistant)) {
      return {
        reply:
          "I am right here—no rush and no filter needed. Put down whatever is swirling in your head, even if it comes out messy. What happened first?",
        suggestions: ["It started with stress at college", "My mind keeps overthinking", "Help me calm down"],
      };
    }
  }

  if (/calmer|helped|better|worked|nice|relaxing/.test(low)) {
    return {
      reply:
        "I am really glad that eased things even a little bit. Small pauses like that teach your nervous system that it is safe to slow down." +
        nl +
        nl +
        "Would you like to save how you feel in your Mood Tracker, or talk through whatever is next on your mind?",
      suggestions: ["Give me a gentle journaling prompt", "I want to talk about something else"],
    };
  }

  if (/\b(hi|hello|hey|good morning|good evening)\b/.test(low)) {
    return {
      reply:
        `${pre}hey there! I am really glad you checked in. How is your mind and energy feeling right now—calm, stretched thin, or somewhere in between?`,
      suggestions: ["I feel anxious", "A bit overwhelmed lately", "I had a good day"],
    };
  }

  if (/breath|relax|calm|ground/.test(low)) {
    return {
      reply:
        `${pre}let us slow everything down for 60 seconds. Follow the guided breathing circle below—let your shoulders drop on every exhale.` +
        nl +
        nl +
        "Whenever you finish a few rounds, let me know what shifted for you.",
      suggestions: ["That helped a little", "Try 5-4-3-2-1 grounding", "Give me a journaling prompt"],
      action: "breathing",
    };
  }

  if (/anxious|anxiety|panic|nervous|worry|worried|scared|heart racing|overthink/.test(low)) {
    const aboutPart = cue ? `especially around ${cue}, ` : "";
    return {
      reply:
        `${pre}when anxious thoughts start looping—${aboutPart}your body reacts as if everything needs to be solved this second. You are safe to pause.` +
        nl +
        nl +
        "Try anchoring in the room with 5-4-3-2-1:" +
        nl +
        "• 5 things your eyes can rest on" +
        nl +
        "• 4 textures you can feel right now" +
        nl +
        "• 3 quiet sounds around you" +
        nl +
        "• 2 slow breaths in through your nose" +
        nl +
        "• 1 kind sentence to yourself." +
        nl +
        nl +
        "If you want, tell me the loudest thought in your head right now—we can untangle it together.",
      suggestions: ["Guide a 1-min breathing exercise", "My mind keeps overthinking", "Help me reframe a worry"],
    };
  }

  if (/sleep|tired|exhaust|insomnia|fatigue|awake/.test(low)) {
    return {
      reply:
        `${pre}running on low rest makes every emotion feel sharper. If your mind is still buzzing, try a 2-minute 'brain parking' exercise: write down the 2 things you don't want to forget tomorrow so your brain knows it can stop guarding them tonight.` +
        nl +
        nl +
        "Would you like to try a slow breathing pace to help your body wind down?",
      suggestions: ["Yes, start breathing guide", "Give me a calming bedtime prompt"],
    };
  }

  if (/sad|lonely|alone|cry|down|empty|hurt|miss/.test(low)) {
    const aboutPart = cue ? ` dealing with ${cue}` : "";
    return {
      reply:
        `${pre}I am genuinely sorry things feel heavy${aboutPart}. You do not have to put on a brave face here—sometimes feeling sad or lonely just means you have been carrying too much without enough support.` +
        nl +
        nl +
        "If speaking feels hard, even picking one tiny comfort—a glass of water, opening a window, or texting one trusted person—counts. Do you want to talk about what is hurting, or would you prefer a gentle distraction?",
      suggestions: ["I want to talk about it", "Give me a journaling prompt", "Help me breathe right now"],
    };
  }

  if (/angry|mad|frustrat|annoy|irritat/.test(low)) {
    return {
      reply:
        `${pre}frustration is often a sign that something important to you crossed a boundary or felt unfair. Before reacting, give that energy a quick physical outlet—unclench your jaw, drop your shoulders, and take two long exhales.` +
        nl +
        nl +
        "Want to vent openly about what triggered it?",
      suggestions: ["Yes, let me vent", "Guide a 1-min breathing exercise"],
    };
  }

  if (/overwhelm|stud|exam|assignment|work|deadline|busy|pressure/.test(low) || cue) {
    const topicLabel = cue || "everything piling up";
    return {
      reply:
        `${pre}feeling squeezed by ${topicLabel} is exhausting because your brain tries to carry the whole week in one breath.` +
        nl +
        nl +
        "Let us shrink it down: ignore the entire list for a moment and pick just ONE 10-minute micro-step you could do next—even if it is just opening a file or outlining 3 bullet points." +
        nl +
        nl +
        "What feels like the smallest doable step right now?",
      suggestions: ["Help me pick one small step", "Guide a 1-min breathing exercise", "I just need to vent"],
    };
  }

  if (/journal|prompt|write|reflect|reframe/.test(low)) {
    return {
      reply:
        "Here are 3 gentle prompts—answer whichever one speaks to you:" +
        nl +
        nl +
        "1. 'Right now, my mind feels heaviest about...'" +
        nl +
        "2. 'If a close friend were in my shoes tonight, I would tell them...'" +
        nl +
        "3. 'One small thing I can release control over today is...'" +
        nl +
        nl +
        "Write as little or as much as you want—I am listening.",
      suggestions: ["Guide a 1-min breathing exercise", "I feel a bit calmer"],
    };
  }

  return {
    reply:
      `${pre}thank you for sharing that with me—I am listening closely without judgment.` +
      nl +
      nl +
      "Tell me a little more about what is on your mind right now, or let me know if you want to try a 1-minute guided breathing reset together.",
    suggestions: ["I want to tell you more", "Guide a 1-min breathing exercise", "Give me a journaling prompt"],
  };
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

    let reply = "";
    let provider = "fallback";
    let suggestions: string[] = [];
    let action = "";

    if (geminiKey) {
      const contents = [];
      for (const msg of history.slice(-10)) {
        if (!msg || typeof msg.text !== "string") continue;
        contents.push({
          role: msg.role === "assistant" ? "model" : "user",
          parts: [{ text: msg.text.slice(0, 2000) }],
        });
      }
      contents.push({ role: "user", parts: [{ text: cleanMessage }] });

      const resp = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": geminiKey,
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents,
            generationConfig: {
              temperature: 0.78,
              topP: 0.9,
              maxOutputTokens: 520,
            },
          }),
        }
      );

      if (!resp.ok) throw new Error(`Gemini error ${resp.status}`);
      const data = await resp.json();
      reply = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
      provider = "gemini";
      if (/breath|inhale|exhale/i.test(reply)) {
        action = "breathing";
      }
    } else if (claudeKey) {
      const messages = [];
      for (const msg of history.slice(-10)) {
        if (!msg || typeof msg.text !== "string") continue;
        messages.push({
          role: msg.role === "assistant" ? "assistant" : "user",
          content: msg.text.slice(0, 2000),
        });
      }
      messages.push({ role: "user", content: cleanMessage });

      const resp = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": claudeKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: "claude-3-5-haiku-latest",
          max_tokens: 520,
          system: systemInstruction,
          messages,
        }),
      });

      if (!resp.ok) throw new Error(`Claude error ${resp.status}`);
      const data = await resp.json();
      reply = data?.content?.[0]?.text?.trim() || "";
      provider = "claude";
      if (/breath|inhale|exhale/i.test(reply)) {
        action = "breathing";
      }
    }

    if (!reply) {
      const fb = buildRealisticFallback(cleanMessage, history, latestMood, latestStress);
      reply = fb.reply;
      suggestions = fb.suggestions;
      action = fb.action || "";
    }

    return jsonResponse({
      reply,
      provider,
      suggestions,
      action,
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
