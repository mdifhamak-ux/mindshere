# MindSphere AI

> **Understand your mind. Manage your stress.**

MindSphere AI is a calm, responsive, single-page mental wellness web application designed to help users measure their stress level using the scientific PSS-10 questionnaire, track daily moods with visual trends, and talk anytime with a warm, empathetic AI companion.

Developed as an **IDT (Interdisciplinary Design Thinking)** project by first-semester students of **AGMR College of Engineering and Technology**:
**Mohammed Ifham**, **Nikita**, **Suma**, **Aditya Gouda**, **Anirudh**, and **Garikimukku Paul**.

---

## Live Supabase Backend

- **Supabase Project:** `mindsphere-ai` (`phogaxcdjzsmkjxbmohm`, region `ap-south-1`)
- **API URL:** `https://phogaxcdjzsmkjxbmohm.supabase.co`
- **Database Tables (Postgres + Row-Level Security):**
  - `public.profiles` — Private user profiles auto-synced via `on_auth_user_created` trigger
  - `public.stress_results` — PSS-10 scores (`0`–`40`), stress level (`Low`/`Moderate`/`High`), answers array, timestamp
  - `public.mood_entries` — Daily mood check-ins (`Happy`, `Calm`, `Neutral`, `Sad`, `Anxious`, `Angry`), score, optional note, timestamp
  - `public.chat_messages` — Per-user saved AI companion conversation history
- **Edge Function:** `chat-with-mindsphere` (JWT-verified, fetches latest `stress_results` & `mood_entries` via RLS, calls Gemini or Claude when `GEMINI_API_KEY` / `ANTHROPIC_API_KEY` secret is set, with compassionate fallback)

---

## Running Locally

```bash
cd "c:\Users\mdifh\Downloads\mind sphere\public"
python -m http.server 8080
```
Open http://localhost:8080 in your browser. All sign-ups, logins, stress checks, mood logs, and AI chat messages are saved directly to your live Supabase backend.

---

## Optional Next Steps in Supabase Dashboard

1. **Add your LLM API Key (for live Gemini / Claude AI replies):**
   - Open **Supabase Dashboard -> Project (`mindsphere-ai`) -> Edge Functions -> Secrets**
   - Add `GEMINI_API_KEY` (or `ANTHROPIC_API_KEY`).
   - Until a secret is added, `chat-with-mindsphere` responds using its built-in empathetic fallback.
2. **Optional Google Sign-In:**
   - Open **Authentication -> Providers -> Google** in Supabase Dashboard and add your Google OAuth Client ID & Secret, with `http://localhost:8080` (and your production URL) added to **Authentication -> URL Configuration -> Redirect URLs**.
3. **Email Confirmation Setting:**
   - Under **Authentication -> Providers -> Email**, you can toggle **Confirm email** on or off depending on whether you want instant sign-up without email verification during testing.

---

## Disclaimer

MindSphere AI is not a substitute for professional medical or mental health care. If you are experiencing a mental health crisis, please contact local emergency services or a free confidential helpline such as **Tele-MANAS (14416 / 1800-891-4416)** in India or **988** in the US/Canada.
