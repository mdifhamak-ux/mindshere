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
  /suicide|suicidal|kill myself|end my life|self-harm|hurt myself|want to die|don't want to live/i;

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function buildSmartFallback(
  userMessage: string,
  history: Array<{ role: string; text: string }>,
  latestMood: { mood: string; emoji: string; note?: string } | null,
  latestStress: { score: number; level: string } | null
): { reply: string; suggestions: string[] } {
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

  const contextBits: string[] = [];
  if (latestMood) contextBits.push(`feeling ${latestMood.mood.toLowerCase()}`);
  if (latestStress) {
    contextBits.push(
      `a ${latestStress.level.toLowerCase()} stress score (${latestStress.score}/40)`
    );
  }
  const hasPrevBot = history.some((m) => m.role === "assistant");
  const contextLine =
    !hasPrevBot && contextBits.length
      ? `Keeping your recent check-in in mind (${contextBits.join(" and ")}), `
      : "";

  const low = userMessage.toLowerCase();

  if (/\b(hi|hello|hey|good morning|good evening)\b/.test(low)) {
    return {
      reply:
        `${contextLine}hello! I am glad you checked in today. How is your energy feeling right now, and is anything weighing on your mind?`,
      suggestions: ["I feel anxious", "I had a good day", "Help me relax"],
    };
  }

  if (/anxious|anxiety|panic|nervous|worry|worried|scared/.test(low)) {
    return {
      reply:
        `${contextLine}it makes total sense that your body feels tense when anxious thoughts speed up. Let us slow things down for 30 seconds together.` +
        nl +
        nl +
        "Try the 5-4-3-2-1 grounding check:" +
        nl +
        "• 5 things you can see around you" +
        nl +
        "• 4 things you can physically touch" +
        nl +
        "• 3 sounds you can hear" +
        nl +
        "• 2 things you can smell" +
        nl +
        "• 1 slow, deep exhale." +
        nl +
        nl +
        "What thought or situation is triggering the most worry right now?",
      suggestions: ["Guide a 2-min breathing exercise", "Give me a journaling prompt", "I feel a bit calmer"],
    };
  }

  if (/sleep|insomnia|tired|exhaust|fatigue|cant sleep|can't sleep/.test(low)) {
    return {
      reply:
        `${contextLine}feeling drained makes everything feel twice as heavy. When your mind won't switch off at night, try a gentle wind-down:` +
        nl +
        nl +
        "1. Write tomorrow's top 2 worries or tasks on paper so your brain can let go." +
        nl +
        "2. Do 4 rounds of 4-7-8 breathing (inhale 4s, hold 7s, slow exhale 8s)." +
        nl +
        "3. Relax your shoulders and jaw intentionally." +
        nl +
        nl +
        "Has your mind been racing at night, or are you feeling physically worn out today?",
      suggestions: ["Guide 4-7-8 breathing", "Help me clear my mind"],
    };
  }

  if (/sad|down|cry|hopeless|empty|lonely|alone|hurt/.test(low)) {
    return {
      reply:
        `${contextLine}I am sorry things feel heavy right now. You do not have to force yourself to feel cheerful—it is okay to just be where you are.` +
        nl +
        nl +
        "Sometimes one tiny gentle action helps: drinking a warm glass of water, stepping near sunlight for 5 minutes, or texting someone you trust just to say hi." +
        nl +
        nl +
        "Do you want to share what happened, or would you prefer a quiet distraction or journaling prompt?",
      suggestions: ["Give me a journaling prompt", "Just listen for a minute", "Help me feel grounded"],
    };
  }

  if (/angry|mad|frustrat|annoy|irritat/.test(low)) {
    return {
      reply:
        `${contextLine}frustration carries a lot of physical heat and energy. Before responding to whatever triggered it, try letting a little steam out safely:` +
        nl +
        nl +
        "• Unclench your hands and drop your shoulders." +
        nl +
        "• Take 3 long physiological sighs (two quick inhales through your nose, one long exhale)." +
        nl +
        "• A brisk 5-minute walk can reset your nervous system fast." +
        nl +
        nl +
        "What sparked this frustration today?",
      suggestions: ["I need to vent", "Guide a quick breathing reset"],
    };
  }

  if (/overwhelm|stud|exam|assignment|work|deadline|busy|pressure/.test(low)) {
    return {
      reply:
        `${contextLine}when deadlines or studies pile up, your brain treats everything like an emergency at once.` +
        nl +
        nl +
        "Let us shrink the mountain into one small pebble:" +
        nl +
        "1. Pick ONE tiny 10-minute task—just opening the notes or writing an outline." +
        nl +
        "2. Set a timer for 10 minutes with zero pressure to finish everything." +
        nl +
        "3. Take a 3-minute stretch break afterward." +
        nl +
        nl +
        "What is the single most urgent thing on your plate right now?",
      suggestions: ["Help me pick one step", "Guide a 2-min breathing exercise"],
    };
  }

  if (/relax|breath|calm|ground|meditat/.test(low)) {
    return {
      reply:
        `${contextLine}let us do a 2-minute Box Breathing reset together:` +
        nl +
        nl +
        "1. Inhale softly through your nose for 4 seconds." +
        nl +
        "2. Hold gently for 4 seconds." +
        nl +
        "3. Exhale slowly through your mouth for 4 seconds." +
        nl +
        "4. Pause for 4 seconds, and repeat 4 times." +
        nl +
        nl +
        "Notice your shoulders dropping on each exhale. How are you feeling after a couple of breaths?",
      suggestions: ["I feel a bit calmer", "Give me a journaling prompt"],
    };
  }

  if (/journal|prompt|write|reflect/.test(low)) {
    return {
      reply:
        "Here are 3 gentle journaling prompts—pick whichever feels easiest:" +
        nl +
        nl +
        "• Right now, the emotion taking up the most space in me is..." +
        nl +
        "• One thing out of my control that I can set down for tonight is..." +
        nl +
        "• One small kindness I can offer myself today is..." +
        nl +
        nl +
        "Feel free to reply with your thoughts on any one of these if you want to talk it through.",
      suggestions: ["Help me relax", "I feel a bit calmer"],
    };
  }

  if (/good|great|happy|better|calmer|grateful|thank/.test(low)) {
    return {
      reply:
        "I am really glad to hear that! Taking a moment to notice calmer or brighter feelings helps your mind remember them on harder days too. What helped you feel a bit better today?",
      suggestions: ["Log this in Mood Tracker", "Give me a reflection prompt"],
    };
  }

  return {
    reply:
      `${contextLine}thank you for trusting me with how you are feeling. I am listening without any judgment.` +
      nl +
      nl +
      "Would it help most right now to talk through what is on your mind, try a 2-minute breathing exercise, or get a gentle journaling prompt?",
    suggestions: ["I want to vent", "Guide a 2-min breathing exercise", "Give me a journaling prompt"],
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
              temperature: 0.75,
              topP: 0.9,
              maxOutputTokens: 500,
            },
          }),
        }
      );

      if (!resp.ok) throw new Error(`Gemini error ${resp.status}`);
      const data = await resp.json();
      reply = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
      provider = "gemini";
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
          max_tokens: 500,
          system: systemInstruction,
          messages,
        }),
      });

      if (!resp.ok) throw new Error(`Claude error ${resp.status}`);
      const data = await resp.json();
      reply = data?.content?.[0]?.text?.trim() || "";
      provider = "claude";
    }

    if (!reply) {
      const fb = buildSmartFallback(cleanMessage, history, latestMood, latestStress);
      reply = fb.reply;
      suggestions = fb.suggestions;
    }

    return jsonResponse({
      reply,
      provider,
      suggestions,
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
