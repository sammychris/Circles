-- What people ran into when they lived in the app for an evening (docs/BUILD_NOTES.md, part 24):
-- one-on-ones you can go back to, a clock that waits, room for the host to add time, fairer limits on
-- asking, set times with a host, a nudge when someone is around, and stricter names.
-- Only adds to what's there, so an older app keeps working. Safe to run more than once.

-- One-on-one: the clock stops while one of the two is missing ------------------------------------------
-- paused_at: since when someone has been missing. ended_at: one of them ended it, or it ran out.
alter table public.one_on_one_requests add column if not exists paused_at timestamptz;
alter table public.one_on_one_requests add column if not exists ended_at timestamptz;
alter table public.one_on_one_requests add column if not exists added_minutes int not null default 0;

-- A minute to say goodbye once the time is up; how long a session with someone missing is kept; how
-- long after its time one stays open when the host said the person may be in danger.
create or replace function public.one_on_one_rules()
returns table (goodbye interval, kept interval, danger interval)
language sql
immutable
set search_path = ''
as $$ select interval '1 minute', interval '30 minutes', interval '3 hours'; $$;

-- Someone in this one-on-one was marked as maybe in danger: it's never closed by the clock.
create or replace function public.one_on_one_in_danger(p_room text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- The danger button's own list first ("I pressed this by mistake" takes it back); a danger report sent
  -- another way counts too.
  select exists (select 1 from public.danger_alerts a where a.room_id = p_room and a.mistake_at is null)
    or (
      exists (select 1 from public.reports r where r.room_id = p_room and r.reason = 'danger')
      and not exists (select 1 from public.danger_alerts a where a.room_id = p_room)
    );
$$;

-- Can the two still go back in?
create or replace function public.one_on_one_open(q public.one_on_one_requests)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select q.status = 'accepted' and q.ended_at is null and q.ends_at is not null and (
    -- Someone is missing and there's time left: kept for them a while.
    (q.paused_at < q.ends_at and q.paused_at > now() - k.kept)
    -- The time itself, and a minute to say goodbye.
    or ((q.paused_at is null or q.paused_at >= q.ends_at) and q.ends_at > now() - k.goodbye)
    or (public.one_on_one_in_danger(q.room_id) and coalesce(q.paused_at, q.ends_at) > now() - k.danger)
  )
  from public.one_on_one_rules() k;
$$;

-- The room server says how many of the two are in the room; the clock stops or goes on, and an old one
-- is closed. seconds_left goes below zero during the goodbye minute.
create or replace function public.sync_one_on_one(p_room text, p_here int)
returns table (seconds_left int, paused boolean, danger boolean, open boolean, request_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.one_on_one_requests;
begin
  select * into q from public.one_on_one_requests o where o.room_id = p_room and o.status = 'accepted' for update;
  if q.id is null then return; end if;
  if public.one_on_one_open(q) then
    if p_here >= 2 and q.paused_at is not null then
      q.ends_at := q.ends_at + (now() - q.paused_at);
      q.paused_at := null;
    elsif p_here < 2 and q.paused_at is null then
      -- Never later than the end, so a pause can't bring back time that was already used.
      q.paused_at := least(now(), q.ends_at);
    end if;
  elsif q.ended_at is null then
    q.ended_at := now();
  end if;
  update public.one_on_one_requests o set ends_at = q.ends_at, paused_at = q.paused_at, ended_at = q.ended_at where o.id = q.id;
  return query select
    extract(epoch from q.ends_at - coalesce(q.paused_at, now()))::int,
    q.paused_at is not null,
    public.one_on_one_in_danger(p_room),
    public.one_on_one_open(q),
    q.id;
end;
$$;

-- The host gives more time: 10 minutes at a time, up to an hour more in all. Never more to pay.
create or replace function public.add_session_time(p_room text)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.one_on_one_requests;
begin
  select * into q from public.one_on_one_requests o
  where o.room_id = p_room and o.host_id = auth.uid() and o.status = 'accepted' for update;
  if q.id is null or not public.one_on_one_open(q) then raise exception 'ended'; end if;
  if q.added_minutes >= 60 then raise exception 'most_added'; end if;
  update public.one_on_one_requests o
  set ends_at = greatest(o.ends_at, coalesce(o.paused_at, now())) + interval '10 minutes', added_minutes = o.added_minutes + 10
  where o.id = q.id
  returning extract(epoch from o.ends_at - coalesce(o.paused_at, now()))::int into q.minutes;
  return q.minutes;
end;
$$;

-- The session either of the two can still go back to, so a dropped call or a dead phone is never the
-- end of it. Only ever shown to those two.
create or replace function public.my_open_session()
returns table (id uuid, room_id text, nickname text, i_host boolean, seconds_left int, paused boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select q.id, q.room_id, coalesce(p.nickname, 'Someone'), q.host_id = auth.uid(),
    extract(epoch from q.ends_at - coalesce(q.paused_at, now()))::int, q.paused_at is not null
  from public.one_on_one_requests q
  left join public.profiles p on p.id = case when q.host_id = auth.uid() then q.user_id else q.host_id end
  where auth.uid() in (q.user_id, q.host_id) and public.one_on_one_open(q)
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = q.user_id and b.blocked_id = q.host_id) or (b.blocker_id = q.host_id and b.blocked_id = q.user_id)
    )
  order by q.responded_at desc
  limit 1;
$$;

-- Support rooms ---------------------------------------------------------------------------------------
-- live_at: when a support room first had a trained host and three people. From then on it may finish
-- even when people go; a new room needs three again.
alter table public.rooms add column if not exists live_at timestamptz;

-- Asking for one-on-one: only sessions count ----------------------------------------------------------
-- Before, every try counted, so someone whose request was cancelled, declined or never answered was
-- locked out for an hour. Now 5 sessions an hour, or 20 tries of any kind (so nobody floods a host),
-- and the message carries how many seconds to wait ('too_many 240').
create or replace function public.one_on_one_price(p_user uuid, p_host uuid)
returns int
language sql
stable
security definer
set search_path = ''
as $$
  -- The first session with this professional is free when they offer that.
  select case
    when hp.free_first and not exists (
      select 1 from public.one_on_one_requests where user_id = p_user and host_id = p_host and status = 'accepted'
    ) then 0
    else hp.price_naira
  end
  from public.host_profiles hp where hp.user_id = p_host;
$$;

create or replace function public.may_ask_host(p_user uuid, p_host uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  dob date;
begin
  if p_user is null then raise exception 'not_signed_in'; end if;
  if p_user = p_host then raise exception 'not_yourself'; end if;
  if public.is_banned(p_user) then raise exception 'paused'; end if;
  select date_of_birth into dob from public.birth_dates where id = p_user;
  if dob is null or dob > (current_date - interval '18 years')::date then raise exception 'adults_only'; end if;
  if not exists (select 1 from public.host_profiles where user_id = p_host and offers_one_on_one) or not public.one_on_one_trusted(p_host) then
    raise exception 'not_available';
  end if;
  if exists (
    select 1 from public.blocks b
    where (b.blocker_id = p_user and b.blocked_id = p_host) or (b.blocker_id = p_host and b.blocked_id = p_user)
  ) then raise exception 'not_available'; end if;
  -- shortcut: no payment provider yet, so paid sessions can't be asked for; connect one (Paystack) to open them.
  if public.one_on_one_price(p_user, p_host) > 0 then raise exception 'payment_needed'; end if;
end;
$$;

create or replace function public.request_one_on_one(p_host uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  hp public.host_profiles;
  wait timestamptz;
  new_id uuid;
begin
  perform public.expire_one_on_one();
  select * into hp from public.host_profiles where user_id = p_host;
  if hp.user_id is not null and not coalesce(hp.online_until > now(), false) then raise exception 'not_available'; end if;
  perform public.may_ask_host(uid, p_host);
  if exists (select 1 from public.one_on_one_requests where user_id = uid and status = 'pending') then raise exception 'already_waiting'; end if;
  select max(t) into wait from (
    (select q.responded_at + interval '1 hour' as t from public.one_on_one_requests q
     where q.user_id = uid and q.status = 'accepted' and q.responded_at > now() - interval '1 hour' order by q.responded_at desc offset 4 limit 1)
    union all
    (select q.created_at + interval '1 hour' from public.one_on_one_requests q
     where q.user_id = uid and q.created_at > now() - interval '1 hour' order by q.created_at desc offset 19 limit 1)
  ) x;
  if wait > now() then raise exception 'too_many %', ceil(extract(epoch from wait - now()))::int; end if;
  insert into public.one_on_one_requests (user_id, host_id, minutes, price_naira)
  values (uid, p_host, hp.session_minutes, 0)
  returning id into new_id;
  return new_id;
end;
$$;

-- Set times with a host ---------------------------------------------------------------------------------
-- A host puts times on their calendar: a support room ('room'), shown on the support page so a quiet
-- night still has something to look forward to, or a one-on-one ('session') that one person can book.
-- Never shown outside the support page, and who booked is only ever shown to that host.
create table if not exists public.host_times (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('room', 'session')),
  starts_at timestamptz not null,
  minutes int not null default 60 check (minutes between 20 and 120),
  booked_by uuid references auth.users (id) on delete set null,
  booked_at timestamptz,
  -- The session it became, once one of the two went in.
  request_id uuid references public.one_on_one_requests (id) on delete set null,
  cancelled_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists host_times_once on public.host_times (host_id, starts_at) where cancelled_at is null;
create index if not exists host_times_next on public.host_times (starts_at) where cancelled_at is null;
create index if not exists host_times_booked on public.host_times (booked_by, starts_at) where cancelled_at is null;
alter table public.host_times enable row level security;
revoke all on public.host_times from anon, authenticated;

create or replace function public.add_host_time(p_kind text, p_starts_at timestamptz)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  hp public.host_profiles;
  new_id uuid;
begin
  if uid is null or not exists (select 1 from public.hosts where user_id = uid) or public.is_banned(uid) then raise exception 'not_host'; end if;
  if p_kind not in ('room', 'session') then raise exception 'bad_kind'; end if;
  if p_starts_at is null or p_starts_at < now() + interval '5 minutes' or p_starts_at > now() + interval '14 days' then raise exception 'bad_time'; end if;
  select * into hp from public.host_profiles where user_id = uid;
  if p_kind = 'session' and (hp.user_id is null or not hp.offers_one_on_one or not public.one_on_one_trusted(uid)) then raise exception 'not_offering'; end if;
  if (select count(*) from public.host_times where host_id = uid and cancelled_at is null and starts_at > now()) >= 30 then raise exception 'too_many'; end if;
  insert into public.host_times (host_id, kind, starts_at, minutes)
  values (uid, p_kind, p_starts_at, case when p_kind = 'session' then hp.session_minutes else 60 end)
  returning id into new_id;
  return new_id;
exception when unique_violation then
  raise exception 'already_set';
end;
$$;

-- A host's own times ahead, with who booked each.
create or replace function public.my_host_times()
returns table (id uuid, kind text, starts_at timestamptz, minutes int, nickname text)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.kind, t.starts_at, t.minutes, p.nickname
  from public.host_times t
  left join public.profiles p on p.id = t.booked_by
  where t.host_id = auth.uid() and t.cancelled_at is null and t.starts_at + make_interval(mins => t.minutes) > now()
  order by t.starts_at;
$$;

-- The next support rooms, for the support page.
create or replace function public.next_support_rooms()
returns table (starts_at timestamptz, nickname text, kind text)
language sql
stable
security definer
set search_path = ''
as $$
  select t.starts_at, p.nickname, coalesce(hp.kind, 'listener')
  from public.host_times t
  join public.hosts h on h.user_id = t.host_id
  join public.profiles p on p.id = t.host_id
  left join public.host_profiles hp on hp.user_id = t.host_id
  where auth.uid() is not null and t.kind = 'room' and t.cancelled_at is null
    and t.starts_at > now() - interval '15 minutes' and t.starts_at < now() + interval '7 days'
    and not public.is_banned(t.host_id)
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = t.host_id) or (b.blocker_id = t.host_id and b.blocked_id = auth.uid())
    )
  order by t.starts_at
  limit 5;
$$;

-- A host's free one-on-one times ("See Miriam again").
create or replace function public.host_free_times(p_host uuid)
returns table (id uuid, starts_at timestamptz, minutes int)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.starts_at, t.minutes
  from public.host_times t
  join public.host_profiles hp on hp.user_id = t.host_id
  where auth.uid() is not null and t.host_id = p_host and p_host <> auth.uid() and t.kind = 'session'
    and t.cancelled_at is null and t.booked_by is null and t.starts_at > now() + interval '5 minutes'
    and hp.offers_one_on_one and public.one_on_one_trusted(p_host)
    and not exists (
      select 1 from public.blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = p_host) or (b.blocker_id = p_host and b.blocked_id = auth.uid())
    )
  order by t.starts_at
  limit 12;
$$;

-- Booking one. At most 3 ahead, so times stay free for others. Returns the host, for their alert.
create or replace function public.book_host_time(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  t public.host_times;
begin
  select * into t from public.host_times where id = p_id and kind = 'session' and cancelled_at is null for update;
  if t.id is null or t.starts_at < now() then raise exception 'not_available'; end if;
  perform public.may_ask_host(uid, t.host_id);
  if t.booked_by = uid then return t.host_id; end if;
  if t.booked_by is not null then raise exception 'not_available'; end if;
  if (select count(*) from public.host_times where booked_by = uid and cancelled_at is null and starts_at > now()) >= 3 then
    raise exception 'too_many 0';
  end if;
  update public.host_times set booked_by = uid, booked_at = now() where id = p_id;
  return t.host_id;
end;
$$;

-- Cancelling: the person frees the time, the host takes it away. Returns who to tell, if anyone.
create or replace function public.cancel_host_time(p_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  t public.host_times;
begin
  select * into t from public.host_times where id = p_id and cancelled_at is null and uid in (host_id, booked_by) for update;
  if t.id is null then return null; end if;
  if t.host_id = uid then
    update public.host_times set cancelled_at = now() where id = p_id;
    return case when t.starts_at > now() then t.booked_by end;
  end if;
  update public.host_times set booked_by = null, booked_at = null where id = p_id;
  return t.host_id;
end;
$$;

-- Your booked times ahead, on either side.
create or replace function public.my_booked_times()
returns table (id uuid, nickname text, i_host boolean, starts_at timestamptz, minutes int)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id,
    case when t.host_id = auth.uid() then p.nickname when hp.kind = 'professional' then coalesce(hp.full_name, p.nickname) else p.nickname end,
    t.host_id = auth.uid(), t.starts_at, t.minutes
  from public.host_times t
  join public.profiles p on p.id = case when t.host_id = auth.uid() then t.booked_by else t.host_id end
  left join public.host_profiles hp on hp.user_id = t.host_id
  where t.kind = 'session' and t.cancelled_at is null and t.booked_by is not null
    and auth.uid() in (t.host_id, t.booked_by)
    and t.starts_at + make_interval(mins => t.minutes) > now()
    and not exists (select 1 from public.one_on_one_requests q where q.id = t.request_id and q.ended_at is not null)
  order by t.starts_at;
$$;

-- Going in, from 5 minutes before: the first of the two opens the private room, the other joins it.
create or replace function public.open_booked_time(p_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  t public.host_times;
  room text;
  rid uuid;
begin
  select * into t from public.host_times
  where id = p_id and kind = 'session' and cancelled_at is null and booked_by is not null and uid in (host_id, booked_by) for update;
  if t.id is null then raise exception 'not_available'; end if;
  if t.starts_at > now() + interval '5 minutes' then raise exception 'not_yet'; end if;
  if t.request_id is not null then
    select q.room_id into room from public.one_on_one_requests q where q.id = t.request_id and public.one_on_one_open(q);
    if room is null then raise exception 'ended'; end if;
    return room;
  end if;
  if t.starts_at + make_interval(mins => t.minutes) < now() then raise exception 'ended'; end if;
  if public.is_banned(uid) or not public.one_on_one_trusted(t.host_id) or exists (
    select 1 from public.blocks b
    where (b.blocker_id = t.host_id and b.blocked_id = t.booked_by) or (b.blocker_id = t.booked_by and b.blocked_id = t.host_id)
  ) then raise exception 'not_available'; end if;
  room := gen_random_uuid()::text;
  insert into public.rooms (id, door, kind, title, capacity, status, private, created_by, livekit_room_name)
  values (room, 'support', 'one_on_one', 'One-on-one', 2, 'open', true, t.host_id, 'circles-' || room);
  -- The clock starts when both are in (sync_one_on_one).
  insert into public.one_on_one_requests (user_id, host_id, minutes, price_naira, status, room_id, responded_at, ends_at)
  values (t.booked_by, t.host_id, t.minutes, 0, 'accepted', room, now(), now() + make_interval(mins => t.minutes))
  returning id into rid;
  update public.host_times set request_id = rid where id = p_id;
  return room;
end;
$$;

-- "Tell me when someone's here": one alert when someone goes into an open room behind that door, then
-- forgotten. Asked for a night, not for ever. -----------------------------------------------------------
create table if not exists public.people_notify (
  user_id uuid not null references auth.users (id) on delete cascade,
  door text not null check (door in ('talk', 'play', 'learn')),
  created_at timestamptz not null default now(),
  primary key (user_id, door)
);
alter table public.people_notify enable row level security;
revoke all on public.people_notify from anon, authenticated;

create or replace function public.tell_me_when_someone_is_here(p_door text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.people_notify (user_id, door) select auth.uid(), p_door where auth.uid() is not null
  on conflict (user_id, door) do update set created_at = now();
$$;

-- An empty room's invitations come down ------------------------------------------------------------------
-- emptied_at: since when nobody has been in the room (the room server keeps it).
alter table public.rooms add column if not exists emptied_at timestamptz;

create or replace function public.my_invitations()
returns table (
  id uuid,
  from_nickname text,
  kind text,
  title text,
  door text,
  room_id text,
  scheduled_id uuid,
  group_id uuid,
  starts_at timestamptz,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select i.id,
         p.nickname,
         case when i.room_id is not null then 'room' when i.scheduled_id is not null then 'scheduled' else 'group' end,
         coalesce(r.title, s.title, g.name),
         coalesce(r.door, s.door, g.door),
         i.room_id,
         i.scheduled_id,
         i.group_id,
         s.starts_at,
         i.created_at
  from public.invitations i
  join public.profiles p on p.id = i.from_user
  left join public.rooms r on r.id = i.room_id
  left join public.scheduled_rooms s on s.id = i.scheduled_id
  left join public.rooms sr on sr.id = s.room_id
  left join public.groups g on g.id = i.group_id
  left join public.groups sg on sg.id = s.group_id
  where i.to_user = auth.uid()
    and i.dismissed_at is null
    and not public.is_banned(i.from_user)
    and not exists (
      select 1 from public.blocks k
      where (k.blocker_id = auth.uid() and k.blocked_id = i.from_user) or (k.blocker_id = i.from_user and k.blocked_id = auth.uid())
    )
    and (
      -- A live room: while someone is in it, for up to 3 hours.
      (i.room_id is not null and r.status = 'open' and r.emptied_at is null and r.door <> 'support' and i.created_at > now() - interval '3 hours')
      -- A scheduled room: until 2 hours after it starts, or until everyone who came has gone.
      or (i.scheduled_id is not null and not s.cancelled and s.starts_at > now() - interval '2 hours'
          and (s.starts_at > now() - interval '10 minutes' or sr.id is null or (sr.status = 'open' and sr.emptied_at is null))
          and (sg.id is null or sg.ended_at is null) and not public.is_banned(s.created_by))
      -- A group: until it ends, or you join it.
      or (i.group_id is not null and g.ended_at is null and not public.is_banned(g.created_by)
          and not exists (select 1 from public.group_members m where m.group_id = g.id and m.user_id = auth.uid()))
    )
  order by i.created_at desc
  limit 20;
$$;
revoke all on function public.my_invitations() from public, anon;
grant execute on function public.my_invitations() to authenticated;

-- Names that pass for the Circles team, and insults --------------------------------------------------------
-- The same rules as src/lib/names.ts (scripts/name-cases.json is checked against both).
-- plain_name: 0 and o, 1, l and i, 3 and e and so on are the same letter, and _ is nothing.
create or replace function public.plain_name(p text)
returns text
language sql
immutable
set search_path = ''
as $$ select translate(lower(p), '0134578l_', 'oieastbi'); $$;

create or replace function public.refuse_reserved_nickname()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  whole text;
  part text;
begin
  if new.nickname is null or (tg_op = 'UPDATE' and new.nickname is not distinct from old.nickname) then return new; end if;
  -- "Badminton" has "admin" in it.
  whole := replace(public.plain_name(new.nickname), 'badminton', '');
  if whole ~ '(circies|admin|moderator|officiai|support|heipiine|heipdesk|therapist|counseiior|counseior|safetyteam)'
     -- "staff1" and "Staff_2" are still staff.
     or public.plain_name(regexp_replace(new.nickname, '[0-9_]+$', '')) in ('host', 'team', 'staff', 'mod', 'mods', 'heip', 'system')
     or whole ~ '(fuck|nigger|nigga|faggot|motherf)' then
    raise exception 'reserved_nickname';
  end if;
  foreach part in array string_to_array(lower(new.nickname), '_') loop
    if regexp_replace(part, '[0-9]+$', '') in ('staff', 'mod', 'mods', 'host') then
      raise exception 'reserved_nickname';
    end if;
    part := public.plain_name(part);
    if part ~ '(bitch|whore|siut|cunt|bastard|assho|dickhead|retard|stupid|idiot|pussy|paedophi|pedophi|ashawo|oiosho|anuofia)'
       or part in ('fooi', 'mumu', 'werey', 'rapist') then
      raise exception 'reserved_nickname';
    end if;
  end loop;
  return new;
end;
$$;

-- set_nickname is only for the first nickname: changing it goes by the once-a-week rule.
create or replace function public.set_nickname(new_nickname text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  clean text := trim(new_nickname);
  had text;
  changed_at timestamptz;
begin
  if uid is null then
    raise exception 'not_signed_in';
  end if;
  if clean is null or clean !~ '^[A-Za-z0-9_]{2,20}$' then
    raise exception 'invalid_nickname';
  end if;
  -- Long runs of digits could be a phone number. Never let one become a name.
  if clean ~ '[0-9]{7,}' then
    raise exception 'invalid_nickname';
  end if;
  insert into public.profiles (id) values (uid) on conflict (id) do nothing;
  select nickname, nickname_changed_at into had, changed_at from public.profiles where id = uid for update;
  if had is not distinct from clean then return; end if;
  if had is not null and changed_at is not null and changed_at > now() - interval '7 days' then raise exception 'too_soon'; end if;
  begin
    update public.profiles set nickname = clean, nickname_changed_at = case when had is null then nickname_changed_at else now() end where id = uid;
  exception when unique_violation then
    raise exception 'nickname_taken';
  end;
end;
$$;

-- Whether an account has a password, for "Your password now" when changing it. The room server only.
create or replace function public.has_password(p_user uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (select coalesce(u.encrypted_password, '') <> '' from auth.users u where u.id = p_user);
exception when undefined_column then
  return true;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.add_session_time(text)', 'public.my_open_session()', 'public.request_one_on_one(uuid)',
    'public.add_host_time(text, timestamptz)', 'public.my_host_times()', 'public.next_support_rooms()', 'public.host_free_times(uuid)',
    'public.book_host_time(uuid)', 'public.cancel_host_time(uuid)', 'public.my_booked_times()', 'public.open_booked_time(uuid)',
    'public.tell_me_when_someone_is_here(text)', 'public.set_nickname(text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array[
    'public.one_on_one_in_danger(text)', 'public.one_on_one_open(public.one_on_one_requests)', 'public.sync_one_on_one(text, int)',
    'public.one_on_one_rules()', 'public.one_on_one_price(uuid, uuid)', 'public.may_ask_host(uuid, uuid)', 'public.has_password(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  grant execute on function public.sync_one_on_one(text, int) to service_role;
  grant execute on function public.has_password(uuid) to service_role;
end;
$$;
