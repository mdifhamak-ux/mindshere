/**
 * MindSphere AI — Data Access Layer (Supabase Postgres + Guest Browser Fallback)
 *
 * Tables in public schema (all protected by strict per-user RLS):
 *  - profiles       (id = auth.uid())
 *  - stress_results (user_id = auth.uid())
 *  - mood_entries   (user_id = auth.uid())
 *  - chat_messages  (user_id = auth.uid())
 *
 * When a user is in local Guest Mode (`guest_*`), records stay privately
 * in their browser's localStorage under their guest ID.
 */

import { supabase } from "./supabase-config.js";

const LOCAL_PREFIX = "mindsphere_guest_data_v1";

function isLocalGuestUid(uid) {
  return typeof uid === "string" && uid.startsWith("guest_");
}

function getLocalKey(uid, table) {
  return `${LOCAL_PREFIX}_${uid}_${table}`;
}

function readLocalList(uid, table) {
  try {
    const raw = localStorage.getItem(getLocalKey(uid, table));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function writeLocalList(uid, table, items) {
  localStorage.setItem(getLocalKey(uid, table), JSON.stringify(items));
}

function mapStressRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    score: row.score,
    level: row.level,
    answers: row.answers,
    createdAt: row.created_at,
  };
}

function mapMoodRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    mood: row.mood,
    emoji: row.emoji,
    moodScore: Number(row.mood_score),
    note: row.note || "",
    createdAt: row.created_at,
  };
}

function mapChatRow(row) {
  return {
    id: row.id,
    userId: row.user_id,
    role: row.role,
    text: row.text,
    createdAt: row.created_at,
  };
}

/**
 * Create or update the user's private profile in `public.profiles`.
 */
export async function upsertUserProfile(user) {
  if (!user?.uid) return;

  const displayName =
    user.displayName || user.email?.split("@")[0] || "MindSphere User";

  if (isLocalGuestUid(user.uid)) {
    localStorage.setItem(
      getLocalKey(user.uid, "profiles"),
      JSON.stringify({
        id: user.uid,
        display_name: displayName,
        updated_at: new Date().toISOString(),
      })
    );
    return;
  }

  const { error } = await supabase.from("profiles").upsert(
    {
      id: user.uid,
      email: user.email || "",
      display_name: displayName,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "id" }
  );

  if (error) {
    console.warn("Profile upsert warning:", error.message);
  }
}

/**
 * Save a completed PSS-10 stress check result to `public.stress_results`.
 */
export async function saveStressResult(uid, { score, level, answers }) {
  if (!uid) throw new Error("User ID is required to save stress result.");

  if (isLocalGuestUid(uid)) {
    const list = readLocalList(uid, "stress_results");
    const entry = {
      id: `guest_stress_${Date.now()}`,
      userId: uid,
      score,
      level,
      answers,
      createdAt: new Date().toISOString(),
    };
    list.unshift(entry);
    writeLocalList(uid, "stress_results", list);
    return entry;
  }

  const { data, error } = await supabase
    .from("stress_results")
    .insert({
      user_id: uid,
      score,
      level,
      answers,
    })
    .select()
    .single();

  if (error) throw error;
  return mapStressRow(data);
}

/**
 * Fetch the signed-in user's stress results (newest first).
 */
export async function getStressResults(uid, maxItems = 50) {
  if (!uid) return [];

  if (isLocalGuestUid(uid)) {
    return readLocalList(uid, "stress_results").slice(0, maxItems);
  }

  const { data, error } = await supabase
    .from("stress_results")
    .select("id, user_id, score, level, answers, created_at")
    .eq("user_id", uid)
    .order("created_at", { ascending: false })
    .limit(maxItems);

  if (error) throw error;
  return (data || []).map(mapStressRow);
}

/**
 * Save a daily mood check-in to `public.mood_entries`.
 */
export async function saveMoodEntry(uid, { mood, emoji, moodScore, note }) {
  if (!uid) throw new Error("User ID is required to save mood entry.");

  const cleanNote = (note || "").trim().slice(0, 280);

  if (isLocalGuestUid(uid)) {
    const list = readLocalList(uid, "mood_entries");
    const entry = {
      id: `guest_mood_${Date.now()}`,
      userId: uid,
      mood,
      emoji,
      moodScore: Number(moodScore),
      note: cleanNote,
      createdAt: new Date().toISOString(),
    };
    list.unshift(entry);
    writeLocalList(uid, "mood_entries", list);
    return entry;
  }

  const { data, error } = await supabase
    .from("mood_entries")
    .insert({
      user_id: uid,
      mood,
      emoji,
      mood_score: moodScore,
      note: cleanNote,
    })
    .select()
    .single();

  if (error) throw error;
  return mapMoodRow(data);
}

/**
 * Fetch the signed-in user's mood entries (newest first).
 */
export async function getMoodEntries(uid, maxItems = 120) {
  if (!uid) return [];

  if (isLocalGuestUid(uid)) {
    return readLocalList(uid, "mood_entries").slice(0, maxItems);
  }

  const { data, error } = await supabase
    .from("mood_entries")
    .select("id, user_id, mood, emoji, mood_score, note, created_at")
    .eq("user_id", uid)
    .order("created_at", { ascending: false })
    .limit(maxItems);

  if (error) throw error;
  return (data || []).map(mapMoodRow);
}

/**
 * Delete a mood entry owned by the user.
 */
export async function deleteMoodEntry(uid, entryId) {
  if (!uid || !entryId) return;

  if (isLocalGuestUid(uid)) {
    const list = readLocalList(uid, "mood_entries").filter((e) => e.id !== entryId);
    writeLocalList(uid, "mood_entries", list);
    return;
  }

  const { error } = await supabase
    .from("mood_entries")
    .delete()
    .eq("id", entryId)
    .eq("user_id", uid);

  if (error) throw error;
}

/**
 * Save a single chat message to `public.chat_messages`.
 */
export async function saveChatMessage(uid, { role, text }) {
  if (!uid) throw new Error("User ID is required to save chat messages.");

  if (isLocalGuestUid(uid)) {
    const list = readLocalList(uid, "chat_messages");
    const entry = {
      id: `guest_chat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      userId: uid,
      role,
      text: String(text || "").slice(0, 4000),
      createdAt: new Date().toISOString(),
    };
    list.push(entry);
    writeLocalList(uid, "chat_messages", list);
    return entry;
  }

  const { data, error } = await supabase
    .from("chat_messages")
    .insert({
      user_id: uid,
      role,
      text: String(text || "").slice(0, 4000),
    })
    .select()
    .single();

  if (error) throw error;
  return mapChatRow(data);
}

/**
 * Fetch a user's saved chat messages (oldest first for chat feed).
 */
export async function getChatMessages(uid, maxItems = 60) {
  if (!uid) return [];

  if (isLocalGuestUid(uid)) {
    return readLocalList(uid, "chat_messages").slice(-maxItems);
  }

  const { data, error } = await supabase
    .from("chat_messages")
    .select("id, user_id, role, text, created_at")
    .eq("user_id", uid)
    .order("created_at", { ascending: true })
    .limit(maxItems);

  if (error) throw error;
  return (data || []).map(mapChatRow);
}

/**
 * Clear all saved chat messages for the current user.
 */
export async function clearChatMessages(uid) {
  if (!uid) return;

  if (isLocalGuestUid(uid)) {
    writeLocalList(uid, "chat_messages", []);
    return;
  }

  const { error } = await supabase
    .from("chat_messages")
    .delete()
    .eq("user_id", uid);

  if (error) throw error;
}
