-- Students' own questions: typed in or made with AI, private unless offered to the public library and approved.
-- Run once in the Supabase SQL Editor (safe to re-run).

create table if not exists public.exampal_own_questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  exam text not null check (char_length(exam) between 2 and 60),
  topic text not null check (char_length(topic) between 2 and 64),
  stem text not null check (char_length(stem) between 5 and 1500),
  options text[] not null check (cardinality(options) = 4 and char_length(array_to_string(options, '')) between 4 and 1200),
  answer smallint not null check (answer between 0 and 3),
  explanation text not null check (char_length(explanation) between 10 and 1000),
  source text not null check (source in ('authored', 'generated')),
  status text not null default 'private' check (status in ('private', 'offered', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);
create index if not exists exampal_own_questions_user_idx on public.exampal_own_questions (user_id, created_at desc);
create index if not exists exampal_own_questions_status_idx on public.exampal_own_questions (status) where status <> 'private';

-- People who approve offered questions. Add yourself in the SQL Editor; nobody can add themselves through the app.
create table if not exists public.exampal_reviewers (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.exampal_reviewers enable row level security;
revoke all on public.exampal_reviewers from anon, authenticated;
grant select on public.exampal_reviewers to authenticated;
drop policy if exists "See whether you are a reviewer" on public.exampal_reviewers;
create policy "See whether you are a reviewer"
  on public.exampal_reviewers for select to authenticated using ((select auth.uid()) = user_id);

-- Only the status can ever be changed, so a question can't be edited after it was approved.
alter table public.exampal_own_questions enable row level security;
revoke all on public.exampal_own_questions from anon, authenticated;
grant select, delete on public.exampal_own_questions to authenticated;
grant insert (exam, topic, stem, options, answer, explanation, source, status) on public.exampal_own_questions to authenticated;
grant update (status) on public.exampal_own_questions to authenticated;

drop policy if exists "Students read their own questions" on public.exampal_own_questions;
create policy "Students read their own questions"
  on public.exampal_own_questions for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Students add their own questions" on public.exampal_own_questions;
create policy "Students add their own questions"
  on public.exampal_own_questions for insert to authenticated
  with check ((select auth.uid()) = user_id and status in ('private', 'offered'));

drop policy if exists "Students delete their own questions" on public.exampal_own_questions;
create policy "Students delete their own questions"
  on public.exampal_own_questions for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Students offer or withdraw their own questions" on public.exampal_own_questions;
create policy "Students offer or withdraw their own questions"
  on public.exampal_own_questions for update to authenticated
  using ((select auth.uid()) = user_id and status in ('private', 'offered'))
  with check ((select auth.uid()) = user_id and status in ('private', 'offered'));

drop policy if exists "Reviewers read offered questions" on public.exampal_own_questions;
create policy "Reviewers read offered questions"
  on public.exampal_own_questions for select to authenticated
  using (status <> 'private' and exists (select 1 from public.exampal_reviewers r where r.user_id = (select auth.uid())));

drop policy if exists "Reviewers decide on offered questions" on public.exampal_own_questions;
create policy "Reviewers decide on offered questions"
  on public.exampal_own_questions for update to authenticated
  using (status <> 'private' and exists (select 1 from public.exampal_reviewers r where r.user_id = (select auth.uid())))
  with check (status in ('approved', 'rejected') and exists (select 1 from public.exampal_reviewers r where r.user_id = (select auth.uid())));

-- Keeps one account from filling the free database.
create or replace function public.exampal_own_questions_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.exampal_own_questions where user_id = new.user_id) >= 500 then
    raise exception 'question limit reached';
  end if;
  return new;
end $$;
drop trigger if exists exampal_own_questions_limit on public.exampal_own_questions;
create trigger exampal_own_questions_limit before insert on public.exampal_own_questions
  for each row execute function public.exampal_own_questions_limit();

-- What everyone can see: approved questions, without who wrote them. The view runs as its owner on purpose,
-- so visitors never need access to the table itself.
create or replace view public.exampal_library as
  select id, exam, topic, stem, options, answer, explanation, source
  from public.exampal_own_questions where status = 'approved';
revoke all on public.exampal_library from anon, authenticated;
grant select on public.exampal_library to anon, authenticated;

-- One row per AI question set, to enforce the daily limits. Nobody can read or change it through the app.
create table if not exists public.exampal_ai_uses (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  used_at timestamptz not null default now()
);
create index if not exists exampal_ai_uses_used_at_idx on public.exampal_ai_uses (used_at);
alter table public.exampal_ai_uses enable row level security;
revoke all on public.exampal_ai_uses from anon, authenticated;

-- Counts one use if the student (3) and the whole site (100) are under their limits for the last 24 hours.
create or replace function public.exampal_use_ai() returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then return 'signed_out'; end if;
  perform pg_advisory_xact_lock(hashtext('exampal_use_ai'));
  if (select count(*) from public.exampal_ai_uses where user_id = me and used_at > now() - interval '1 day') >= 3 then
    return 'user_limit';
  end if;
  if (select count(*) from public.exampal_ai_uses where used_at > now() - interval '1 day') >= 100 then
    return 'site_limit';
  end if;
  insert into public.exampal_ai_uses (user_id) values (me);
  return 'ok';
end $$;
revoke all on function public.exampal_use_ai() from public, anon;
grant execute on function public.exampal_use_ai() to authenticated;
