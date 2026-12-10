/**
 * MindSphere AI — Supabase Configuration & Client Initialization
 *
 * Connected to live Supabase project: mindsphere-ai (ap-south-1)
 * Uses the project's public URL and publishable key (protected by Row-Level Security).
 * LLM API keys (GEMINI_API_KEY / ANTHROPIC_API_KEY) live strictly in Supabase Edge Function Secrets.
 */

import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

export const SUPABASE_URL = "https://phogaxcdjzsmkjxbmohm.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY =
  "sb_publishable_qDy5vsfm63lY-A1oo7gQhA_L5fX5tp5";

export const EDGE_FUNCTION_CHAT = "chat-with-mindsphere";

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
