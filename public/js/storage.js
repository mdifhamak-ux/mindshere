/**
 * MindSphere AI — Supabase Postgres Data Access Layer
 *
 * Tables in public schema (all protected by strict per-user RLS):
 *  - profiles       (id = auth.uid())
 *  - stress_results (user_id = auth.uid())
 *  - mood_entries   (user_id = auth.uid())
 *  - chat_messages  (user_id = auth.uid())
 */

import { supabase } from "./supabase-config.js";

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

  const { error } = await supabase
    .from("chat_messages")
    .delete()
    .eq("user_id", uid);

  if (error) throw error;
}
