-- StudyMate database, step 2: daily limits on AI requests.
-- Paste all of this into Supabase > SQL Editor and click Run.
-- It is safe to run more than once, and it doesn't touch saved work.

-- One row per person, kind of request and day. Visitors who are not logged in
-- are stored as a scrambled code, never as their IP address.
create table if not exists public.ai_usage (
    day  date not null default (now() at time zone 'utc')::date,
    who  text not null,
    kind text not null,
    used integer not null check (used >= 0),
    primary key (day, who, kind)
);

-- Only the server can reach this table, through the two functions below
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;

-- Counts one request. Returns how many are left today, or -1 when the limit
-- was already reached. Counting and checking is one step, so sending many
-- requests at once can't get past the limit.
create or replace function public.count_ai_request(p_who text, p_kind text, p_limit integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    today date := (now() at time zone 'utc')::date;
    total integer;
begin
    insert into public.ai_usage as usage (day, who, kind, used)
    values (today, p_who, p_kind, 1)
    on conflict (day, who, kind) do update
        set used = usage.used + 1
        where usage.used < p_limit
    returning used into total;

    if total is null then
        return -1;
    end if;

    -- Old counts are no use to anyone
    if total = 1 then
        delete from public.ai_usage where day < today - 7;
    end if;

    return p_limit - total;
end
$$;

-- Gives a request back when the AI failed to answer it
create or replace function public.refund_ai_request(p_who text, p_kind text)
returns void
language sql
security definer
set search_path = ''
as $$
    update public.ai_usage
    set used = used - 1
    where day = (now() at time zone 'utc')::date
      and who = p_who and kind = p_kind and used > 0;
$$;

revoke all on function public.count_ai_request(text, text, integer) from public, anon, authenticated;
revoke all on function public.refund_ai_request(text, text) from public, anon, authenticated;
grant execute on function public.count_ai_request(text, text, integer) to service_role;
grant execute on function public.refund_ai_request(text, text) to service_role;
