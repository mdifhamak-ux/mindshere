/**
 * MindSphere AI — Supportive AI Chatbot Module (Supabase Edge Function Backend)
 *
 * - Optimistic instant UI rendering for zero-lag user message feedback
 * - Invokes the `chat-with-mindsphere` Supabase Edge Function
 * - Updates quick-reply suggestion chips dynamically from replies
 * - Responsive scroll tracking + floating "Latest" button
 * - Persists chat history per user in Supabase Postgres (`chat_messages`)
 */

import { supabase, EDGE_FUNCTION_CHAT } from "./supabase-config.js";
import { getCurrentUser } from "./auth.js";
import {
  getChatMessages,
  saveChatMessage,
  clearChatMessages,
  getMoodEntries,
  getStressResults,
} from "./storage.js";

const CRISIS_REGEX =
  /\b(suicide|suicidal|kill myself|end my life|self[- ]?harm|hurt myself|want to die|don't want to live)\b/i;

const DEFAULT_SUGGESTIONS = [
  "I feel anxious",
  "Help me relax",
  "I'm feeling overwhelmed with studies",
  "Guide me through a 2-minute breathing exercise",
];

function buildLocalGuestReply(userMessage, history, latestMood, latestStress) {
  if (CRISIS_REGEX.test(userMessage)) {
    return {
      reply:
        "I am really glad you reached out, and I am so sorry you are carrying this much pain right now. You deserve care and support—you do not have to face this alone.\n\n" +
        "Please contact someone who can help right away:\n" +
        "• India Tele-MANAS: 14416 or 1800-891-4416 (24/7 free & confidential)\n" +
        "• Kiran Helpline: 1800-599-0019\n" +
        "• US & Canada: Call or text 988\n" +
        "• Or reach out to a trusted friend, family member, or local emergency services right now.",
      suggestions: ["I will reach out to someone", "Help me breathe right now"],
    };
  }

  const ctxBits = [];
  if (latestMood) ctxBits.push(`feeling ${latestMood.mood.toLowerCase()}`);
  if (latestStress) {
    ctxBits.push(`a ${latestStress.level.toLowerCase()} stress score (${latestStress.score}/40)`);
  }
  const seenBot = history.some((m) => m.role === "assistant");
  const pre = !seenBot && ctxBits.length
    ? `Keeping your recent check-in in mind (${ctxBits.join(" and ")}), `
    : "";

  const low = userMessage.toLowerCase();
  if (/\b(hi|hello|hey)\b/.test(low)) {
    return {
      reply: `${pre}hello! I am glad you checked in today. How is your energy feeling right now, and is anything weighing on your mind?`,
      suggestions: ["I feel anxious", "Help me relax", "I had a good day"],
    };
  }
  if (/anxious|anxiety|panic|nervous|worry|worried|scared/.test(low)) {
    return {
      reply:
        `${pre}it makes total sense that your body feels tense when anxious thoughts speed up. Let's slow things down for 30 seconds together.\n\n` +
        "Try the 5-4-3-2-1 grounding check:\n• 5 things you can see\n• 4 things you can touch\n• 3 sounds you can hear\n• 2 things you can smell\n• 1 slow breath out.\n\nWhat feels heaviest right now?",
      suggestions: ["Guide a 2-min breathing exercise", "Give me a journaling prompt", "I feel a bit calmer"],
    };
  }
  if (/sleep|tired|exhaust|insomnia/.test(low)) {
    return {
      reply:
        `${pre}feeling drained makes everything feel heavier. Tonight, try jotting down tomorrow's top 2 worries on paper and doing 4 rounds of 4-7-8 breathing (inhale 4s, hold 7s, slow exhale 8s). Has your mind been racing at night?`,
      suggestions: ["Guide 4-7-8 breathing", "Give me a journaling prompt"],
    };
  }
  if (/sad|lonely|alone|cry|down|empty/.test(low)) {
    return {
      reply:
        `${pre}I am sorry things feel heavy right now. You don't have to force positivity—it's okay to take things one quiet step at a time. Want to share what happened, or try a gentle journaling prompt?`,
      suggestions: ["Give me a journaling prompt", "I need to vent", "Help me feel grounded"],
    };
  }
  if (/angry|mad|frustrat|annoy/.test(low)) {
    return {
      reply:
        `${pre}frustration carries a lot of physical tension. Drop your shoulders, try 3 slow physiological sighs (two quick inhales, one long exhale), or step outside for a 5-minute walk. What sparked this today?`,
      suggestions: ["I need to vent", "Guide a quick breathing reset"],
    };
  }
  if (/overwhelm|stud|exam|work|deadline/.test(low)) {
    return {
      reply:
        `${pre}when tasks pile up, pick just ONE tiny 10-minute step and set a timer with zero pressure to finish everything. What is the single most urgent task right now?`,
      suggestions: ["Help me pick one step", "Guide a 2-min breathing exercise"],
    };
  }
  if (/relax|breath|calm|ground/.test(low)) {
    return {
      reply:
        `${pre}let's do a gentle 2-minute Box Breathing reset:\n1. Inhale softly for 4s\n2. Hold for 4s\n3. Exhale slowly for 4s\n4. Rest for 4s (repeat 4 rounds).\n\nHow does your body feel after a couple of slow breaths?`,
      suggestions: ["I feel a bit calmer", "Give me a journaling prompt"],
    };
  }
  if (/journal|prompt|write/.test(low)) {
    return {
      reply:
        "Try finishing one of these prompts:\n• Right now, the emotion taking up the most space in me is...\n• One thing out of my control that I can set down tonight is...\n• One small kindness I can offer myself today is...",
      suggestions: ["Help me relax", "I feel a bit calmer"],
    };
  }
  if (/good|great|happy|better|thank|grateful/.test(low)) {
    return {
      reply:
        "I am really glad to hear that! Noticing brighter moments helps build resilience for harder days. What helped you feel better today?",
      suggestions: ["Give me a reflection prompt", "Help me stay grounded"],
    };
  }
  return {
    reply:
      `${pre}thank you for sharing that with me. I am here to listen without judgment. Would you like to talk it through, try a breathing reset, or get a journaling prompt?`,
    suggestions: ["I want to vent", "Guide a 2-min breathing exercise", "Give me a journaling prompt"],
  };
}

function formatTime(iso) {
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function initChat({ showToast }) {
  let messages = [];
  let latestMood = null;
  let latestStress = null;
  let isSending = false;
  let lastFailedText = "";

  const authGate = document.getElementById("chat-auth-gate");
  const workspace = document.getElementById("chat-workspace");
  const messagesEl = document.getElementById("chat-messages");
  const scrollBtn = document.getElementById("chat-scroll-btn");
  const typingEl = document.getElementById("chat-typing");
  const contextPill = document.getElementById("chat-context-pill");
  const crisisBanner = document.getElementById("chat-crisis-banner");
  const quickRepliesEl = document.getElementById("quick-replies");
  const chatForm = document.getElementById("chat-form");
  const chatInput = document.getElementById("chat-input");
  const sendBtn = document.getElementById("chat-send-btn");
  const chatError = document.getElementById("chat-error");
  const clearBtn = document.getElementById("clear-chat-btn");

  function isNearBottom() {
    return (
      messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 90
    );
  }

  function scrollToBottom(force = true) {
    if (force || isNearBottom()) {
      requestAnimationFrame(() => {
        messagesEl.scrollTop = messagesEl.scrollHeight;
        scrollBtn?.classList.add("hidden");
      });
    }
  }

  messagesEl.addEventListener("scroll", () => {
    if (!scrollBtn) return;
    scrollBtn.classList.toggle("hidden", isNearBottom());
  });

  scrollBtn?.addEventListener("click", () => {
    scrollToBottom(true);
  });

  function updateContextPill() {
    const parts = [];
    if (latestMood) {
      parts.push(`Mood: ${latestMood.emoji} ${latestMood.mood}`);
    }
    if (latestStress) {
      parts.push(`Stress: ${latestStress.score}/40 (${latestStress.level})`);
    }
    if (parts.length > 0) {
      contextPill.textContent = `Personalised with • ${parts.join(" • ")}`;
    } else {
      contextPill.textContent =
        "Complete a Stress Check or Mood Check-in to personalise replies";
    }
  }

  function renderQuickReplies(items = DEFAULT_SUGGESTIONS) {
    if (!quickRepliesEl) return;
    const list = Array.isArray(items) && items.length > 0 ? items : DEFAULT_SUGGESTIONS;
    quickRepliesEl.innerHTML = "";
    list.forEach((label) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "chip-btn";
      btn.dataset.prompt = label;
      btn.textContent = label;
      btn.addEventListener("click", () => sendMessage(label));
      quickRepliesEl.appendChild(btn);
    });
  }

  function createMessageRow(msg) {
    const row = document.createElement("div");
    row.className = `chat-row ${msg.role}`;

    if (msg.role === "assistant") {
      const av = document.createElement("span");
      av.className = "chat-msg-avatar";
      av.setAttribute("aria-hidden", "true");
      av.textContent = "🌿";
      row.appendChild(av);
    }

    const bubble = document.createElement("div");
    bubble.className = "chat-bubble";

    const textNode = document.createElement("span");
    textNode.textContent = msg.text;
    bubble.appendChild(textNode);

    const timeEl = document.createElement("span");
    timeEl.className = "chat-time";
    timeEl.textContent = formatTime(msg.createdAt || new Date().toISOString());
    bubble.appendChild(timeEl);

    row.appendChild(bubble);
    return row;
  }

  function renderMessages() {
    messagesEl.innerHTML = "";

    if (messages.length === 0) {
      const welcome = {
        role: "assistant",
        text:
          "Hi, I'm MindSphere 🌿 I'm here to listen warmly and without judgment. " +
          "How has your day been feeling so far?",
        createdAt: new Date().toISOString(),
      };
      messagesEl.appendChild(createMessageRow(welcome));
      return;
    }

    messages.forEach((msg) => messagesEl.appendChild(createMessageRow(msg)));
    scrollToBottom(true);
  }

  function showChatError(message, retryText = "") {
    chatError.innerHTML = "";
    const msgSpan = document.createElement("span");
    msgSpan.textContent = message;
    chatError.appendChild(msgSpan);

    if (retryText) {
      lastFailedText = retryText;
      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "btn btn-soft btn-sm";
      retryBtn.textContent = "Retry";
      retryBtn.addEventListener("click", () => {
        if (lastFailedText) {
          sendMessage(lastFailedText, { skipUserAppend: true });
        }
      });
      chatError.appendChild(retryBtn);
    }

    chatError.classList.remove("hidden");
  }

  async function refreshUserContext(uid) {
    try {
      const [moods, stresses] = await Promise.all([
        getMoodEntries(uid, 1),
        getStressResults(uid, 1),
      ]);
      latestMood = moods[0] || null;
      latestStress = stresses[0] || null;
      updateContextPill();
    } catch {
      // Non-fatal
    }
  }

  async function sendMessage(rawText, options = {}) {
    const user = getCurrentUser();
    if (!user || isSending) return;

    const text = rawText.trim();
    if (!text) {
      showChatError("Please type a message before sending.");
      return;
    }

    chatError.classList.add("hidden");
    lastFailedText = "";
    isSending = true;
    sendBtn.disabled = true;
    sendBtn.textContent = "...";

    if (!options.skipUserAppend) {
      chatInput.value = "";
      chatInput.style.height = "auto";

      if (CRISIS_REGEX.test(text)) {
        crisisBanner.classList.remove("hidden");
      }

      // Optimistic instant render so the UI responds with zero delay
      const optimisticUserMsg = {
        id: `temp_${Date.now()}`,
        userId: user.uid,
        role: "user",
        text,
        createdAt: new Date().toISOString(),
      };
      messages.push(optimisticUserMsg);
      renderMessages();
    }

    // Show typing indicator immediately
    typingEl.classList.remove("hidden");
    scrollToBottom(true);

    const historySnapshot = messages
      .slice(-11, -1)
      .map((m) => ({ role: m.role, text: m.text }));

    try {
      // Persist user message if not already saved (handles retries cleanly) and invoke AI in parallel
      const lastMsg = messages[messages.length - 1];
      const needsUserSave = !options.skipUserAppend || lastMsg?.id?.startsWith("temp_");
      const saveUserPromise = needsUserSave
        ? saveChatMessage(user.uid, { role: "user", text })
        : Promise.resolve(null);

      const invokePromise = user.isLocalGuest
        ? new Promise((resolve) =>
            setTimeout(
              () =>
                resolve({
                  data: buildLocalGuestReply(
                    text,
                    historySnapshot,
                    latestMood,
                    latestStress
                  ),
                  error: null,
                }),
              450
            )
          )
        : supabase.functions.invoke(EDGE_FUNCTION_CHAT, {
            body: {
              message: text,
              history: historySnapshot,
            },
          });

      const [savedUserMsg, fnResult] = await Promise.all([
        saveUserPromise,
        invokePromise,
      ]);

      if (savedUserMsg) {
        const idx = messages.findIndex((m) => m.id?.startsWith("temp_"));
        if (idx !== -1) messages[idx] = savedUserMsg;
      }

      const { data, error } = fnResult;
      if (error) {
        throw new Error(error.message || "Unable to reach MindSphere AI.");
      }
      if (!data?.reply) {
        throw new Error(data?.error || "MindSphere returned an empty response.");
      }

      const replyText = data.reply;
      if (CRISIS_REGEX.test(replyText)) {
        crisisBanner.classList.remove("hidden");
      }

      // Render assistant reply immediately, then save in background
      const optimisticReply = {
        id: `temp_reply_${Date.now()}`,
        userId: user.uid,
        role: "assistant",
        text: replyText,
        createdAt: new Date().toISOString(),
      };
      messages.push(optimisticReply);
      renderMessages();

      if (Array.isArray(data.suggestions) && data.suggestions.length > 0) {
        renderQuickReplies(data.suggestions);
      }

      saveChatMessage(user.uid, { role: "assistant", text: replyText })
        .then((saved) => {
          const rIdx = messages.findIndex((m) => m.id === optimisticReply.id);
          if (rIdx !== -1) messages[rIdx] = saved;
        })
        .catch(() => {});
    } catch (err) {
      showChatError(
        err?.message ||
          "MindSphere couldn't respond right now. Please try again in a moment.",
        text
      );
    } finally {
      typingEl.classList.add("hidden");
      isSending = false;
      sendBtn.disabled = false;
      sendBtn.textContent = "Send";
      chatInput.focus();
    }
  }

  chatForm.addEventListener("submit", (e) => {
    e.preventDefault();
    sendMessage(chatInput.value);
  });

  chatInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage(chatInput.value);
    }
  });

  chatInput.addEventListener("input", () => {
    chatInput.style.height = "auto";
    chatInput.style.height = `${Math.min(chatInput.scrollHeight, 120)}px`;
  });

  clearBtn.addEventListener("click", async () => {
    const user = getCurrentUser();
    if (!user) return;
    if (!window.confirm("Clear your saved MindSphere chat history?")) return;

    try {
      await clearChatMessages(user.uid);
      messages = [];
      crisisBanner.classList.add("hidden");
      chatError.classList.add("hidden");
      renderQuickReplies(DEFAULT_SUGGESTIONS);
      renderMessages();
      showToast("Chat history cleared.");
    } catch {
      showToast("Could not clear chat history.", "error");
    }
  });

  async function loadChat(user) {
    if (!user) {
      authGate.classList.remove("hidden");
      workspace.classList.add("hidden");
      messages = [];
      return;
    }

    authGate.classList.add("hidden");
    workspace.classList.remove("hidden");
    renderQuickReplies(DEFAULT_SUGGESTIONS);

    await refreshUserContext(user.uid);

    try {
      messages = await getChatMessages(user.uid);
      renderMessages();
    } catch {
      showToast("Could not load previous chat messages.", "error");
      renderMessages();
    }
  }

  return {
    loadChat,
    refreshUserContext: () => {
      const u = getCurrentUser();
      if (u) refreshUserContext(u.uid);
    },
  };
}
