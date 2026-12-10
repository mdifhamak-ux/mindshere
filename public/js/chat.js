/**
 * MindSphere AI — Supportive AI Chatbot Module (Supabase Edge Function Backend)
 *
 * - Invokes the `chat-with-mindsphere` Supabase Edge Function
 * - Sends user JWT automatically via `supabase.functions.invoke`
 * - Never stores any LLM API key in front-end code
 * - Displays latest stress & mood context pill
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

  const authGate = document.getElementById("chat-auth-gate");
  const workspace = document.getElementById("chat-workspace");
  const messagesEl = document.getElementById("chat-messages");
  const typingEl = document.getElementById("chat-typing");
  const contextPill = document.getElementById("chat-context-pill");
  const crisisBanner = document.getElementById("chat-crisis-banner");
  const chatForm = document.getElementById("chat-form");
  const chatInput = document.getElementById("chat-input");
  const sendBtn = document.getElementById("chat-send-btn");
  const chatError = document.getElementById("chat-error");
  const clearBtn = document.getElementById("clear-chat-btn");
  const quickChips = document.querySelectorAll(".chip-btn");

  function scrollToBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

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

  function appendMessageBubble(msg) {
    const row = document.createElement("div");
    row.className = `chat-row ${msg.role}`;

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
    messagesEl.appendChild(row);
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
      appendMessageBubble(welcome);
      return;
    }

    messages.forEach((msg) => appendMessageBubble(msg));
    scrollToBottom();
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

  async function sendMessage(rawText) {
    const user = getCurrentUser();
    if (!user || isSending) return;

    const text = rawText.trim();
    if (!text) {
      chatError.textContent = "Please type a message before sending.";
      chatError.classList.remove("hidden");
      return;
    }

    chatError.classList.add("hidden");
    isSending = true;
    sendBtn.disabled = true;
    chatInput.value = "";
    chatInput.style.height = "auto";

    if (CRISIS_REGEX.test(text)) {
      crisisBanner.classList.remove("hidden");
    }

    // 1. Save & render user message immediately in Supabase Postgres
    try {
      const savedUserMsg = await saveChatMessage(user.uid, {
        role: "user",
        text,
      });
      messages.push(savedUserMsg);
      renderMessages();
    } catch {
      chatError.textContent = "Could not save your message. Please try again.";
      chatError.classList.remove("hidden");
      isSending = false;
      sendBtn.disabled = false;
      return;
    }

    // 2. Show typing indicator while calling Supabase Edge Function
    typingEl.classList.remove("hidden");
    scrollToBottom();

    try {
      const { data, error } = await supabase.functions.invoke(EDGE_FUNCTION_CHAT, {
        body: {
          message: text,
          history: messages.slice(-10).map((m) => ({
            role: m.role,
            text: m.text,
          })),
        },
      });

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

      const savedAssistantMsg = await saveChatMessage(user.uid, {
        role: "assistant",
        text: replyText,
      });
      messages.push(savedAssistantMsg);
      renderMessages();
    } catch (err) {
      chatError.textContent =
        err?.message ||
        "MindSphere couldn't respond right now. Please try again in a moment.";
      chatError.classList.remove("hidden");
    } finally {
      typingEl.classList.add("hidden");
      isSending = false;
      sendBtn.disabled = false;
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
    chatInput.style.height = `${Math.min(chatInput.scrollHeight, 110)}px`;
  });

  quickChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      const prompt = chip.dataset.prompt || chip.textContent;
      sendMessage(prompt);
    });
  });

  clearBtn.addEventListener("click", async () => {
    const user = getCurrentUser();
    if (!user) return;
    if (!window.confirm("Clear your saved MindSphere chat history?")) return;

    try {
      await clearChatMessages(user.uid);
      messages = [];
      crisisBanner.classList.add("hidden");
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
