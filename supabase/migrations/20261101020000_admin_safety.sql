-- The admin's safety inbox: danger alerts and reports in one list, and what can be done about them.
-- Every function starts by checking who is asking (admin_must). Safe to run more than once.

alter table public.reports add column if not exists claimed_by uuid references auth.users (id) on delete set null;
alter table public.reports add column if not exists claimed_name text;
alter table public.reports add column if not exists claimed_at timestamptz;
alter table public.reports add column if not exists handled_at timestamptz;
-- Who was in the room when the report was sent: [{"id": …, "name": …}]. Written by the room server only.
alter table public.reports add column if not exists here jsonb;
create index if not exists reports_about on public.reports (reported_user_id, created_at desc);
create index if not exists reports_handled on public.reports (handled_at desc) where status in ('actioned', 'dismissed');

-- Pressing danger saves an urgent report and an alert: here they are joined, so they're handled once.
alter table public.danger_alerts add column if not exists report_id bigint references public.reports (id) on delete set null;
create index if not exists danger_alerts_report on public.danger_alerts (report_id);
create or replace function public.join_alert_to_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.report_id is null then
    select r.id into new.report_id from public.reports r
    where r.reporter_id = new.presser_id and r.urgent and r.status in ('open', 'reviewing') and r.updated_at > now() - interval '2 minutes'
      and r.reported_user_id is not distinct from coalesce(new.threat_id, nullif(new.at_risk_id, new.presser_id))
    order by r.updated_at desc limit 1;
  end if;
  return new;
end;
$$;
drop trigger if exists danger_alerts_join on public.danger_alerts;
create trigger danger_alerts_join before insert on public.danger_alerts
  for each row execute function public.join_alert_to_report();

-- How pressing: 0 danger, 1 under 18 or sexual, 2 the rest.
create or replace function public.report_rank(r public.reports)
returns int
language sql
immutable
set search_path = ''
as $$
  select case when r.urgent or r.reason = 'danger' then 0
    when r.reason in ('under18', 'sexual') or r.also_reasons && array['under18', 'sexual'] then 1 else 2 end;
$$;

-- Is this about the admin themselves, or sent by them?
create or replace function public.is_own_case(a public.admins, p_one uuid, p_two uuid default null)
returns boolean
language sql
immutable
set search_path = ''
as $$ select coalesce(p_one in (a.user_id, a.member_id), false) or coalesce(p_two in (a.user_id, a.member_id), false) $$;

-- The inbox ---------------------------------------------------------------------------------------------------
-- p_show: 'open' (danger first, then urgent, then most reporters, then oldest) or 'done' (newest first).
create or replace function public.admin_inbox(p_show text default 'open', p_reason text default null, p_offset int default 0, p_limit int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('safety');
  done boolean := p_show = 'done';
  list jsonb;
begin
  with items as (
    select 'report' as type, r.id as report_id, d.id as alert_id, r.created_at as at, public.report_rank(r) as rank, r.reason, r.also_reasons,
      -- In a danger alert the report may name the person who needs help: the threat is who it's about.
      case when d.id is null then r.reported_user_id else d.threat_id end as member_id,
      case when d.id is null then coalesce(public.nick_of(r.reported_user_id), r.reported_nickname) else coalesce(public.nick_of(d.threat_id), d.threat_nickname) end as member,
      case when d.at_risk_id is distinct from d.presser_id then public.nick_of(d.at_risk_id) end as worried_about,
      r.room_id, r.status, r.claimed_name, r.claimed_by = a.user_id as claimed_by_me, r.handled_at as done_at,
      d.seen_at, d.mistake_at is not null as mistake, d.id is not null as danger,
      exists (select 1 from public.report_messages m where m.report_id = r.id) as has_messages
    from public.reports r
    left join lateral (select x.* from public.danger_alerts x where x.report_id = r.id order by x.created_at desc limit 1) d on true
    where (r.status in ('actioned', 'dismissed')) = done and not public.is_own_case(a, r.reported_user_id, r.reporter_id) and not public.is_own_case(a, d.threat_id)
      and (p_reason is null or r.reason = p_reason or p_reason = any (r.also_reasons))
    union all
    -- Alerts whose report couldn't be saved, or was sent before they were joined.
    select 'alert', null, d.id, d.created_at, 0, 'danger', '{}', d.threat_id,
      coalesce(public.nick_of(d.threat_id), d.threat_nickname), case when d.at_risk_id is distinct from d.presser_id then public.nick_of(d.at_risk_id) end,
      d.room_id, case when d.done_at is null then 'open' else 'actioned' end, null, false, d.done_at, d.seen_at, d.mistake_at is not null, true, false
    from public.danger_alerts d
    where d.report_id is null and (d.done_at is not null) = done and not public.is_own_case(a, d.threat_id, d.presser_id)
      and (p_reason is null or p_reason = 'danger')
  ), counted as (
    select i.*, (select count(distinct coalesce(o.reporter_id::text, o.id::text))::int from public.reports o
      where o.reported_user_id = i.member_id and o.created_at > now() - interval '90 days') as reporters
    from items i
  ), page as (
    select c.*, rm.title as room, rm.door,
      not done and c.rank < 2 and c.at < now() - interval '2 hours' as late,
      row_number() over (order by
        case when done then null else c.mistake end nulls last, case when done then null else c.rank end, case when done then null else -c.reporters end,
        case when done then null else c.at end, c.done_at desc nulls last, c.at desc) as n
    from counted c left join public.rooms rm on rm.id = c.room_id
  )
  select coalesce(jsonb_agg(to_jsonb(page) - 'rank' - 'n' || jsonb_build_object('urgent', page.rank < 2) order by page.n), '[]'::jsonb) into list
  from page where page.n > greatest(0, p_offset) and page.n <= greatest(0, p_offset) + public.page_size(p_limit);
  return jsonb_build_object('items', list,
    -- Said out loud, so a report about an admin is never quietly missing.
    'about_you', (select count(*) from public.reports r where r.status in ('open', 'reviewing') and public.is_own_case(a, r.reported_user_id))
      + (select count(*) from public.danger_alerts d where d.done_at is null and public.is_own_case(a, d.threat_id)
         and not exists (select 1 from public.reports r where r.id = d.report_id and public.is_own_case(a, r.reported_user_id))));
end;
$$;

-- What a person's past looks like next to a report: counts and the latest things, never anything private.
create or replace function public.member_past(p_user uuid, p_not_report bigint default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'reason', r.reason, 'status', r.status, 'at', r.created_at) order by r.id desc)
      from (select * from public.reports x where x.reported_user_id = p_user and x.id is distinct from p_not_report and x.created_at > now() - interval '90 days'
            order by x.id desc limit 20) r), '[]'::jsonb),
    'actions', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'rule', l.rule, 'note', l.note, 'admin', l.admin_name, 'at', l.at, 'undone_at', l.undone_at) order by l.id desc)
      from (select * from public.admin_actions x where x.member_id = p_user order by x.id desc limit 20) l), '[]'::jsonb),
    'removals', coalesce((
      select jsonb_agg(jsonb_build_object('reason', v.reason, 'room', rm.title, 'at', v.created_at) order by v.created_at desc)
      from (select * from public.room_removals x where x.user_id = p_user order by x.created_at desc limit 20) v
      left join public.rooms rm on rm.id = v.room_id), '[]'::jsonb)
  );
$$;

create or replace function public.admin_report(p_report bigint, p_alert uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('safety');
  r public.reports;
  d public.danger_alerts;
  who uuid;
begin
  if p_report is not null then
    select * into r from public.reports x where x.id = p_report;
    if r.id is null then raise exception 'not_found'; end if;
    select * into d from public.danger_alerts x where x.report_id = r.id order by x.created_at desc limit 1;
  else
    select * into d from public.danger_alerts x where x.id = p_alert;
    if d.id is null then raise exception 'not_found'; end if;
  end if;
  if public.is_own_case(a, r.reported_user_id, r.reporter_id) or public.is_own_case(a, d.threat_id, d.presser_id) then raise exception 'about_you'; end if;
  who := case when d.id is null then r.reported_user_id else d.threat_id end;
  return jsonb_build_object(
    'report_id', r.id, 'alert_id', d.id, 'at', coalesce(r.created_at, d.created_at), 'updated_at', r.updated_at,
    'reason', coalesce(r.reason, 'danger'), 'also_reasons', coalesce(r.also_reasons, '{}'), 'urgent', r.id is null or public.report_rank(r) < 2,
    'details', r.details, 'evidence', r.evidence, 'here', r.here,
    'status', coalesce(r.status, case when d.done_at is null then 'open' else 'actioned' end),
    'claimed_name', r.claimed_name, 'claimed_by_me', r.claimed_by = a.user_id, 'handled_at', coalesce(r.handled_at, d.done_at),
    'member_id', who, 'member', coalesce(public.nick_of(who), case when d.id is null then r.reported_nickname else d.threat_nickname end),
    'member_ban', (select jsonb_build_object('until', b.until, 'reason', b.reason) from public.bans b where b.user_id = who and (b.until is null or b.until > now())),
    'member_host', exists (select 1 from public.hosts h where h.user_id = who),
    'reporter_id', coalesce(r.reporter_id, d.presser_id), 'reporter', public.nick_of(coalesce(r.reporter_id, d.presser_id)),
    -- Someone whose reports are often closed with nothing wrong reads differently.
    'reporter_sent', (select count(*) from public.reports x where x.reporter_id = coalesce(r.reporter_id, d.presser_id)),
    'reporter_dismissed', (select count(*) from public.reports x where x.reporter_id = coalesce(r.reporter_id, d.presser_id) and x.status = 'dismissed'),
    'room', (select jsonb_build_object('id', m.id, 'title', m.title, 'door', m.door, 'open', m.status = 'open') from public.rooms m where m.id = coalesce(r.room_id, d.room_id)),
    'messages', (select count(*) from public.report_messages m where m.report_id = r.id),
    'danger', case when d.id is not null then jsonb_build_object('presser', public.nick_of(d.presser_id),
      'worried_about', case when d.at_risk_id is distinct from d.presser_id then public.nick_of(d.at_risk_id) end,
      'worried_about_id', case when d.at_risk_id is distinct from d.presser_id then d.at_risk_id end,
      'threat', coalesce(public.nick_of(d.threat_id), d.threat_nickname), 'seen_at', d.seen_at, 'mistake_at', d.mistake_at, 'alerted_at', d.alerted_at,
      'blocked', exists (select 1 from public.blocks b where b.blocker_id = d.presser_id and b.blocked_id = d.threat_id)) end,
    'past', public.member_past(who, r.id),
    'actions', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'rule', l.rule, 'note', l.note, 'admin', l.admin_name, 'at', l.at, 'undone_at', l.undone_at) order by l.id desc)
      from public.admin_actions l where l.report_id = r.id), '[]'::jsonb)
  );
end;
$$;

-- The private messages a report carries: only those, and opening them is written down.
create or replace function public.admin_report_messages(p_report bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('safety');
  r public.reports;
begin
  select * into r from public.reports x where x.id = p_report;
  if r.id is null then raise exception 'not_found'; end if;
  if public.is_own_case(a, r.reported_user_id, r.reporter_id) then raise exception 'about_you'; end if;
  perform public.admin_log(a, 'read_messages', r.reported_user_id, r.id, null, null, null);
  return coalesce((
    select jsonb_agg(jsonb_build_object('by_reporter', m.by_reporter, 'body', m.body, 'at', m.sent_at, 'taken_back', m.taken_back, 'reported', m.reported) order by m.sent_at)
    from public.report_messages m where m.report_id = p_report
  ), '[]'::jsonb);
end;
$$;

-- "I'm on it": so two people don't work on the same one. Also tells someone who pressed danger that it was seen.
create or replace function public.admin_claim(p_report bigint, p_alert uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('safety');
  r public.reports;
begin
  if p_report is not null then
    select * into r from public.reports x where x.id = p_report for update;
    if r.id is null then raise exception 'not_found'; end if;
    if public.is_own_case(a, r.reported_user_id, r.reporter_id) then raise exception 'about_you'; end if;
    if r.status not in ('open', 'reviewing') then raise exception 'already_done'; end if;
    -- The owner may take one over from someone who has gone quiet.
    if r.claimed_by is not null and r.claimed_by <> a.user_id and a.role <> 'owner' and r.claimed_at > now() - interval '1 hour' then raise exception 'taken'; end if;
    update public.reports x set status = case when p_on then 'reviewing' else 'open' end, claimed_by = case when p_on then a.user_id end,
      claimed_name = case when p_on then a.name end, claimed_at = case when p_on then now() end
    where x.id = r.id;
  end if;
  if p_on then
    update public.danger_alerts d set seen_at = coalesce(d.seen_at, now())
    where (d.report_id = p_report or d.id = p_alert) and not public.is_own_case(a, d.threat_id, d.presser_id);
  end if;
end;
$$;

-- Acting ----------------------------------------------------------------------------------------------------------
-- Takes away someone's host status, and every time they had set. Returns what it was, for Undo, and the people
-- who had booked, so they can be told.
create or replace function public.take_host(p_user uuid, p_status boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  was jsonb;
  tell jsonb;
begin
  select to_jsonb(h) into was from public.hosts h where h.user_id = p_user;
  if was is null then return '{}'; end if;
  if p_status then delete from public.hosts h where h.user_id = p_user; end if;
  update public.host_profiles h set online_until = null, updated_at = now() where h.user_id = p_user;
  update public.one_on_one_requests q set status = 'declined', responded_at = now() where q.host_id = p_user and q.status = 'pending';
  with gone as (
    update public.host_times t set cancelled_at = now()
    where t.host_id = p_user and t.cancelled_at is null and t.starts_at > now() returning t.booked_by
  )
  select coalesce(jsonb_agg(distinct g.booked_by) filter (where g.booked_by is not null), '[]'::jsonb) into tell from gone g;
  return jsonb_build_object('host', case when p_status then was end, 'tell', tell);
end;
$$;

-- One thing done about a report, an alert or a person. p_act: dismiss, warn, pause, close, stop_hosting, note,
-- reopen. Every one needs a note for the team; the ones someone feels need a rule too, whose words they see.
-- Returns what the admin server still has to do: take them out of their room, and whose phones to ring.
create or replace function public.admin_act(
  p_act text, p_member uuid, p_report bigint, p_alert uuid, p_rule text, p_hours int, p_note text, p_message text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('');
  r public.reports;
  d public.danger_alerts;
  who uuid := p_member;
  other public.admins;
  ban public.bans;
  before jsonb := '{}';
  host jsonb := '{}';
  action bigint;
  words text := public.rule_words(p_rule);
  tell uuid[] := '{}';
begin
  if p_act not in ('dismiss', 'warn', 'pause', 'close', 'stop_hosting', 'note', 'reopen') then raise exception 'bad_act'; end if;
  if p_act = 'close' then a := public.admin_must('close');
  elsif p_act = 'stop_hosting' then
    if a.role <> 'owner' and not (a.can && array['hosts', 'safety']) then raise exception 'not_allowed'; end if;
  else a := public.admin_must('safety');
  end if;
  -- The report itself is only for people who handle reports.
  if p_report is not null or p_alert is not null then a := public.admin_must('safety'); end if;
  if char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'need_note'; end if;
  if p_act in ('warn', 'pause', 'close', 'stop_hosting') and words is null then raise exception 'need_rule'; end if;

  if p_report is not null then
    select * into r from public.reports x where x.id = p_report for update;
    if r.id is null then raise exception 'not_found'; end if;
    if p_act = 'reopen' and r.status in ('open', 'reviewing') then raise exception 'not_done'; end if;
    -- Two admins pressing at the same moment: the second is told, and nothing happens twice.
    if p_act not in ('reopen', 'note') and r.status not in ('open', 'reviewing') then raise exception 'already_done'; end if;
    select * into d from public.danger_alerts x where x.report_id = r.id order by x.created_at desc limit 1;
  elsif p_alert is not null then
    select * into d from public.danger_alerts x where x.id = p_alert for update;
    if d.id is null then raise exception 'not_found'; end if;
    if p_act not in ('reopen', 'note') and d.done_at is not null then raise exception 'already_done'; end if;
  end if;
  -- A report about a person is about that person. For a room, or a danger alert, the admin says who.
  who := case when d.id is null then coalesce(r.reported_user_id, p_member) else coalesce(p_member, d.threat_id) end;
  -- Never punish the person someone was worried about.
  if d.id is not null and who = d.at_risk_id and p_act in ('warn', 'pause', 'close', 'stop_hosting') then raise exception 'at_risk'; end if;
  if public.is_own_case(a, who, r.reporter_id) or public.is_own_case(a, d.threat_id, d.presser_id) then raise exception 'about_you'; end if;
  if p_act in ('warn', 'pause', 'close', 'stop_hosting') then
    if who is null or not exists (select 1 from auth.users u where u.id = who) then raise exception 'person_gone'; end if;
    -- Someone on the team: only the owner acts on them.
    select * into other from public.admins x where (x.user_id = who or x.member_id = who) and x.removed_at is null limit 1;
    if other.user_id is not null and a.role <> 'owner' then raise exception 'on_the_team'; end if;
  end if;

  if p_act in ('pause', 'close') then
    if p_act = 'pause' and coalesce(p_hours, 0) not in (24, 168, 720) then raise exception 'bad_time'; end if;
    select * into ban from public.bans b where b.user_id = who for update;
    if ban.user_id is not null and ban.until is null then raise exception 'closed_already'; end if;
    before := jsonb_build_object('ban', to_jsonb(ban));
    host := public.take_host(who, false);
  elsif p_act = 'stop_hosting' then
    host := public.take_host(who, true);
    if host = '{}' then raise exception 'not_host'; end if;
  end if;
  if r.id is not null then before := before || jsonb_build_object('report', r.status); end if;
  if d.id is not null then before := before || jsonb_build_object('alert', d.id); end if;
  if host ? 'host' then before := before || jsonb_build_object('host', host -> 'host'); end if;

  action := public.admin_log(a, case when p_act = 'pause' then 'pause_' || p_hours else p_act end, who, r.id, null, p_rule, p_note, before);

  if p_act in ('pause', 'close') then
    insert into public.bans as b (user_id, reason, until, action_id)
    values (who, words, case when p_act = 'pause' then greatest(now() + make_interval(hours => p_hours), coalesce(ban.until, now())) end, action)
    on conflict (user_id) do update set reason = excluded.reason, until = excluded.until, action_id = excluded.action_id, created_at = now(), from_mark = null;
  elsif p_act in ('warn', 'stop_hosting') then
    insert into public.team_notes (user_id, kind, rule, body, action_id)
    values (who, 'warning', p_rule, coalesce(nullif(left(btrim(coalesce(p_message, '')), 1000), ''),
      case when p_act = 'warn' then 'If it happens again, your account may be paused.' else 'You can no longer host. You can still use Circles like everyone else.' end), action);
    tell := array[who];
  end if;

  if p_act = 'reopen' then
    update public.reports x set status = 'open', handled_at = null, claimed_by = null, claimed_name = null, claimed_at = null, updated_at = now() where x.id = r.id;
    update public.danger_alerts x set done_at = null where x.report_id = r.id or x.id = d.id;
  elsif p_act <> 'note' then
    update public.reports x set status = case when p_act = 'dismiss' then 'dismissed' else 'actioned' end, handled_at = now(), claimed_by = a.user_id, claimed_name = a.name where x.id = r.id;
    update public.danger_alerts x set done_at = coalesce(x.done_at, now()), seen_at = coalesce(x.seen_at, now()) where x.report_id = r.id or x.id = d.id;
  end if;
  return jsonb_build_object('action', action, 'member', who, 'kick', p_act in ('pause', 'close'),
    'note_to', to_jsonb(tell), 'booked', coalesce(host -> 'tell', '[]'::jsonb));
end;
$$;

-- Undo: puts back what an action changed. The owner can undo anything, everyone else only their own.
create or replace function public.admin_undo(p_action bigint, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('');
  l public.admin_actions;
  tell uuid[] := '{}';
begin
  select * into l from public.admin_actions x where x.id = p_action for update;
  if l.id is null then raise exception 'not_found'; end if;
  if a.role <> 'owner' and l.admin_id is distinct from a.user_id then raise exception 'not_allowed'; end if;
  if l.undone_at is not null then raise exception 'undone_already'; end if;
  if public.is_own_case(a, l.member_id) then raise exception 'about_you'; end if;
  if char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'need_note'; end if;

  if l.kind like 'pause_%' or l.kind = 'close' then
    -- Only if this action's ban is still the one in force.
    if exists (select 1 from public.bans b where b.user_id = l.member_id and b.action_id = l.id) then
      if l.before -> 'ban' ->> 'user_id' is not null and (l.before -> 'ban' ->> 'until')::timestamptz > now() then
        update public.bans b set reason = l.before -> 'ban' ->> 'reason', until = (l.before -> 'ban' ->> 'until')::timestamptz,
          action_id = (l.before -> 'ban' ->> 'action_id')::bigint where b.user_id = l.member_id;
      else
        delete from public.bans b where b.user_id = l.member_id;
      end if;
    end if;
  elsif l.kind in ('warn', 'stop_hosting') then
    if l.kind = 'stop_hosting' and l.member_id is not null then
      insert into public.hosts (user_id, note, created_at) values (l.member_id, l.before -> 'host' ->> 'note', (l.before -> 'host' ->> 'created_at')::timestamptz)
      on conflict (user_id) do nothing;
    end if;
    delete from public.team_notes n where n.action_id = l.id and n.seen_at is null;
    if not found and l.member_id is not null then
      insert into public.team_notes (user_id, kind, body, action_id) values (l.member_id, 'reply',
        case when l.kind = 'warn' then 'We looked again and took back a warning we sent you. Sorry about that.' else 'We looked again, and you can host once more. Sorry about that.' end, l.id);
      tell := array[l.member_id];
    end if;
  elsif l.kind = 'dismiss' then
    null;
  else
    raise exception 'cannot_undo';
  end if;
  -- The report goes back to the list, to be decided again.
  update public.reports x set status = 'open', handled_at = null, claimed_by = null, claimed_name = null, claimed_at = null, updated_at = now() where x.id = l.report_id;
  update public.danger_alerts x set done_at = null where x.report_id = l.report_id or x.id = (l.before ->> 'alert')::uuid;
  update public.admin_actions x set undone_at = now(), undone_by = a.name where x.id = l.id;
  perform public.admin_log(a, 'undo', l.member_id, l.report_id, l.kind, null, p_note);
  return jsonb_build_object('member', l.member_id, 'note_to', to_jsonb(tell), 'booked', '[]'::jsonb, 'kick', false);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.admin_inbox(text, text, int, int)', 'public.admin_report(bigint, uuid)', 'public.admin_report_messages(bigint)',
    'public.admin_claim(bigint, uuid, boolean)', 'public.admin_act(text, uuid, bigint, uuid, text, int, text, text)', 'public.admin_undo(bigint, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array[
    'public.join_alert_to_report()', 'public.report_rank(public.reports)', 'public.is_own_case(public.admins, uuid, uuid)',
    'public.member_past(uuid, bigint)', 'public.take_host(uuid, boolean)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end;
$$;
