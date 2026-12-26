-- The admin area (admin/, docs/ADMIN.md): who may use it, the record of everything they do, and notes the
-- team sends people. Everything here is checked in the database, never only on the page.
-- Safe to run more than once.

-- Who is an admin -------------------------------------------------------------------------------------------
-- owner: everything, and the only one who adds people and chooses what they can do. admin: only what's in
-- `can`. An admin's account is an email account of its own; member_id is their own Circles account, if they
-- say which it is, so nobody ever handles a report about themselves.
create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  email text,
  role text not null default 'admin' check (role in ('owner', 'admin')),
  can text[] not null default '{}' check (can <@ array['safety', 'close', 'hosts', 'messages', 'rooms', 'settings']),
  member_id uuid references auth.users (id) on delete set null,
  added_by text,
  added_at timestamptz not null default now(),
  removed_at timestamptz
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;
grant select, insert, update, delete on public.admins to service_role;

-- Everything an admin does ------------------------------------------------------------------------------------
-- Names are written down as they were, so the record still reads right after someone leaves.
create table if not exists public.admin_actions (
  id bigint generated always as identity primary key,
  admin_id uuid references auth.users (id) on delete set null,
  admin_name text not null,
  kind text not null,
  member_id uuid references auth.users (id) on delete set null,
  member_nickname text,
  report_id bigint references public.reports (id) on delete set null,
  -- What it was about when it isn't a person or a report: a room, a group, an application, a setting.
  about text,
  rule text,
  note text check (note is null or char_length(note) <= 1000),
  -- What it was before, for Undo.
  before jsonb not null default '{}',
  at timestamptz not null default now(),
  undone_at timestamptz,
  undone_by text
);
create index if not exists admin_actions_member on public.admin_actions (member_id, id desc);
create index if not exists admin_actions_admin on public.admin_actions (admin_id, id desc);
create index if not exists admin_actions_report on public.admin_actions (report_id);
alter table public.admin_actions enable row level security;
revoke all on public.admin_actions from anon, authenticated;
grant select, insert, update, delete on public.admin_actions to service_role;

-- Which action a pause or ban came from, so Undo never lifts a different one.
alter table public.bans add column if not exists action_id bigint references public.admin_actions (id) on delete set null;

-- A note from the Circles team, shown once the next time someone opens the app: a warning, the answer to an
-- appeal, or a reply to Help & contact.
create table if not exists public.team_notes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('warning', 'appeal', 'reply')),
  rule text,
  body text not null check (char_length(body) between 1 and 1000),
  action_id bigint references public.admin_actions (id) on delete set null,
  created_at timestamptz not null default now(),
  seen_at timestamptz
);
create index if not exists team_notes_user on public.team_notes (user_id, id desc);
alter table public.team_notes enable row level security;
revoke all on public.team_notes from anon, authenticated;
grant select, insert, update, delete on public.team_notes to service_role;

-- Checks ----------------------------------------------------------------------------------------------------------
-- The signed-in admin, or an error the page understands. p_need: one of `can`, 'owner', or '' for any admin.
-- Needs the second step (the 6-digit code) every time.
create or replace function public.admin_must(p_need text)
returns public.admins
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.admins;
begin
  select * into a from public.admins x where x.user_id = auth.uid() and x.removed_at is null;
  if a.user_id is null then raise exception 'not_admin'; end if;
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then raise exception 'need_code'; end if;
  if a.role <> 'owner' and p_need <> '' and not (p_need = any (a.can)) then raise exception 'not_allowed'; end if;
  return a;
end;
$$;

create or replace function public.nick_of(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$ select p.nickname from public.profiles p where p.id = p_user $$;

-- The words for a rule, shown to the person: "because of: Hate or harassment".
create or replace function public.rule_words(p_rule text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_rule
    when 'sexual' then 'Sexual talk or requests'
    when 'hate' then 'Hate or harassment'
    when 'threats' then 'Threats or violence'
    when 'under18' then 'Being under 18'
    when 'scam' then 'Scams, spam or selling'
    when 'private_info' then 'Sharing private information'
    when 'danger' then 'Putting someone in danger'
    when 'unkind' then 'Being unkind'
    when 'host' then 'Breaking the host agreement'
    when 'other' then 'Breaking the Circles rules'
  end;
$$;

create or replace function public.admin_log(
  a public.admins, p_kind text, p_member uuid, p_report bigint, p_about text, p_rule text, p_note text, p_before jsonb default '{}'
)
returns bigint
language sql
security definer
set search_path = ''
as $$
  insert into public.admin_actions (admin_id, admin_name, kind, member_id, member_nickname, report_id, about, rule, note, before)
  values (a.user_id, a.name, p_kind, p_member, public.nick_of(p_member), p_report, p_about, p_rule, nullif(btrim(coalesce(p_note, '')), ''), coalesce(p_before, '{}'))
  returning id;
$$;

-- A page of a list: how many to give (the page asks for one more than it shows, to know if there are more).
create or replace function public.page_size(p_limit int)
returns int
language sql
immutable
set search_path = ''
as $$ select greatest(1, least(coalesce(p_limit, 30), 100)) $$;

-- Signing in ---------------------------------------------------------------------------------------------------------
-- Who you are here. Null for anyone who isn't an admin. `code` false: the second step is still to do.
create or replace function public.admin_me()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', a.user_id, 'name', a.name, 'role', a.role,
    'can', case when a.role = 'owner' then array['safety', 'close', 'hosts', 'messages', 'rooms', 'settings', 'owner'] else a.can end,
    'code', coalesce(auth.jwt() ->> 'aal', '') = 'aal2', 'member', public.nick_of(a.member_id))
  from public.admins a where a.user_id = auth.uid() and a.removed_at is null;
$$;

-- The team page -----------------------------------------------------------------------------------------------------------
create or replace function public.admin_team()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.admin_must('owner');
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.user_id, 'name', x.name, 'email', x.email, 'role', x.role, 'can', x.can,
      'member', public.nick_of(x.member_id), 'added_at', x.added_at, 'removed_at', x.removed_at,
      'last_at', (select max(l.at) from public.admin_actions l where l.admin_id = x.user_id))
      order by x.removed_at is not null, x.role = 'owner' desc, lower(x.name))
    from public.admins x
  ), '[]'::jsonb);
end;
$$;

-- Adds an admin, or changes one: their name, what they can do, their own Circles nickname, or takes them off
-- the team. Works at once, also for someone signed in right now. An owner can't be changed or removed here.
create or replace function public.admin_team_save(
  p_user uuid, p_name text, p_email text, p_can text[], p_member_nickname text, p_removed boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('owner');
  was public.admins;
  own uuid;
begin
  select * into was from public.admins x where x.user_id = p_user for update;
  if was.role = 'owner' then raise exception 'is_owner'; end if;
  -- An admin's account is only for the admin. The owner hands out its sign-in codes, so it can never be the
  -- account someone uses in Circles.
  if exists (select 1 from public.profiles p where p.id = p_user and p.nickname is not null) then raise exception 'is_member'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 40 then raise exception 'bad_name'; end if;
  if nullif(btrim(coalesce(p_member_nickname, '')), '') is not null then
    select p.id into own from public.profiles p where lower(p.nickname) = lower(btrim(p_member_nickname));
    if own is null then raise exception 'no_such_nickname'; end if;
  end if;
  insert into public.admins as x (user_id, name, email, can, member_id, added_by, removed_at)
  values (p_user, btrim(p_name), p_email, coalesce(p_can, '{}'), own, a.name, case when p_removed then now() end)
  on conflict (user_id) do update set name = excluded.name, email = coalesce(excluded.email, x.email), can = excluded.can,
    member_id = excluded.member_id, removed_at = case when p_removed then coalesce(x.removed_at, now()) end;
  perform public.admin_log(a, case when was.user_id is null then 'team_add' when p_removed and was.removed_at is null then 'team_remove' else 'team_change' end,
    null, null, btrim(p_name), null, null,
    jsonb_build_object('can', was.can, 'now', coalesce(p_can, '{}')));
end;
$$;

-- The record ------------------------------------------------------------------------------------------------------------------
-- The owner sees everything; anyone else sees what they did themselves. Newest first, a page at a time.
create or replace function public.admin_history(p_admin uuid default null, p_before bigint default null, p_limit int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('');
begin
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.id desc) from (
      select l.id, l.admin_name as admin, l.kind, coalesce(public.nick_of(l.member_id), l.member_nickname) as member, l.member_id, l.report_id, l.about, l.rule,
        l.note, l.at, l.undone_at, l.undone_by
      from public.admin_actions l
      where (a.role = 'owner' or l.admin_id = a.user_id) and (p_admin is null or l.admin_id = p_admin) and (p_before is null or l.id < p_before)
      order by l.id desc limit public.page_size(p_limit)
    ) x
  ), '[]'::jsonb);
end;
$$;

-- In the app: notes from the team ------------------------------------------------------------------------------------------------
create or replace function public.my_team_notes()
returns table (id bigint, kind text, rule text, body text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select n.id, n.kind, public.rule_words(n.rule), n.body, n.created_at
  from public.team_notes n where n.user_id = auth.uid() and n.seen_at is null
  order by n.id limit 10;
$$;

create or replace function public.see_team_note(p_id bigint)
returns void
language sql
security definer
set search_path = ''
as $$ update public.team_notes set seen_at = now() where id = p_id and user_id = auth.uid() and seen_at is null $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.admin_me()', 'public.admin_team()', 'public.admin_team_save(uuid, text, text, text[], text, boolean)',
    'public.admin_history(uuid, bigint, int)', 'public.my_team_notes()', 'public.see_team_note(bigint)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array[
    'public.admin_must(text)', 'public.nick_of(uuid)', 'public.rule_words(text)', 'public.page_size(int)',
    'public.admin_log(public.admins, text, uuid, bigint, text, text, text, jsonb)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end;
$$;
