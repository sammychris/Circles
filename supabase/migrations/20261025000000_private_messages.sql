-- Private messages between two people (docs/design/pages/private-messages.md).
-- Who can write to whom (Sammy, 2026-12-25):
--   * people who saved each other: any time (send_private_message, straight from the app);
--   * anyone else: only while both are in the same room (send_room_message, called by the room server,
--     which is the one that knows who is in a room right now).
-- Never when one has blocked the other. Every refusal of a person looks the same ('closed'), so a message
-- can't be used to find out who saved, blocked or left whom (CLAUDE.md, Never list).
-- Messages are deleted after 30 days. A reported one is copied to the report for the Circles team.
-- Safe to run more than once.

-- One row per pair of people, low id first. Where a chat began is never written down, so nothing here
-- says that somebody was in a support room.
create table if not exists public.private_chats (
  low_id uuid not null references auth.users (id) on delete cascade,
  high_id uuid not null references auth.users (id) on delete cascade,
  -- Goes up by one with every message and every take-back, so a phone only asks for what changed.
  rev bigint not null default 0,
  -- How far each has read. Never shown to the other: Circles has no "seen".
  low_read bigint not null default 0,
  high_read bigint not null default 0,
  -- When each last had this chat open, and was last alerted about it. Only to decide about alerts.
  low_here_at timestamptz,
  high_here_at timestamptz,
  low_alerted_at timestamptz,
  high_alerted_at timestamptz,
  -- What came before this is no longer shown to them: after they block the other, and when two people who
  -- aren't friends meet again half a day later.
  low_cleared bigint not null default 0,
  high_cleared bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (low_id, high_id),
  check (low_id < high_id)
);
create index if not exists private_chats_high on public.private_chats (high_id);
create index if not exists private_chats_old on public.private_chats (updated_at);

create table if not exists public.private_messages (
  id uuid primary key default gen_random_uuid(),
  low_id uuid not null,
  high_id uuid not null,
  from_id uuid not null references auth.users (id) on delete cascade,
  -- Its place in the chat, and the chat's rev when it last changed.
  no bigint not null,
  rev bigint not null,
  body text not null check (char_length(body) between 1 and 500),
  -- Made by the phone, so trying again after a lost connection never sends twice.
  key uuid not null,
  created_at timestamptz not null default now(),
  -- Taken back: gone from both phones. Kept with the rest until it's deleted, only so a report can show it.
  taken_back_at timestamptz,
  foreign key (low_id, high_id) references public.private_chats (low_id, high_id) on delete cascade,
  check (from_id in (low_id, high_id)),
  unique (from_id, key),
  unique (low_id, high_id, no)
);
create index if not exists private_messages_changed on public.private_messages (low_id, high_id, rev);
create index if not exists private_messages_from on public.private_messages (from_id, created_at desc);
create index if not exists private_messages_old on public.private_messages (created_at);

-- What a report shows the Circles team: copies, so they outlive the 30 days, a take-back or a deleted account.
create table if not exists public.report_messages (
  report_id bigint not null references public.reports (id) on delete cascade,
  message_id uuid not null,
  -- Whose it was: the person reported (with the nickname they had), or the one who sent the report. Both ids
  -- go when that account is deleted.
  by_reporter boolean not null,
  from_id uuid references auth.users (id) on delete set null,
  from_nickname text,
  body text not null,
  sent_at timestamptz not null,
  taken_back boolean not null default false,
  -- The one that was tapped, among the ones around it.
  reported boolean not null default false,
  primary key (report_id, message_id)
);

-- Nothing is read or written directly, not even your own: only through the functions below.
alter table public.private_chats enable row level security;
alter table public.private_messages enable row level security;
alter table public.report_messages enable row level security;
revoke all on public.private_chats, public.private_messages, public.report_messages from anon, authenticated;

-- Me › Notifications: alerts for messages, and whether people in the same room (not friends) may write.
alter table public.notification_prefs add column if not exists messages boolean not null default true;
alter table public.notification_prefs add column if not exists room_messages boolean not null default true;

create or replace function public.set_message_prefs(p_alerts boolean, p_room boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notification_prefs (user_id, messages, room_messages)
  select auth.uid(), coalesce(p_alerts, true), coalesce(p_room, true) where auth.uid() is not null
  on conflict (user_id) do update set messages = excluded.messages, room_messages = excluded.room_messages, updated_at = now();
$$;

-- The rules -----------------------------------------------------------------------------------------
create or replace function public.are_friends(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.saves s where s.saver_id = p_a and s.saved_id = p_b)
     and exists (select 1 from public.saves s where s.saver_id = p_b and s.saved_id = p_a);
$$;

create or replace function public.either_blocked(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.blocks b
    where (b.blocker_id = p_a and b.blocked_id = p_b) or (b.blocker_id = p_b and b.blocked_id = p_a)
  );
$$;

create or replace function public.i_blocked(p_me uuid, p_them uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from public.blocks b where b.blocker_id = p_me and b.blocked_id = p_them) $$;

create or replace function public.is_adult(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.birth_dates b
    where b.id = p_user and b.date_of_birth <= (current_date - interval '18 years')::date
  );
$$;

-- How long messages are kept, in one place.
create or replace function public.private_message_days()
returns interval
language sql
immutable
set search_path = ''
as $$ select interval '30 days' $$;

create or replace function public.sweep_private_messages()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.private_chats where updated_at < now() - public.private_message_days();
  delete from public.private_messages where created_at < now() - public.private_message_days();
$$;

-- Both ways of sending end here. p_same_room: the room server has just seen both in one room.
-- Errors: 'paused', 'adults_only' (you), 'closed' (them, whatever the reason), 'empty', 'too_fast',
-- 'too_many' (this hour), 'wait_for_answer'.
create or replace function public.put_private_message(p_from uuid, p_to uuid, p_text text, p_key uuid, p_same_room boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a uuid := least(p_from, p_to);
  b uuid := greatest(p_from, p_to);
  friends boolean;
  clean text;
  sent public.private_messages;
  r bigint;
  answered timestamptz;
begin
  if p_from is null then raise exception 'not_signed_in'; end if;
  if p_key is null then raise exception 'empty'; end if;
  if public.is_banned(p_from) then raise exception 'paused'; end if;
  if not public.is_adult(p_from) then raise exception 'adults_only'; end if;
  -- One at a time per sender, so many at once can't slip past the limits.
  perform pg_advisory_xact_lock(hashtextextended('private:' || p_from::text, 0));

  if p_to is null or p_to = p_from then raise exception 'closed'; end if;
  -- Sent already, and only the answer got lost: the same answer again, whatever has changed since.
  select * into sent from public.private_messages m where m.from_id = p_from and m.key = p_key and m.low_id = a and m.high_id = b;
  if sent.id is not null then return jsonb_build_object('id', sent.id, 'no', sent.no, 'at', sent.created_at); end if;
  friends := public.are_friends(p_from, p_to);
  if public.either_blocked(p_from, p_to) or not public.is_adult(p_to)
     or not (friends or (coalesce(p_same_room, false)
       and not exists (select 1 from public.notification_prefs n where n.user_id = p_to and not n.room_messages))) then
    raise exception 'closed';
  end if;

  -- The same clean-up as the app's (src/rooms/chat.ts): characters nobody can see, and long gaps.
  clean := regexp_replace(coalesce(p_text, ''), E'[\\u0001-\\u0009\\u000B-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2064\\u2066-\\u2069\\uFEFF]', '', 'g');
  clean := btrim(left(btrim(regexp_replace(clean, E'\\n{3,}', E'\n\n', 'g'), E' \n'), 500), E' \n');
  if clean = '' then raise exception 'empty'; end if;

  -- Limits. Five in ten seconds, a hundred an hour.
  if (select count(*) from public.private_messages m where m.from_id = p_from and m.created_at > now() - interval '10 seconds') >= 5 then
    raise exception 'too_fast';
  end if;
  if (select count(*) from public.private_messages m where m.from_id = p_from and m.created_at > now() - interval '1 hour') >= 100 then
    raise exception 'too_many';
  end if;
  -- Somebody who doesn't answer isn't written to for ever: 20 in a row to a friend, 5 to anyone else, in a day.
  select max(m.created_at) into answered from public.private_messages m where m.low_id = a and m.high_id = b and m.from_id = p_to;
  if (select count(*) from public.private_messages m
      where m.low_id = a and m.high_id = b and m.from_id = p_from
        and m.created_at > greatest(now() - interval '1 day', coalesce(answered, '-infinity'))) >= (case when friends then 20 else 5 end) then
    raise exception 'wait_for_answer';
  end if;
  -- And nobody goes from room to room writing to everyone: 10 people who aren't friends in an hour.
  if not friends and (
    select count(distinct case when m.low_id = p_from then m.high_id else m.low_id end) from public.private_messages m
    where m.from_id = p_from and m.created_at > now() - interval '1 hour'
      and (m.low_id, m.high_id) <> (a, b)
      and not public.are_friends(p_from, case when m.low_id = p_from then m.high_id else m.low_id end)
  ) >= 10 then
    raise exception 'too_many';
  end if;

  perform public.sweep_private_messages();
  insert into public.private_chats as c (low_id, high_id, rev) values (a, b, 1)
  on conflict (low_id, high_id) do update set rev = c.rev + 1, updated_at = now(),
    low_cleared = case when not friends and c.updated_at < now() - interval '12 hours' then c.rev else c.low_cleared end,
    high_cleared = case when not friends and c.updated_at < now() - interval '12 hours' then c.rev else c.high_cleared end
  returning rev into r;
  insert into public.private_messages (low_id, high_id, from_id, no, rev, body, key)
  values (a, b, p_from, r, r, clean, p_key) returning * into sent;
  return jsonb_build_object('id', sent.id, 'no', sent.no, 'at', sent.created_at);
end;
$$;

-- To a friend, straight from the app.
create or replace function public.send_private_message(p_to uuid, p_text text, p_key uuid)
returns jsonb
language sql
security definer
set search_path = ''
as $$ select public.put_private_message(auth.uid(), p_to, p_text, p_key, false) $$;

-- To someone in the same room: only the room server, which checks that first.
create or replace function public.send_room_message(p_from uuid, p_to uuid, p_text text, p_key uuid)
returns jsonb
language sql
security definer
set search_path = ''
as $$ select public.put_private_message(p_from, p_to, p_text, p_key, true) $$;

-- Reading ---------------------------------------------------------------------------------------------
-- Your chats that can be open: with friends, and with others from the last 12 hours (the app shows those
-- only while you're in a room together). Newest first.
create or replace function public.my_private_chats()
returns table (person_id uuid, nickname text, friend boolean, last_text text, last_mine boolean, last_at timestamptz, unread int)
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if public.is_banned(uid) then return; end if;
  perform public.sweep_private_messages();
  return query
  select x.other, p.nickname, x.friend,
         case when l.taken_back_at is null then l.body end, l.from_id = uid, l.created_at,
         (select count(*)::int from public.private_messages m
          where m.low_id = x.low_id and m.high_id = x.high_id and m.from_id = x.other
            and m.no > greatest(x.my_read, x.cleared) and m.taken_back_at is null)
  from (
    select c.low_id, c.high_id, o.other, case when c.low_id = uid then c.low_cleared else c.high_cleared end as cleared,
           case when c.low_id = uid then c.low_read else c.high_read end as my_read,
           public.are_friends(uid, o.other) as friend, c.updated_at
    from public.private_chats c
    cross join lateral (select case when c.low_id = uid then c.high_id else c.low_id end as other) o
    where uid in (c.low_id, c.high_id)
  ) x
  join public.profiles p on p.id = x.other
  cross join lateral (
    select m.* from public.private_messages m
    where m.low_id = x.low_id and m.high_id = x.high_id and m.no > x.cleared
    order by m.no desc limit 1
  ) l
  where not public.i_blocked(uid, x.other) and (x.friend or x.updated_at > now() - interval '12 hours')
  order by l.created_at desc
  limit 200;
end;
$$;

-- One chat. First time (p_after null): the latest 50. After that: only what changed since rev p_after.
-- p_before: 50 earlier ones. p_open: the chat is on the screen, so what's here counts as read.
-- friend: whether you two are friends now. To someone who has been blocked it looks exactly as it does after
-- an un-save, so they can't tell; for the one who blocked, it's gone.
create or replace function public.private_chat(p_person uuid, p_after bigint default null, p_before bigint default null, p_open boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  a uuid := least(auth.uid(), p_person);
  b uuid := greatest(auth.uid(), p_person);
  c public.private_chats;
  friend boolean;
  list jsonb;
  more boolean := false;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if public.is_banned(uid) then raise exception 'paused'; end if;
  friend := public.are_friends(uid, p_person);
  select * into c from public.private_chats x where x.low_id = a and x.high_id = b;
  if c.low_id is null or public.i_blocked(uid, p_person) or not (friend or c.updated_at > now() - interval '12 hours') then
    return jsonb_build_object('friend', friend, 'rev', 0, 'more', false, 'messages', '[]'::jsonb);
  end if;

  with page as (
    select m.* from public.private_messages m
    where m.low_id = a and m.high_id = b and m.no > case when a = uid then c.low_cleared else c.high_cleared end and m.rev <= c.rev
      and m.created_at > now() - public.private_message_days()
      and (p_after is null or m.rev > p_after) and (p_before is null or m.no < p_before)
    order by m.no desc limit case when p_after is null then 51 else 500 end
  ), counted as (select page.*, row_number() over (order by page.no desc) as n from page)
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'no', q.no, 'mine', q.from_id = uid, 'at', q.created_at, 'key', case when q.from_id = uid then q.key end,
           'text', case when q.taken_back_at is null then q.body end) order by q.no) filter (where p_after is not null or q.n <= 50), '[]'::jsonb),
         p_after is null and count(*) > 50
    into list, more from counted q;

  -- Written only when it changes something, not on every look.
  if p_open and p_before is null then
    update public.private_chats x
    set low_read = case when a = uid then c.rev else x.low_read end,
        high_read = case when b = uid then c.rev else x.high_read end,
        low_here_at = case when a = uid then now() else x.low_here_at end,
        high_here_at = case when b = uid then now() else x.high_here_at end
    where x.low_id = a and x.high_id = b
      and (case when a = uid then x.low_read else x.high_read end < c.rev
           or coalesce(case when a = uid then x.low_here_at else x.high_here_at end, '-infinity') < now() - interval '10 seconds');
  end if;
  return jsonb_build_object('friend', friend, 'rev', c.rev, 'more', more, 'messages', list);
end;
$$;

-- Your own message, gone from both phones.
create or replace function public.take_back_private_message(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.private_messages;
  r bigint;
begin
  select * into m from public.private_messages x where x.id = p_id and x.from_id = auth.uid() and x.taken_back_at is null;
  if m.id is null then return; end if;
  update public.private_chats x set rev = x.rev + 1 where x.low_id = m.low_id and x.high_id = m.high_id returning x.rev into r;
  update public.private_messages x set taken_back_at = now(), rev = r where x.id = m.id;
end;
$$;

-- A block closes the chat, and what was in it is gone for whoever blocked. The other is told nothing.
create or replace function public.clear_private_chat_on_block()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.private_chats c
  set low_cleared = case when c.low_id = new.blocker_id then c.rev else c.low_cleared end,
      high_cleared = case when c.high_id = new.blocker_id then c.rev else c.high_cleared end
  where c.low_id = least(new.blocker_id, new.blocked_id) and c.high_id = greatest(new.blocker_id, new.blocked_id);
  return new;
end;
$$;
drop trigger if exists blocks_clear_private_chat on public.blocks;
create trigger blocks_clear_private_chat after insert on public.blocks
  for each row execute function public.clear_private_chat_on_block();

-- Reporting ---------------------------------------------------------------------------------------------
-- Copies messages between you two into the report you just sent about them: the one you tapped with ten
-- before and five after, or the latest 20. The database's own copy, never something the phone typed. Works
-- after a block, an un-save or a take-back, for as long as the messages are kept.
create or replace function public.attach_private_messages(p_person uuid, p_message uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  a uuid := least(auth.uid(), p_person);
  b uuid := greatest(auth.uid(), p_person);
  report bigint;
  tapped public.private_messages;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select r.id into report from public.reports r
  where r.reporter_id = uid and r.reported_user_id = p_person and r.updated_at > now() - interval '10 minutes'
  order by r.updated_at desc limit 1;
  if report is null then return; end if;
  if p_message is not null then
    select * into tapped from public.private_messages m where m.id = p_message and m.low_id = a and m.high_id = b and m.from_id = p_person;
  end if;
  insert into public.report_messages (report_id, message_id, by_reporter, from_id, from_nickname, body, sent_at, taken_back, reported)
  select report, m.id, m.from_id = uid, m.from_id, case when m.from_id <> uid then p.nickname end, m.body, m.created_at, m.taken_back_at is not null, m.id is not distinct from tapped.id
  from (
    (select * from public.private_messages x where x.low_id = a and x.high_id = b
       and (tapped.id is null or x.no <= tapped.no) order by x.no desc limit case when tapped.id is null then 20 else 11 end)
    union all
    (select * from public.private_messages x where x.low_id = a and x.high_id = b
       and tapped.id is not null and x.no > tapped.no order by x.no limit 5)
  ) m left join public.profiles p on p.id = m.from_id
  on conflict (report_id, message_id) do update set reported = public.report_messages.reported or excluded.reported;
  -- And in plain sight on the report itself, for whoever reads it in the dashboard.
  if tapped.id is not null then
    update public.reports r
    set evidence = left(concat_ws(E'\n---\n', r.evidence, 'Private message: ' || tapped.body), 4000)
    where r.id = report and coalesce(position(tapped.body in r.evidence), 0) = 0;
  end if;
end;
$$;

create or replace function public.report_private_messages(p_person uuid, p_message uuid, p_reason text, p_details text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  result text;
begin
  if not exists (select 1 from public.private_messages m where m.low_id = least(auth.uid(), p_person) and m.high_id = greatest(auth.uid(), p_person)) then
    raise exception 'not_found';
  end if;
  result := public.submit_report(p_person, (select p.nickname from public.profiles p where p.id = p_person), null, p_reason, p_details);
  perform public.attach_private_messages(p_person, p_message);
  return result;
end;
$$;

-- People who wrote to you in the last 30 days and whose chat is closed now (left the room, un-saved,
-- blocked): so they can still be reported. Nothing you didn't know: they wrote to you.
create or replace function public.closed_private_chats()
returns table (person_id uuid, nickname text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.other, p.nickname
  from public.private_chats c
  cross join lateral (select case when c.low_id = auth.uid() then c.high_id else c.low_id end as other) o
  join public.profiles p on p.id = o.other
  where auth.uid() in (c.low_id, c.high_id)
    and exists (select 1 from public.private_messages m where m.low_id = c.low_id and m.high_id = c.high_id and m.from_id = o.other)
    and (public.either_blocked(auth.uid(), o.other) or not public.are_friends(auth.uid(), o.other))
  order by c.updated_at desc
  limit 30;
$$;

-- Alerts --------------------------------------------------------------------------------------------------
-- Should p_to's phone ring about p_from's message now? Only between friends, not while they have the chat
-- open, and once until they've read it or ten minutes have passed. The room server only.
create or replace function public.private_alert_due(p_from uuid, p_to uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  a uuid := least(p_from, p_to);
  b uuid := greatest(p_from, p_to);
  c public.private_chats;
  read_no bigint;
  here timestamptz;
  alerted timestamptz;
begin
  if not public.are_friends(p_from, p_to) or public.either_blocked(p_from, p_to) then return false; end if;
  select * into c from public.private_chats x where x.low_id = a and x.high_id = b for update;
  if c.low_id is null then return false; end if;
  read_no := case when p_to = a then c.low_read else c.high_read end;
  here := case when p_to = a then c.low_here_at else c.high_here_at end;
  alerted := case when p_to = a then c.low_alerted_at else c.high_alerted_at end;
  if here > now() - interval '15 seconds'
     or (alerted > now() - interval '10 minutes' and coalesce(here, '-infinity') < alerted)
     or not exists (select 1 from public.private_messages m where m.low_id = a and m.high_id = b and m.from_id = p_from
                    and m.no > read_no and m.taken_back_at is null and m.created_at > now() - interval '2 minutes') then
    return false;
  end if;
  update public.private_chats x
  set low_alerted_at = case when p_to = a then now() else x.low_alerted_at end,
      high_alerted_at = case when p_to = b then now() else x.high_alerted_at end
  where x.low_id = a and x.high_id = b;
  return true;
end;
$$;

do $$
declare f text;
begin
  -- For the app, signed in.
  foreach f in array array[
    'public.set_message_prefs(boolean, boolean)', 'public.send_private_message(uuid, text, uuid)', 'public.my_private_chats()',
    'public.private_chat(uuid, bigint, bigint, boolean)', 'public.take_back_private_message(uuid)', 'public.closed_private_chats()',
    'public.attach_private_messages(uuid, uuid)', 'public.report_private_messages(uuid, uuid, text, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  -- For the room server only.
  foreach f in array array['public.send_room_message(uuid, uuid, text, uuid)', 'public.private_alert_due(uuid, uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  -- For the functions above only: any of these would tell one person something about another.
  foreach f in array array[
    'public.are_friends(uuid, uuid)', 'public.either_blocked(uuid, uuid)', 'public.i_blocked(uuid, uuid)', 'public.is_adult(uuid)', 'public.sweep_private_messages()',
    'public.private_message_days()', 'public.clear_private_chat_on_block()', 'public.put_private_message(uuid, uuid, text, uuid, boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end;
$$;
