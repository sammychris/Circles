-- Put right before the new version goes live (docs/ADMIN.md › What was fixed first).
-- Safe to run more than once.

-- 1. The server may use every table -------------------------------------------------------------------
-- Since 30 October 2026 Supabase no longer gives the server (service_role) access to new tables by
-- itself. Every table made from 20261020000000_login_tries.sql onwards needs it: without it nobody can
-- log in and danger alerts are never saved. Row Level Security and the app's own access don't change.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
-- And tables made later.
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;

-- 2. A new report never disappears into a closed one ---------------------------------------------------
-- Before, a second report about the same person within 24 hours was added to the first even when the team
-- had closed it, so nobody saw it. Now only a report still open is added to. The other reasons given and
-- all the words are kept too (it kept the first reason, and only the last 500 characters).
alter table public.reports add column if not exists also_reasons text[] not null default '{}';
alter table public.reports drop constraint if exists reports_details_check;
alter table public.reports add constraint reports_details_check check (details is null or char_length(details) <= 4000);

create or replace function public.submit_report(
  p_reported uuid,
  p_reported_name text,
  p_room text,
  p_reason text,
  p_details text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  earlier bigint;
  clean_details text := nullif(left(trim(coalesce(p_details, '')), 500), '');
begin
  if uid is null then
    raise exception 'not_signed_in';
  end if;
  if p_reported = uid then
    raise exception 'cannot_report_self';
  end if;
  if p_reason is null or p_reason not in
    ('danger', 'sexual', 'hate', 'threats', 'under18', 'scam', 'private_info', 'other', 'room') then
    raise exception 'invalid_reason';
  end if;

  select id into earlier from public.reports
  where reporter_id = uid
    and reported_user_id is not distinct from p_reported
    and coalesce(room_id, '') = coalesce(p_room, '')
    and created_at > now() - interval '24 hours'
    and status in ('open', 'reviewing')
  order by created_at desc
  limit 1
  for update;

  if earlier is not null then
    update public.reports r
    set details = right(concat_ws(E'\n---\n', r.details, clean_details), 4000),
        also_reasons = case when p_reason = r.reason or p_reason = any (r.also_reasons) then r.also_reasons else r.also_reasons || p_reason end,
        urgent = r.urgent or p_reason = 'danger',
        updated_at = now()
    where id = earlier;
    return 'merged';
  end if;

  insert into public.reports (reporter_id, reported_user_id, reported_nickname, room_id, reason, details, urgent)
  values (uid, p_reported, left(p_reported_name, 20), p_room, p_reason, clean_details, p_reason = 'danger');
  return 'sent';
end;
$$;
revoke all on function public.submit_report(uuid, text, text, text, text) from public, anon;
grant execute on function public.submit_report(uuid, text, text, text, text) to authenticated;

-- 3. A ban outlives the account ---------------------------------------------------------------------------
-- Before, a banned person could delete the account and sign up again at once, with the same nickname. Now
-- the nickname and the phones used stay noted for as long as the ban lasts. A phone is only the random code
-- the app keeps on it, stored as a hash. It slows people down; it can't stop someone with another phone.
create table if not exists public.ban_marks (
  id bigint generated always as identity primary key,
  -- The account that was banned. Not linked on purpose: it may be gone.
  user_id uuid not null,
  kind text not null check (kind in ('nickname', 'device')),
  value text not null check (char_length(value) <= 80),
  reason text not null,
  until timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, kind, value)
);
create index if not exists ban_marks_value on public.ban_marks (kind, value);
alter table public.ban_marks enable row level security;
revoke all on public.ban_marks from anon, authenticated;
-- An account paused by itself because its phone is marked: which mark.
alter table public.bans add column if not exists from_mark bigint;

create or replace function public.mark_ban()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    -- Taken back by the team: the marks go. When the account itself was deleted, they stay.
    if exists (select 1 from auth.users u where u.id = old.user_id) then
      delete from public.ban_marks where user_id = old.user_id;
    end if;
    return old;
  end if;
  delete from public.ban_marks m where m.user_id = new.user_id or m.until < now();
  insert into public.ban_marks (user_id, kind, value, reason, until)
  select new.user_id, 'nickname', lower(p.nickname), new.reason, new.until
  from public.profiles p where p.id = new.user_id and p.nickname is not null
  union all
  select new.user_id, 'device', d.device, new.reason, new.until
  from public.login_devices d where d.user_id = new.user_id
  on conflict (user_id, kind, value) do nothing;
  return new;
end;
$$;
drop trigger if exists bans_mark on public.bans;
create trigger bans_mark after insert or update or delete on public.bans
  for each row execute function public.mark_ban();
-- Bans from before this.
insert into public.ban_marks (user_id, kind, value, reason, until)
select b.user_id, 'nickname', lower(p.nickname), b.reason, b.until
from public.bans b join public.profiles p on p.id = b.user_id
where p.nickname is not null and (b.until is null or b.until > now())
union all
select b.user_id, 'device', d.device, b.reason, b.until
from public.bans b join public.login_devices d on d.user_id = b.user_id
where b.until is null or b.until > now()
on conflict (user_id, kind, value) do nothing;

-- A new account made on a marked phone gets the same ban. Only in the account's first hour: a friend who
-- already has an account and logs in on that phone is left alone.
create or replace function public.ban_from_marked_phone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.ban_marks;
begin
  -- A banned person logging in on another phone: that phone is noted too.
  insert into public.ban_marks (user_id, kind, value, reason, until)
  select b.user_id, 'device', new.device, b.reason, b.until from public.bans b
  where b.user_id = new.user_id and (b.until is null or b.until > now())
  on conflict (user_id, kind, value) do nothing;
  if found then return new; end if;
  select * into m from public.ban_marks x
  where x.kind = 'device' and x.value = new.device and x.user_id <> new.user_id and (x.until is null or x.until > now())
  order by x.until desc nulls first limit 1;
  if m.id is not null and exists (
    select 1 from public.profiles p where p.id = new.user_id and p.created_at > now() - interval '1 hour'
  ) then
    insert into public.bans (user_id, reason, until, from_mark) values (new.user_id, m.reason, m.until, m.id)
    on conflict (user_id) do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists login_devices_marked on public.login_devices;
create trigger login_devices_marked after insert on public.login_devices
  for each row execute function public.ban_from_marked_phone();

-- A banned person's nickname can't be taken again while the ban lasts. The rest is as before (20261016).
create or replace function public.guard_nickname_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.nickname is null or (tg_op = 'UPDATE' and new.nickname is not distinct from old.nickname) then
    return new;
  end if;
  if exists (
    select 1 from public.nickname_history h
    where lower(h.nickname) = lower(new.nickname) and h.user_id is distinct from new.id and h.released_at > now() - interval '90 days'
  ) or exists (
    select 1 from public.ban_marks m
    where m.kind = 'nickname' and m.value = lower(new.nickname) and m.user_id <> new.id and (m.until is null or m.until > now())
  ) then
    raise exception 'nickname_taken';
  end if;
  if tg_op = 'UPDATE' and old.nickname is not null then
    insert into public.nickname_history (user_id, nickname) values (old.id, old.nickname);
  end if;
  return new;
end;
$$;

revoke all on function public.mark_ban() from public, anon, authenticated;
revoke all on function public.ban_from_marked_phone() from public, anon, authenticated;
revoke all on function public.guard_nickname_change() from public, anon, authenticated;
