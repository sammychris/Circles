-- The nightly hour (docs/design/pages/nightly-hour.md): one set time every night when everyone comes in,
-- so someone on their own always knows when to find company. It's a weekly group that meets every day and
-- belongs to Circles, not to a person: the same meetings, reminders and Go in as every other group. Two
-- things differ: any number of people can have the reminder, and when its room is full the next one opens
-- by itself. Only adds to what's there, so an older app keeps working. Safe to run more than once.

alter table public.groups add column if not exists nightly boolean not null default false;
create unique index if not exists groups_one_nightly on public.groups (nightly) where nightly;
-- Nobody owns it, so nobody's blocks, ban or deleted account can take it away.
alter table public.groups alter column created_by drop not null;
alter table public.scheduled_rooms alter column created_by drop not null;
alter table public.groups drop constraint if exists groups_have_a_starter;
alter table public.groups add constraint groups_have_a_starter check (created_by is not null or nightly);

-- Which night's hour a live room belongs to. There can be several rooms on one night.
alter table public.rooms add column if not exists nightly_id uuid references public.scheduled_rooms (id) on delete set null;
create index if not exists rooms_nightly on public.rooms (nightly_id) where nightly_id is not null;

-- 9 pm in Lagos. To change it later: select public.set_nightly_hour('20:00');
insert into public.groups (name, door, capacity, days, start_time, time_zone, nightly)
values ('The nightly hour', 'talk', 8, '{0,1,2,3,4,5,6}', '21:00', 'Africa/Lagos', true)
on conflict do nothing;

-- The app asks which group it is, and its time at home ("9 pm in Lagos").
create or replace function public.nightly_hour()
returns table (group_id uuid, start_time time, time_zone text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then return; end if;
  -- Who sat where is forgotten after three hours, whether or not anybody comes the next night.
  delete from public.nightly_seats s where s.at < now() - interval '3 hours';
  return query select g.id, g.start_time, g.time_zone from public.groups g where g.nightly and g.ended_at is null;
end;
$$;
revoke all on function public.nightly_hour() from public, anon;
grant execute on function public.nightly_hour() to authenticated;

-- A new time (and time zone), or null to stop it; a time later on starts it again. Nights that haven't
-- begun move to the new time, and phones move their reminders the next time the app is open. Only from
-- Supabase or the server, never from the app.
create or replace function public.set_nightly_hour(p_time time, p_time_zone text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_time_zone is not null and not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_time_zone) then
    raise exception 'unknown time zone: %', p_time_zone;
  end if;
  update public.groups g
  set start_time = coalesce(p_time, g.start_time),
      time_zone = coalesce(p_time_zone, g.time_zone),
      ended_at = case when p_time is null then now() end
  where g.nightly;
  delete from public.scheduled_rooms s
  using public.groups g
  where g.id = s.group_id and g.nightly and s.starts_at > now() and s.room_id is null;
end;
$$;
revoke all on function public.set_nightly_hour(time, text) from public, anon, authenticated;
grant execute on function public.set_nightly_hour(time, text) to service_role;

-- The reminder every night, on or off. Like joining any group, but without a limit on how many, and
-- without asking the birth date first (going in asks it). Someone known to be under 18 still can't.
create or replace function public.remind_nightly(p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  hour uuid := (select g.id from public.groups g where g.nightly);
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if not p_on then
    delete from public.group_members where group_id = hour and user_id = auth.uid();
    return;
  end if;
  if exists (select 1 from public.birth_dates b where b.id = auth.uid() and b.date_of_birth > (current_date - interval '18 years')::date) then
    raise exception 'adults_only';
  end if;
  insert into public.group_members (group_id, user_id) values (hour, auth.uid()) on conflict do nothing;
end;
$$;
revoke all on function public.remind_nightly(boolean) from public, anon;
grant execute on function public.remind_nightly(boolean) to authenticated;

-- Which room someone goes into. Everyone arrives in the same few seconds, before the voice server can
-- say who is where, so a seat is held here for a moment. Only the room server reads or writes this, and
-- it's gone after three hours.
create table if not exists public.nightly_seats (
  scheduled_id uuid not null references public.scheduled_rooms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  room_id text not null references public.rooms (id) on delete cascade,
  at timestamptz not null default now(),
  primary key (scheduled_id, user_id)
);
alter table public.nightly_seats enable row level security;
revoke all on public.nightly_seats from anon, authenticated;

-- p_here: who the voice server sees, {"room id": ["user id", ...]}. p_avoid: people blocked either way.
-- p_removed: rooms this person was removed from. The order: back to the people they were with, then to
-- someone waiting alone, then the fullest room with a seat. A new room only when none of those fits.
create or replace function public.nightly_room(p_scheduled uuid, p_user uuid, p_here jsonb, p_avoid uuid[], p_removed text[])
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.scheduled_rooms;
  picked text;
begin
  -- One at a time for this night, so two people arriving together never open two rooms.
  select * into s from public.scheduled_rooms where id = p_scheduled for update;
  if s.id is null then raise exception 'not_found'; end if;

  with here as (
    select r.id, r.created_at, r.capacity,
      array(
        select x.value::uuid from jsonb_array_elements_text(coalesce(p_here -> r.id, '[]'::jsonb)) x where x.value::uuid <> p_user
        union
        select n.user_id from public.nightly_seats n
        where n.scheduled_id = s.id and n.room_id = r.id and n.user_id <> p_user and n.at > now() - interval '45 seconds'
      ) as others
    from public.rooms r
    where r.nightly_id = s.id and r.status = 'open' and not (r.id = any (coalesce(p_removed, '{}')))
  )
  select h.id into picked from here h
  left join public.nightly_seats mine on mine.scheduled_id = s.id and mine.user_id = p_user and mine.room_id = h.id
  where cardinality(h.others) < h.capacity and not (h.others && coalesce(p_avoid, '{}'))
  order by (mine.user_id is not null and cardinality(h.others) > 0) desc,
           (cardinality(h.others) = 1) desc, cardinality(h.others) desc, h.created_at
  limit 1;

  if picked is null then
    picked := gen_random_uuid()::text;
    insert into public.rooms (id, door, kind, title, capacity, status, custom, private, nightly_id, livekit_room_name)
    values (picked, s.door, 'peer', s.title, s.capacity, 'open', true, false, s.id, 'circles-' || picked);
    update public.scheduled_rooms set room_id = picked where id = s.id and room_id is null;
  end if;
  insert into public.nightly_seats (scheduled_id, user_id, room_id) values (s.id, p_user, picked)
  on conflict (scheduled_id, user_id) do update set room_id = excluded.room_id, at = now();
  return picked;
end;
$$;
revoke all on function public.nightly_room(uuid, uuid, jsonb, uuid[], text[]) from public, anon, authenticated;
grant execute on function public.nightly_room(uuid, uuid, jsonb, uuid[], text[]) to service_role;
