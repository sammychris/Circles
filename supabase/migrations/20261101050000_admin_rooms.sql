-- The admin's live rooms, groups, settings and the counts beside each page's name. Who is in a room right now
-- only the voice server knows, so that part is in the admin server (supabase/functions/admin).
-- Safe to run more than once.

-- What's waiting, for the menu. Only what this admin may open; null for the rest.
create or replace function public.admin_counts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('');
  safety boolean := a.role = 'owner' or 'safety' = any (a.can);
begin
  return jsonb_build_object(
    'safety', case when safety then (select count(*) from public.reports r where r.status in ('open', 'reviewing') and not public.is_own_case(a, r.reported_user_id, r.reporter_id))
      + (select count(*) from public.danger_alerts d where d.done_at is null and d.report_id is null and not public.is_own_case(a, d.threat_id, d.presser_id)) end,
    -- Nobody has looked yet: the page rings for these.
    'danger', case when safety then (select count(*) from public.danger_alerts d where d.done_at is null and d.seen_at is null and d.mistake_at is null and not public.is_own_case(a, d.threat_id, d.presser_id)) end,
    'appeals', case when safety then (select count(*) from public.appeals p where p.answered_at is null and not public.is_own_case(a, p.user_id)) end,
    'applications', case when a.role = 'owner' or 'hosts' = any (a.can) then (select count(*) from public.host_applications h where h.status = 'pending') end,
    'messages', case when a.role = 'owner' or 'messages' = any (a.can) then (select count(*) from public.feedback f where f.answered_at is null) end
  );
end;
$$;

-- Live rooms ---------------------------------------------------------------------------------------------------------------
-- Is there an open report or danger alert from this room? Only then may an admin see who is in a support room, a
-- one-on-one or an invite-only room.
create or replace function public.room_has_case(p_room text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.reports r where r.room_id = p_room and r.status in ('open', 'reviewing') and r.updated_at > now() - interval '1 day')
    or exists (select 1 from public.danger_alerts d where d.room_id = p_room and d.done_at is null and d.mistake_at is null and d.created_at > now() - interval '1 day');
$$;

-- What the database knows of the rooms the voice server says have people in them, by their voice names.
create or replace function public.admin_rooms(p_names text[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.admin_must_any(array['rooms', 'safety']);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.livekit_room_name, 'door', r.door, 'kind', r.kind,
      -- The title of a one-on-one or an invite-only room is theirs, not the team's.
      'title', case when r.kind = 'one_on_one' or (r.private and not public.room_has_case(r.id)) then null else coalesce(r.title, r.topic, r.mood) end,
      'private', r.private, 'capacity', r.capacity, 'at', coalesce(r.live_at, r.created_at), 'nightly', r.nightly_id is not null,
      'case', public.room_has_case(r.id),
      'danger', exists (select 1 from public.danger_alerts d where d.room_id = r.id and d.done_at is null and d.mistake_at is null and d.created_at > now() - interval '1 day')))
    from public.rooms r where r.livekit_room_name = any (p_names[1:500])
  ), '[]'::jsonb);
end;
$$;

-- Before showing who is in one room. Looking into one that's normally closed to the team is written down.
create or replace function public.admin_room_look(p_room text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must_any(array['rooms', 'safety']);
  r public.rooms;
  closed boolean;
begin
  select * into r from public.rooms x where x.id = p_room;
  if r.id is null then raise exception 'not_found'; end if;
  closed := r.door = 'support' or r.kind = 'one_on_one' or r.private;
  if closed then
    if not public.room_has_case(r.id) then raise exception 'room_is_private'; end if;
    a := public.admin_must('safety');
    perform public.admin_log(a, 'room_look', null, null, r.id, null, null);
  end if;
  return jsonb_build_object('name', r.livekit_room_name);
end;
$$;

-- Ends a room for everyone, or takes one person out of it. The admin server does the voice part after this.
create or replace function public.admin_room_act(p_room text, p_act text, p_member uuid, p_rule text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must_any(array['rooms', 'safety']);
  r public.rooms;
begin
  if char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'need_note'; end if;
  select * into r from public.rooms x where x.id = p_room for update;
  if r.id is null then raise exception 'not_found'; end if;
  if p_act = 'end' then
    if r.status <> 'open' then raise exception 'already_done'; end if;
    update public.rooms x set status = 'closed' where x.id = r.id;
    update public.one_on_one_requests q set ended_at = now() where q.room_id = r.id and q.status = 'accepted' and q.ended_at is null;
    perform public.admin_log(a, 'room_end', null, null, r.id, null, p_note);
  elsif p_act = 'remove' then
    if public.rule_words(p_rule) is null then raise exception 'need_rule'; end if;
    if public.is_own_case(a, p_member) then raise exception 'about_you'; end if;
    if not exists (select 1 from auth.users u where u.id = p_member) then raise exception 'person_gone'; end if;
    delete from public.room_removals v where v.room_id = r.id and v.user_id = p_member;
    insert into public.room_removals (room_id, user_id, removed_nickname, by_host, reason) values (r.id, p_member, left(public.nick_of(p_member), 20), null,
      case p_rule when 'unkind' then 'unkind' when 'hate' then 'unkind' when 'threats' then 'unkind' when 'sexual' then 'sexual' when 'scam' then 'spam' else 'other' end);
    -- The room isn't named in the record when it's one that's private (CLAUDE.md, Never list).
    perform public.admin_log(a, 'room_remove', p_member, null, case when r.door <> 'support' and r.kind <> 'one_on_one' and not r.private then r.id end, p_rule, p_note);
  else raise exception 'bad_act';
  end if;
  return jsonb_build_object('name', r.livekit_room_name, 'member', p_member, 'note_to', '[]'::jsonb);
end;
$$;

-- Groups and set times --------------------------------------------------------------------------------------------------------
-- p_kind 'groups' (weekly) or 'times' (one evening). Only public ones: invite-only ones belong to the people in
-- them, and come here through a report.
create or replace function public.admin_groups(p_kind text default 'groups', p_search text default '', p_key text default null, p_limit int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  words text := '%' || public.starts_with_words(p_search);
  at timestamptz := public.key_time(p_key);
  last_id uuid := public.key_id(p_key);
begin
  perform public.admin_must_any(array['rooms', 'safety']);
  if p_kind = 'times' then
    return coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'key', x.starts_at || '|' || x.id, 'kind', 'times', 'name', x.title, 'door', x.door, 'topic', x.topic, 'starts_at', x.starts_at,
        'capacity', x.capacity, 'by_id', x.created_by, 'by', public.nick_of(x.created_by)) order by x.starts_at, x.id)
      from (select s.* from public.scheduled_rooms s
        where s.group_id is null and not s.private and not s.cancelled and s.starts_at > now() - interval '2 hours' and lower(s.title) like words
          and (at is null or (s.starts_at, s.id) > (at, last_id))
        order by s.starts_at, s.id limit public.page_size(p_limit)) x
    ), '[]'::jsonb);
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'key', x.created_at || '|' || x.id, 'kind', 'groups', 'name', x.name, 'door', x.door, 'topic', x.topic, 'days', x.days, 'time', x.start_time,
      'time_zone', x.time_zone, 'capacity', x.capacity, 'regulars', (select count(*) from public.group_members m where m.group_id = x.id),
      'at', x.created_at, 'by_id', x.created_by, 'by', public.nick_of(x.created_by)) order by x.created_at desc, x.id desc)
    from (select g.* from public.groups g
      where g.ended_at is null and not g.private and not g.nightly and lower(g.name) like words
        and (at is null or (g.created_at, g.id) < (at, last_id))
      order by g.created_at desc, g.id desc limit public.page_size(p_limit)) x
  ), '[]'::jsonb);
end;
$$;

-- Takes a group or a set time down, and tells whoever made it why.
create or replace function public.admin_take_down(p_kind text, p_id uuid, p_rule text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must_any(array['rooms', 'safety']);
  words text := public.rule_words(p_rule);
  who uuid;
  title text;
  action bigint;
begin
  if char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'need_note'; end if;
  if words is null then raise exception 'need_rule'; end if;
  if p_kind = 'groups' then
    update public.groups g set ended_at = now() where g.id = p_id and g.ended_at is null and not g.nightly returning g.created_by, g.name into who, title;
    if title is null then raise exception 'already_done'; end if;
    update public.scheduled_rooms s set cancelled = true where s.group_id = p_id and s.starts_at > now();
  elsif p_kind = 'times' then
    update public.scheduled_rooms s set cancelled = true where s.id = p_id and s.group_id is null and not s.cancelled returning s.created_by, s.title into who, title;
    if title is null then raise exception 'already_done'; end if;
  else raise exception 'bad_act';
  end if;
  action := public.admin_log(a, 'take_down', who, null, title, p_rule, p_note, jsonb_build_object('kind', p_kind, 'id', p_id));
  if who is null then return jsonb_build_object('member', null, 'note_to', '[]'::jsonb); end if;
  insert into public.team_notes (user_id, kind, rule, body, action_id)
  values (who, 'warning', p_rule, 'We took down "' || title || '", so it no longer shows and won''t meet.', action);
  return jsonb_build_object('member', who, 'note_to', jsonb_build_array(who));
end;
$$;

-- Settings ---------------------------------------------------------------------------------------------------------------------
create or replace function public.admin_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.admin_must('settings');
  return jsonb_build_object(
    'nightly', (select jsonb_build_object('time', to_char(g.start_time, 'HH24:MI'), 'time_zone', g.time_zone, 'on', g.ended_at is null,
      'reminders', (select count(*) from public.group_members m where m.group_id = g.id)) from public.groups g where g.nightly),
    -- Whose phones ring for danger, and whether each one can: a phone that has never allowed alerts stays silent.
    'phones', coalesce((select jsonb_agg(jsonb_build_object('id', t.user_id, 'nickname', public.nick_of(t.user_id), 'added_at', t.added_at,
        'ready', exists (select 1 from public.push_tokens p where p.user_id = t.user_id)) order by t.added_at)
      from public.team_members t), '[]'::jsonb),
    'waiting_support', (select count(*) from public.support_notify),
    'people', (select count(*) from public.profiles),
    'hosts', (select count(*) from public.hosts)
  );
end;
$$;

create or replace function public.admin_set_nightly(p_time time, p_time_zone text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('settings');
  was jsonb := (select jsonb_build_object('time', to_char(g.start_time, 'HH24:MI'), 'on', g.ended_at is null) from public.groups g where g.nightly);
begin
  if p_time_zone is not null and not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_time_zone) then raise exception 'bad_zone'; end if;
  perform public.set_nightly_hour(p_time, p_time_zone);
  perform public.admin_log(a, 'nightly', null, null, coalesce(to_char(p_time, 'HH24:MI'), 'off'), null, null, was);
end;
$$;

-- Whose phones ring when someone presses danger. They also see Me › Danger alerts in the app, so only the owner
-- chooses them.
create or replace function public.admin_danger_phone(p_nickname text, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('owner');
  who uuid := (select p.id from public.profiles p where lower(p.nickname) = lower(btrim(p_nickname)));
begin
  if who is null then raise exception 'no_such_nickname'; end if;
  if p_on then insert into public.team_members (user_id) values (who) on conflict do nothing;
  else delete from public.team_members t where t.user_id = who;
  end if;
  perform public.admin_log(a, case when p_on then 'phone_on' else 'phone_off' end, who, null, null, null, null);
end;
$$;

-- For the admin server only -------------------------------------------------------------------------------------------------------
-- An account by its email, when the owner adds an admin who already has one.
create or replace function public.account_by_email(p_email text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$ select u.id from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1 $$;

-- Written into the record by the server after the owner resets someone's second step.
create or replace function public.admin_note_team(p_about uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('owner');
  x public.admins;
begin
  select * into x from public.admins y where y.user_id = p_about and y.role <> 'owner' and y.removed_at is null;
  if x.user_id is null then raise exception 'not_found'; end if;
  if p_kind not in ('team_code', 'team_reset') then raise exception 'bad_act'; end if;
  perform public.admin_log(a, p_kind, null, null, x.name, null, null);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.admin_counts()', 'public.admin_rooms(text[])', 'public.admin_room_look(text)', 'public.admin_room_act(text, text, uuid, text, text)',
    'public.admin_groups(text, text, text, int)', 'public.admin_take_down(text, uuid, text, text)', 'public.admin_settings()',
    'public.admin_set_nightly(time, text)', 'public.admin_danger_phone(text, boolean)', 'public.admin_note_team(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.room_has_case(text)', 'public.account_by_email(text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  grant execute on function public.account_by_email(text) to service_role;
end;
$$;
