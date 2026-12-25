-- The danger button: one press alerts the Circles team's phones, and the person can block and report
-- straight away (docs/BUILD_NOTES.md part 24).
-- Safe to run more than once.

-- The Circles team: whose phones get danger alerts, and who can open Me › Danger alerts. Added by hand
-- in the dashboard. Nobody can read this from the app.
create table if not exists public.team_members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.team_members enable row level security;
revoke all on public.team_members from anon, authenticated;

create table if not exists public.danger_alerts (
  id uuid primary key default gen_random_uuid(),
  presser_id uuid references auth.users (id) on delete set null,
  -- Who may be in danger: the person who pressed, or someone they're worried about.
  at_risk_id uuid references auth.users (id) on delete set null,
  -- Who the danger comes from, when it's someone in Circles.
  threat_id uuid references auth.users (id) on delete set null,
  threat_nickname text check (char_length(threat_nickname) <= 20),
  room_id text,
  created_at timestamptz not null default now(),
  -- Sending: how many times it was tried, when last, and the first time a phone's alert was accepted.
  sends int not null default 0,
  last_send_at timestamptz,
  alerted_at timestamptz,
  -- What happened after.
  seen_at timestamptz,
  mistake_at timestamptz,
  done_at timestamptz
);
create index if not exists danger_alerts_open on public.danger_alerts (done_at, created_at desc);
create index if not exists danger_alerts_presser on public.danger_alerts (presser_id, created_at desc);
alter table public.danger_alerts enable row level security;
-- Only the room server writes it; the team reads it through team_alerts().
revoke all on public.danger_alerts from anon, authenticated;

-- The last two weeks of alerts for the Circles team, open ones first. Null for anyone else.
create or replace function public.team_alerts()
returns jsonb
language plpgsql
security definer
set search_path = ''
stable
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.team_members t where t.user_id = auth.uid()) then
    return null;
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by coalesce(x.done_at, x.mistake_at) is not null, x.created_at desc)
    from (
      select a.id, a.created_at, a.seen_at, a.mistake_at, a.done_at, a.alerted_at,
        p.nickname as presser,
        case when a.at_risk_id is distinct from a.presser_id then r.nickname end as worried_about,
        coalesce(t.nickname, a.threat_nickname) as threat,
        exists (select 1 from public.blocks b where b.blocker_id = a.presser_id and b.blocked_id = a.threat_id) as blocked,
        rm.title as room, rm.door
      from public.danger_alerts a
      left join public.profiles p on p.id = a.presser_id
      left join public.profiles r on r.id = a.at_risk_id
      left join public.profiles t on t.id = a.threat_id
      left join public.rooms rm on rm.id = a.room_id
      -- Never shown to the one who is the danger, even on the team.
      where a.created_at > now() - interval '14 days' and a.threat_id is distinct from auth.uid()
      order by coalesce(a.done_at, a.mistake_at) is not null, a.created_at desc
      limit 50
    ) x
  ), '[]'::jsonb);
end;
$$;

-- Seen (the person who pressed is told) or dealt with. The team only.
create or replace function public.team_alert_mark(p_ids uuid[], p_done boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.team_members t where t.user_id = auth.uid()) then
    raise exception 'not_team';
  end if;
  update public.danger_alerts a
  set seen_at = coalesce(a.seen_at, now()),
      done_at = case when p_done then coalesce(a.done_at, now()) else a.done_at end
  where a.id = any(p_ids);
end;
$$;

revoke all on function public.team_alerts() from public, anon;
revoke all on function public.team_alert_mark(uuid[], boolean) from public, anon;
grant execute on function public.team_alerts() to authenticated;
grant execute on function public.team_alert_mark(uuid[], boolean) to authenticated;

-- submit_report, as before, except that adding to an earlier report can no longer fail for being too
-- long: the newest 500 characters are kept.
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
  order by created_at desc
  limit 1;

  if earlier is not null then
    update public.reports
    set details = right(concat_ws(E'\n---\n', public.reports.details, clean_details), 500),
        urgent = public.reports.urgent or p_reason = 'danger',
        updated_at = now()
    where id = earlier;
    return 'merged';
  end if;

  insert into public.reports (reporter_id, reported_user_id, reported_nickname, room_id, reason, details, urgent)
  values (uid, p_reported, left(p_reported_name, 20), p_room, p_reason, clean_details, p_reason = 'danger');
  return 'sent';
end;
$$;
