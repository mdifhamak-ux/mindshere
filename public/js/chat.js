/**
 * MindSphere AI — Realistic & Responsive AI Chatbot Module
 *
 * - Optimistic zero-lag user message rendering + natural word-by-word streaming
 * - Live status cadence ("Thinking..." -> "Typing..." -> "Online") + Stop button
 * - Interactive 4-4-4-4 Guided Breathing Widget directly inside the chat
 * - Multi-turn topic-aware Guest companion + Supabase Edge Function backend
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
  "Guide me through a 1-minute breathing exercise",
];

function formatTime(iso) {
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

function detectTopicCue(text) {
  const cues = [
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
      action: "",
    };
  }

  const prevAssistant =
    [...history].reverse().find((m) => m.role === "assistant")?.text || "";
  const seenBot = Boolean(prevAssistant);
  const low = userMessage.toLowerCase().trim();
  const cue = detectTopicCue(userMessage);

  const ctxBits = [];
  if (latestMood) ctxBits.push(`feeling ${latestMood.mood.toLowerCase()}`);
  if (latestStress) {
    ctxBits.push(`a ${latestStress.level.toLowerCase()} stress score (${latestStress.score}/40)`);
  }
  const pre =
    !seenBot && ctxBits.length
      ? `Keeping your recent check-in in mind (${ctxBits.join(" and ")}), `
      : "";

  // Natural multi-turn short follow-ups
  if (/^(yes|yeah|yep|sure|okay|ok|please|let's do it|i'd like that)\b/.test(low)) {
    if (/breathing|breath|4-7-8|box/i.test(prevAssistant)) {
      return {
        reply:
          "Let's take a slow minute together right here. Follow the calm breathing bubble below—inhale gently for 4 seconds, hold for 4, exhale for 4, and rest for 4. Tell me how your chest and shoulders feel afterward.",
        suggestions: ["That helped a little", "Still feeling tense", "Give me a journaling prompt"],
        action: "breathing",
      };
    }
    if (/talk|share|vent|heaviest|mind|happened/i.test(prevAssistant)) {
      return {
        reply:
          "I'm right here—no rush and no filter needed. Put down whatever is swirling in your head, even if it comes out messy. What happened first?",
        suggestions: ["My mind keeps overthinking", "College stress is piling up", "Help me calm down"],
        action: "",
      };
    }
  }

  if (/calmer|helped|better|worked|nice|relaxing/.test(low)) {
    return {
      reply:
        "I'm really glad that eased things even a little bit. Small pauses like that teach your nervous system that it's safe to slow down.\n\n" +
        "Would you like a gentle journaling prompt, or do you want to talk through what's next on your mind?",
      suggestions: ["Give me a journaling prompt", "I want to talk about something else"],
      action: "",
    };
  }

  if (/\b(hi|hello|hey|good morning|good evening)\b/.test(low)) {
    return {
      reply: `${pre}hey there! I'm really glad you checked in today. How is your mind and energy feeling right now—calm, stretched thin, or somewhere in between?`,
      suggestions: ["I feel anxious", "A bit overwhelmed lately", "I had a good day"],
      action: "",
    };
  }

  if (/breath|relax|calm|ground/.test(low)) {
    return {
      reply:
        `${pre}let's slow everything down for 60 seconds. Tap Start on the guided breathing bubble below and let your shoulders drop on every exhale.\n\n` +
        "Whenever you finish a few rounds, let me know what shifted for you.",
      suggestions: ["That helped a little", "Give me a journaling prompt"],
      action: "breathing",
    };
  }

  if (/anxious|anxiety|panic|nervous|worry|worried|scared|heart racing|overthink/.test(low)) {
    const aboutPart = cue ? `especially around ${cue}, ` : "";
    return {
      reply:
        `${pre}when anxious thoughts start looping—${aboutPart}your body reacts as if everything must be solved this second. You're safe to pause.\n\n` +
        "Try anchoring in the room with 5-4-3-2-1:\n" +
        "• 5 things your eyes can rest on\n• 4 textures you can feel right now\n• 3 quiet sounds around you\n• 2 slow breaths in\n• 1 kind sentence to yourself.\n\n" +
        "If you want, tell me the loudest thought in your head right now—we can untangle it together.",
      suggestions: ["Guide a 1-min breathing exercise", "My mind keeps overthinking"],
      action: "",
    };
  }

  if (/sleep|tired|exhaust|insomnia|fatigue|awake/.test(low)) {
    return {
      reply:
        `${pre}running on low rest makes every emotion feel sharper. If your mind is still buzzing, try 'brain parking': write down the 2 things you don't want to forget tomorrow so your brain knows it can stop guarding them tonight.\n\n` +
        "Would you like to try the guided breathing pace to help your body wind down?",
      suggestions: ["Yes, start breathing guide", "Give me a journaling prompt"],
      action: "",
    };
  }

  if (/sad|lonely|alone|cry|down|empty|hurt|miss/.test(low)) {
    const aboutPart = cue ? ` dealing with ${cue}` : "";
    return {
      reply:
        `${pre}I'm genuinely sorry things feel heavy${aboutPart}. You don't have to put on a brave face here—feeling sad or lonely often just means you've been carrying too much without enough support.\n\n` +
        "Do you want to share what's hurting, or would a gentle journaling prompt feel easier right now?",
      suggestions: ["I want to talk about it", "Give me a journaling prompt", "Help me breathe right now"],
      action: "",
    };
  }

  if (/angry|mad|frustrat|annoy|irritat/.test(low)) {
    return {
      reply:
        `${pre}frustration is often a sign that something important to you crossed a boundary or felt unfair. Before reacting, drop your shoulders and take two slow exhales.\n\n` +
        "Want to vent openly about what sparked it?",
      suggestions: ["Yes, let me vent", "Guide a 1-min breathing exercise"],
      action: "",
    };
  }

  if (/overwhelm|stud|exam|assignment|work|deadline|busy|pressure/.test(low) || cue) {
    const topicLabel = cue || "everything piling up";
    return {
      reply:
        `${pre}feeling squeezed by ${topicLabel} is exhausting because your brain tries to carry the whole week in one breath.\n\n` +
        "Let's shrink it down: ignore the entire list for a moment and pick just ONE 10-minute micro-step—like opening one file or jotting 3 bullet points.\n\n" +
        "What feels like the smallest doable step right now?",
      suggestions: ["Help me pick one small step", "Guide a 1-min breathing exercise", "I just need to vent"],
      action: "",
    };
  }

  if (/journal|prompt|write|reflect|reframe/.test(low)) {
    return {
      reply:
        "Here are 3 gentle prompts—answer whichever one speaks to you:\n\n" +
        "1. 'Right now, my mind feels heaviest about...'\n" +
        "2. 'If a close friend were in my shoes tonight, I would tell them...'\n" +
        "3. 'One small thing I can release control over today is...'\n\n" +
        "Write as little or as much as you want—I'm listening.",
      suggestions: ["Guide a 1-min breathing exercise", "I feel a bit calmer"],
      action: "",
    };
  }

  return {
    reply:
      `${pre}thank you for trusting me with how you're feeling—I'm listening closely without judgment.\n\n` +
      "Tell me a little more about what's happening right now, or let me know if you want to try a 1-minute guided breathing reset together.",
    suggestions: ["I want to tell you more", "Guide a 1-min breathing exercise", "Give me a journaling prompt"],
    action: "",
  };
}

export function initChat({ showToast }) {
  let messages = [];
  let latestMood = null;
  let latestStress = null;
  let isSending = false;
  let activeStreamCancel = null;
  let lastFailedText = "";

  // Breathing timer state
  let breathInterval = null;
  let breathRunning = false;

  const authGate = document.getElementById("chat-auth-gate");
  const workspace = document.getElementById("chat-workspace");
  const messagesEl = document.getElementById("chat-messages");
  const scrollBtn = document.getElementById("chat-scroll-btn");
  const typingEl = document.getElementById("chat-typing");
  const typingLabelEl = document.getElementById("chat-typing-label");
  const botStatusEl = document.getElementById("chat-bot-status");
  const contextPill = document.getElementById("chat-context-pill");
  const crisisBanner = document.getElementById("chat-crisis-banner");
  const quickRepliesEl = document.getElementById("quick-replies");
  const chatForm = document.getElementById("chat-form");
  const chatInput = document.getElementById("chat-input");
  const sendBtn = document.getElementById("chat-send-btn");
  const stopBtn = document.getElementById("chat-stop-btn");
  const chatError = document.getElementById("chat-error");
  const clearBtn = document.getElementById("clear-chat-btn");

  const breathWidget = document.getElementById("chat-breathing-widget");
  const miniBreathOrb = document.getElementById("mini-breath-orb");
  const breathPhaseLabel = document.getElementById("breath-phase-label");
  const breathPhaseSub = document.getElementById("breath-phase-sub");
  const breathToggleBtn = document.getElementById("breath-toggle-btn");
  const breathCloseBtn = document.getElementById("breath-close-btn");

  function setBotStatus(text, isBusy = false) {
    if (botStatusEl) {
      botStatusEl.textContent = text;
      botStatusEl.classList.toggle("busy", isBusy);
    }
  }

  function isNearBottom() {
    return (
      messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 95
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

  scrollBtn?.addEventListener("click", () => scrollToBottom(true));

  // Guided 4-4-4-4 Breathing Widget
  function stopBreathingGuide() {
    breathRunning = false;
    if (breathInterval) {
      clearInterval(breathInterval);
      breathInterval = null;
    }
    miniBreathOrb?.classList.remove("inhale", "hold", "exhale");
    if (breathToggleBtn) breathToggleBtn.textContent = "Start";
    if (breathPhaseLabel) breathPhaseLabel.textContent = "4-4-4-4 Box Breathing";
    if (breathPhaseSub) {
      breathPhaseSub.textContent = "Tap Start to breathe slowly with MindSphere";
    }
  }

  function startBreathingGuide() {
    stopBreathingGuide();
    breathRunning = true;
    if (breathToggleBtn) breathToggleBtn.textContent = "Pause";

    const phases = [
      { name: "Inhale slowly...", cls: "inhale", sec: 4 },
      { name: "Hold gently...", cls: "hold", sec: 4 },
      { name: "Exhale softly...", cls: "exhale", sec: 4 },
      { name: "Rest...", cls: "", sec: 4 },
    ];
    let pIdx = 0;
    let remaining = phases[0].sec;

    function updatePhaseUI() {
      const p = phases[pIdx];
      miniBreathOrb?.classList.remove("inhale", "hold", "exhale");
      if (p.cls) miniBreathOrb?.classList.add(p.cls);
      if (breathPhaseLabel) breathPhaseLabel.textContent = p.name;
      if (breathPhaseSub) breathPhaseSub.textContent = `${remaining}s remaining`;
    }

    updatePhaseUI();
    breathInterval = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        pIdx = (pIdx + 1) % phases.length;
        remaining = phases[pIdx].sec;
      }
      updatePhaseUI();
    }, 1000);
  }

  breathToggleBtn?.addEventListener("click", () => {
    if (breathRunning) {
      stopBreathingGuide();
    } else {
      startBreathingGuide();
    }
  });

  breathCloseBtn?.addEventListener("click", () => {
    stopBreathingGuide();
    breathWidget?.classList.add("hidden");
  });

  function showBreathingWidget() {
    breathWidget?.classList.remove("hidden");
  }

  function updateContextPill() {
    const parts = [];
    if (latestMood) parts.push(`Mood: ${latestMood.emoji} ${latestMood.mood}`);
    if (latestStress) parts.push(`Stress: ${latestStress.score}/40 (${latestStress.level})`);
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
    textNode.className = "chat-text";
    textNode.textContent = msg.text;
    bubble.appendChild(textNode);

    const timeEl = document.createElement("span");
    timeEl.className = "chat-time";
    const stamp = formatTime(msg.createdAt || new Date().toISOString());
    timeEl.textContent = msg.role === "user" ? `${stamp} ✓` : stamp;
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

  /**
   * Stream assistant reply chunk-by-chunk for natural, realistic pacing.
   */
  function streamAssistantReply(fullText, msgObj) {
    return new Promise((resolve) => {
      const tokens = fullText.match(/\S+\s*|\n+/g) || [fullText];
      const row = createMessageRow({ ...msgObj, text: "" });
      const textSpan = row.querySelector(".chat-text");
      const bubble = row.querySelector(".chat-bubble");
      bubble.classList.add("streaming");
      messagesEl.appendChild(row);
      scrollToBottom(true);

      let index = 0;
      let cancelled = false;

      const timer = setInterval(() => {
        if (cancelled) {
          clearInterval(timer);
          bubble.classList.remove("streaming");
          resolve(textSpan.textContent);
          return;
        }
        const chunkSize = tokens.length > 80 ? 2 : 1;
        for (let c = 0; c < chunkSize && index < tokens.length; c++) {
          textSpan.textContent += tokens[index++];
        }
        scrollToBottom(false);

        if (index >= tokens.length) {
          clearInterval(timer);
          bubble.classList.remove("streaming");
          activeStreamCancel = null;
          resolve(fullText);
        }
      }, 24);

      activeStreamCancel = () => {
        cancelled = true;
      };
    });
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
        if (lastFailedText) sendMessage(lastFailedText, { skipUserAppend: true });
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

  stopBtn?.addEventListener("click", () => {
    if (activeStreamCancel) {
      activeStreamCancel();
      activeStreamCancel = null;
    }
  });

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
    sendBtn.classList.add("hidden");
    stopBtn?.classList.remove("hidden");
    setBotStatus("Thinking...", true);

    if (!options.skipUserAppend) {
      chatInput.value = "";
      chatInput.style.height = "auto";

      if (CRISIS_REGEX.test(text)) {
        crisisBanner.classList.remove("hidden");
      }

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

    if (typingLabelEl) typingLabelEl.textContent = "MindSphere is thinking...";
    typingEl.classList.remove("hidden");
    scrollToBottom(true);

    const historySnapshot = messages
      .slice(-11, -1)
      .map((m) => ({ role: m.role, text: m.text }));

    try {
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
              550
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
      if (error) throw new Error(error.message || "Unable to reach MindSphere AI.");
      if (!data?.reply) {
        throw new Error(data?.error || "MindSphere returned an empty response.");
      }

      const replyText = data.reply;
      if (CRISIS_REGEX.test(replyText)) {
        crisisBanner.classList.remove("hidden");
      }

      typingEl.classList.add("hidden");
      setBotStatus("Typing...", true);

      const optimisticReply = {
        id: `temp_reply_${Date.now()}`,
        userId: user.uid,
        role: "assistant",
        text: replyText,
        createdAt: new Date().toISOString(),
      };

      const finalDisplayed = await streamAssistantReply(replyText, optimisticReply);
      optimisticReply.text = finalDisplayed || replyText;
      messages.push(optimisticReply);

      if (data.action === "breathing") {
        showBreathingWidget();
      }

      if (Array.isArray(data.suggestions) && data.suggestions.length > 0) {
        renderQuickReplies(data.suggestions);
      }

      saveChatMessage(user.uid, { role: "assistant", text: optimisticReply.text })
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
      activeStreamCancel = null;
      isSending = false;
      sendBtn.disabled = false;
      sendBtn.classList.remove("hidden");
      stopBtn?.classList.add("hidden");
      setBotStatus("Online", false);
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
      stopBreathingGuide();
      breathWidget?.classList.add("hidden");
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
      stopBreathingGuide();
      return;
    }

    authGate.classList.add("hidden");
    workspace.classList.remove("hidden");
    setBotStatus("Online", false);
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
