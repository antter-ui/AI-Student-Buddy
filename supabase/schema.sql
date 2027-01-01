-- StudyMate database, step 1: saved chats, quizzes and plans.
-- Paste all of this into Supabase > SQL Editor and click Run.
-- It is safe to run more than once, and it never deletes saved work.

-- ---------- Tables ----------

create table if not exists public.chats (
    id         uuid primary key default gen_random_uuid(),
    user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
    title      text not null default 'New chat' check (char_length(title) <= 200),
    created_at timestamptz not null default now(),
    unique (id, user_id)
);

-- (chat_id, user_id) points at the chat's owner, so nobody can add a message
-- to someone else's chat.
create table if not exists public.messages (
    id         bigint generated always as identity primary key,
    chat_id    uuid not null,
    user_id    uuid not null default auth.uid(),
    role       text not null check (role in ('user', 'assistant')),
    content    text not null check (char_length(content) <= 50000),
    pages      integer[] not null default '{}',
    created_at timestamptz not null default now(),
    foreign key (chat_id, user_id) references public.chats (id, user_id) on delete cascade
);

create table if not exists public.quizzes (
    id         uuid primary key default gen_random_uuid(),
    user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
    title      text not null default 'Quiz' check (char_length(title) <= 200),
    questions  jsonb not null,
    answers    jsonb not null default '[]',
    score      integer not null check (score >= 0),
    total      integer not null check (total > 0),
    created_at timestamptz not null default now(),
    check (score <= total)
);

create table if not exists public.plans (
    id            uuid primary key default gen_random_uuid(),
    user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
    course        text not null check (char_length(course) <= 200),
    exam_date     date not null,
    topics        text[] not null default '{}',
    hours_per_day numeric(3, 1) not null check (hours_per_day > 0 and hours_per_day <= 24),
    content       text not null,
    progress      jsonb not null default '{}',
    created_at    timestamptz not null default now()
);

create index if not exists chats_user_idx    on public.chats    (user_id, created_at desc);
create index if not exists messages_chat_idx on public.messages (chat_id, user_id, id);
create index if not exists quizzes_user_idx  on public.quizzes  (user_id, created_at desc);
create index if not exists plans_user_idx    on public.plans    (user_id, created_at desc);

-- ---------- Privacy ----------
-- Row Level Security: signed-in students can only reach their own rows, and
-- visitors who are not signed in can reach nothing.

do $$
declare
    t text;
begin
    foreach t in array array['chats', 'messages', 'quizzes', 'plans'] loop
        execute format('alter table public.%I enable row level security', t);
        execute format('revoke all on public.%I from anon, authenticated', t);
        execute format('grant select, insert, update, delete on public.%I to authenticated', t);
        execute format('drop policy if exists "Own rows only" on public.%I', t);
        execute format(
            'create policy "Own rows only" on public.%I for all to authenticated
             using ((select auth.uid()) = user_id)
             with check ((select auth.uid()) = user_id)', t);
    end loop;
end
$$;
