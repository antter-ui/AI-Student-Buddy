-- StudyMate database, step 3: saved PDFs.
-- Paste all of this into Supabase > SQL Editor and click Run.
-- It is safe to run more than once, and it never deletes saved work.

-- The text of each PDF page, plus the search index as compact text. The PDF
-- file itself is not stored.
create table if not exists public.notes (
    id         uuid primary key default gen_random_uuid(),
    user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
    name       text not null check (char_length(name) between 1 and 200),
    hash       text not null check (char_length(hash) = 64),
    pages      jsonb not null check (jsonb_typeof(pages) = 'array'),
    page_count integer not null check (page_count > 0),
    vectors    text,
    bytes      integer generated always as
                   (octet_length(pages::text) + coalesce(octet_length(vectors), 0)) stored,
    created_at timestamptz not null default now(),
    unique (id, user_id),
    unique (user_id, hash)
);

create index if not exists notes_user_idx on public.notes (user_id, created_at desc);

-- ---------- Privacy: the same rule as the other tables ----------

alter table public.notes enable row level security;
revoke all on public.notes from anon, authenticated;
grant select, insert, update, delete on public.notes to authenticated;
drop policy if exists "Own rows only" on public.notes;
create policy "Own rows only" on public.notes for all to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

-- ---------- Space: 30 PDFs and 40 MB for each student ----------

create or replace function public.check_notes_space()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
    how_many integer;
    how_big  bigint;
begin
    select count(*), coalesce(sum(bytes), 0) into how_many, how_big
    from public.notes where user_id = new.user_id;

    if how_many > 30 then
        raise exception 'You can keep 30 PDFs. Delete one to save another.';
    elsif how_big > 40000000 then
        raise exception 'Your saved PDFs are full. Delete one to save another.';
    end if;
    return null;
end
$$;

drop trigger if exists notes_space on public.notes;
create trigger notes_space after insert or update on public.notes
    for each row execute function public.check_notes_space();

-- ---------- Chats remember which PDF an answer came from ----------
-- (note_id, user_id) means a message can only point at its owner's PDF.
-- Deleting a PDF keeps the chat.

alter table public.messages add column if not exists note_id uuid;
alter table public.messages drop constraint if exists messages_note_fkey;
alter table public.messages add constraint messages_note_fkey
    foreign key (note_id, user_id) references public.notes (id, user_id)
    on delete set null (note_id);
create index if not exists messages_note_idx on public.messages (note_id, user_id);
