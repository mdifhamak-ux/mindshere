-- MindSphere AI — Initial Database Schema, Indexes, Triggers & RLS

-- 1. User Profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text not null default 'MindSphere User',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Users can view own profile"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "Users can insert own profile"
  on public.profiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

create policy "Users can update own profile"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create policy "Users can delete own profile"
  on public.profiles for delete
  to authenticated
  using ((select auth.uid()) = id);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    new.email,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
      split_part(coalesce(new.email, 'Friend'), '@', 1)
    )
  )
  on conflict (id) do update
  set email = excluded.email,
      updated_at = now();
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 2. PSS-10 Stress Results
create table if not exists public.stress_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  score smallint not null check (score >= 0 and score <= 40),
  level text not null check (level in ('Low', 'Moderate', 'High')),
  answers smallint[] not null check (array_length(answers, 1) = 10),
  created_at timestamptz not null default now()
);

create index if not exists stress_results_user_created_idx
  on public.stress_results (user_id, created_at desc);

alter table public.stress_results enable row level security;

create policy "Users can view own stress results"
  on public.stress_results for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert own stress results"
  on public.stress_results for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can delete own stress results"
  on public.stress_results for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 3. Daily Mood Entries
create table if not exists public.mood_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  mood text not null check (mood in ('Happy', 'Calm', 'Neutral', 'Sad', 'Anxious', 'Angry')),
  emoji text not null,
  mood_score numeric(3,1) not null check (mood_score >= 1 and mood_score <= 5),
  note text not null default '' check (char_length(note) <= 280),
  created_at timestamptz not null default now()
);

create index if not exists mood_entries_user_created_idx
  on public.mood_entries (user_id, created_at desc);

alter table public.mood_entries enable row level security;

create policy "Users can view own mood entries"
  on public.mood_entries for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert own mood entries"
  on public.mood_entries for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update own mood entries"
  on public.mood_entries for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete own mood entries"
  on public.mood_entries for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 4. AI Chat Messages
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  text text not null check (char_length(text) > 0 and char_length(text) <= 4000),
  created_at timestamptz not null default now()
);

create index if not exists chat_messages_user_created_idx
  on public.chat_messages (user_id, created_at asc);

alter table public.chat_messages enable row level security;

create policy "Users can view own chat messages"
  on public.chat_messages for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert own chat messages"
  on public.chat_messages for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can delete own chat messages"
  on public.chat_messages for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Explicit Data API privileges (authenticated only)
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, delete on public.stress_results to authenticated;
grant select, insert, update, delete on public.mood_entries to authenticated;
grant select, insert, delete on public.chat_messages to authenticated;
