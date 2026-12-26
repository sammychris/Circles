-- The admin's people and hosts pages. Lists come a page at a time, each item with a `key` that asks for what
-- comes after it, so they stay quick however many people there are. Safe to run more than once.

create index if not exists profiles_find on public.profiles (lower(nickname) collate "C");
create index if not exists profiles_newest on public.profiles (created_at desc, id desc);
create index if not exists nickname_history_find on public.nickname_history (lower(nickname) collate "C");
create index if not exists nickname_history_user on public.nickname_history (user_id);
create index if not exists hosts_newest on public.hosts (created_at desc, user_id desc);
create index if not exists host_applications_status on public.host_applications (status, created_at, id);

-- For pages more than one kind of admin may open.
create or replace function public.admin_must_any(p_needs text[])
returns public.admins
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('');
begin
  if a.role <> 'owner' and not (a.can && p_needs) then raise exception 'not_allowed'; end if;
  return a;
end;
$$;

-- What was typed, made safe to look for: "ad_" finds "Ad_a", never "Adxa".
create or replace function public.starts_with_words(p_search text)
returns text
language sql
immutable
set search_path = ''
as $$ select replace(replace(replace(lower(btrim(coalesce(p_search, ''))), '\', '\\'), '%', '\%'), '_', '\_') || '%' $$;

-- "2026-12-25T…|uuid": where a newest-first list goes on from.
create or replace function public.key_time(p_key text) returns timestamptz language sql immutable set search_path = ''
as $$ select nullif(split_part(coalesce(p_key, ''), '|', 1), '')::timestamptz $$;
create or replace function public.key_id(p_key text) returns uuid language sql immutable set search_path = ''
as $$ select nullif(split_part(coalesce(p_key, ''), '|', 2), '')::uuid $$;

-- People ------------------------------------------------------------------------------------------------------------
-- p_filter: all, paused, closed, hosts, reported. With words: nicknames starting with them, in ABC order, and on
-- the first page the people who used to have such a name.
create or replace function public.admin_people(p_search text default '', p_filter text default 'all', p_key text default null, p_limit int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('safety');
  n int := public.page_size(p_limit);
  words text := public.starts_with_words(p_search);
  ids uuid[];
  keys text[];
begin
  if words <> '%' then
    select array_agg(x.id order by x.old, x.name collate "C"), array_agg(x.key order by x.old, x.name collate "C") into ids, keys from (
      (select p.id, lower(p.nickname) as name, lower(p.nickname) as key, false as old from public.profiles p
       where lower(p.nickname) collate "C" like words and (p_key is null or lower(p.nickname) collate "C" > p_key)
       order by lower(p.nickname) collate "C" limit n)
      union all
      (select h.user_id, min(lower(h.nickname)), null, true from public.nickname_history h
       where p_key is null and lower(h.nickname) collate "C" like words
         and not exists (select 1 from public.profiles p where p.id = h.user_id and lower(p.nickname) collate "C" like words)
       group by h.user_id limit 10)
    ) x;
  else
    select array_agg(x.id order by x.at desc, x.id desc), array_agg(x.at || '|' || x.id order by x.at desc, x.id desc) into ids, keys from (
      select p.id, p.created_at as at from public.profiles p
      where (p_key is null or (p.created_at, p.id) < (public.key_time(p_key), public.key_id(p_key)))
        and case p_filter
          when 'paused' then exists (select 1 from public.bans b where b.user_id = p.id and b.until > now())
          when 'closed' then exists (select 1 from public.bans b where b.user_id = p.id and b.until is null)
          when 'hosts' then exists (select 1 from public.hosts h where h.user_id = p.id)
          when 'reported' then exists (select 1 from public.reports r where r.reported_user_id = p.id and r.status in ('open', 'reviewing'))
          else true end
      order by p.created_at desc, p.id desc limit n
    ) x;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'key', k.key, 'nickname', p.nickname, 'joined_at', p.created_at,
      'was', case when words <> '%' and k.key is null then (select h.nickname from public.nickname_history h where h.user_id = p.id and lower(h.nickname) like words order by h.released_at desc limit 1) end,
      'host', exists (select 1 from public.hosts h where h.user_id = p.id),
      'ban', (select jsonb_build_object('until', b.until) from public.bans b where b.user_id = p.id and (b.until is null or b.until > now())),
      'reports', (select count(*) from public.reports r where r.reported_user_id = p.id and r.created_at > now() - interval '90 days')) order by k.n)
    from unnest(ids, keys) with ordinality as k (id, key, n) join public.profiles p on p.id = k.id
  ), '[]'::jsonb);
end;
$$;

-- One person. Never their birth date (only whether they're 18), sign-in, friends, saves or private chats, and
-- never that they were in a support room.
create or replace function public.admin_person(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must_any(array['safety', 'hosts']);
  p public.profiles;
begin
  select * into p from public.profiles x where x.id = p_user;
  if p.id is null then raise exception 'not_found'; end if;
  if public.is_own_case(a, p_user) then raise exception 'about_you'; end if;
  return jsonb_build_object(
    'id', p.id, 'nickname', p.nickname, 'joined_at', p.created_at,
    'old_nicknames', coalesce((select jsonb_agg(jsonb_build_object('nickname', h.nickname, 'until', h.released_at) order by h.id desc)
      from (select * from public.nickname_history x where x.user_id = p.id order by x.id desc limit 20) h), '[]'::jsonb),
    'adult', (select b.date_of_birth <= (current_date - interval '18 years')::date from public.birth_dates b where b.id = p.id),
    'ban', (select jsonb_build_object('until', b.until, 'reason', b.reason, 'at', b.created_at, 'action', b.action_id, 'from_mark', b.from_mark is not null)
      from public.bans b where b.user_id = p.id and (b.until is null or b.until > now())),
    'host', (select jsonb_build_object('since', h.created_at, 'kind', hp.kind, 'one_on_one_blocked', coalesce(hp.one_on_one_blocked, false), 'rooms', public.rooms_hosted(h.user_id))
      from public.hosts h left join public.host_profiles hp on hp.user_id = h.user_id where h.user_id = p.id),
    'team', exists (select 1 from public.admins x where x.member_id = p.id and x.removed_at is null),
    'reports_sent', (select count(*) from public.reports r where r.reporter_id = p.id),
    'reports_sent_dismissed', (select count(*) from public.reports r where r.reporter_id = p.id and r.status = 'dismissed'),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('kind', t.kind, 'body', t.body, 'at', t.created_at, 'seen_at', t.seen_at) order by t.id desc)
      from (select * from public.team_notes x where x.user_id = p.id order by x.id desc limit 20) t), '[]'::jsonb),
    'past', public.member_past(p.id)
  );
end;
$$;

-- Someone typed the wrong birthday, which locks at sign-up. The owner only, and what it was isn't kept or shown.
create or replace function public.admin_fix_birth_date(p_user uuid, p_date date, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('owner');
begin
  if public.is_own_case(a, p_user) then raise exception 'about_you'; end if;
  if char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'need_note'; end if;
  if p_date is null or p_date > current_date or p_date < '1900-01-01' then raise exception 'bad_date'; end if;
  update public.birth_dates b set date_of_birth = p_date where b.id = p_user;
  if not found then raise exception 'not_found'; end if;
  perform public.admin_log(a, 'birth_date', p_user, null, null, null, p_note);
end;
$$;

-- Host applications -----------------------------------------------------------------------------------------------------
create or replace function public.admin_applications(p_show text default 'open', p_key text default null, p_limit int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('hosts');
  open_ones boolean := p_show <> 'done';
begin
  -- Open: longest waiting first. Done: newest first.
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'key', x.created_at || '|' || x.id, 'member_id', x.user_id, 'member', public.nick_of(x.user_id), 'kind', x.kind, 'intro', x.intro,
      'topics', x.topics, 'languages', x.languages, 'why', x.why, 'full_name', x.full_name, 'credential', x.credential, 'issuing_body', x.issuing_body,
      'licence_number', x.licence_number, 'status', x.status, 'review_note', x.review_note, 'at', x.created_at, 'reviewed_at', x.reviewed_at,
      'times_before', (select count(*) from public.host_applications o where o.user_id = x.user_id and o.id <> x.id and o.created_at < x.created_at),
      'reports', (select count(*) from public.reports r where r.reported_user_id = x.user_id),
      'actions', (select count(*) from public.admin_actions l where l.member_id = x.user_id and l.undone_at is null and (l.kind in ('warn', 'close', 'stop_hosting') or l.kind like 'pause%')),
      'paused', public.is_banned(x.user_id),
      'own', public.is_own_case(a, x.user_id)) order by x.n)
    from (
      select h.*, row_number() over (order by case when open_ones then h.created_at end, case when open_ones then h.id end, h.created_at desc, h.id desc) as n
      from public.host_applications h
      where (h.status = 'pending') = open_ones and (p_key is null
        or (open_ones and (h.created_at, h.id) > (public.key_time(p_key), public.key_id(p_key)))
        or (not open_ones and (h.created_at, h.id) < (public.key_time(p_key), public.key_id(p_key))))
      order by n limit public.page_size(p_limit)
    ) x
  ), '[]'::jsonb);
end;
$$;

-- p_decision: approve, changes, reject. A professional needs the licence looked up first, and where it was
-- looked up is written in the record. p_note goes to the applicant when it isn't a yes.
create or replace function public.admin_review(p_id uuid, p_decision text, p_note text, p_checked boolean default false, p_checked_where text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('hosts');
  h public.host_applications;
  note text := nullif(left(btrim(coalesce(p_note, '')), 500), '');
  action bigint;
begin
  select * into h from public.host_applications x where x.id = p_id for update;
  if h.id is null then raise exception 'not_found'; end if;
  if public.is_own_case(a, h.user_id) then raise exception 'about_you'; end if;
  if h.status <> 'pending' then raise exception 'already_done'; end if;
  if p_decision not in ('approve', 'changes', 'reject') then raise exception 'bad_act'; end if;
  if p_decision = 'approve' then
    if public.is_banned(h.user_id) then raise exception 'paused'; end if;
    if h.kind = 'professional' and (not coalesce(p_checked, false) or char_length(btrim(coalesce(p_checked_where, ''))) < 3) then raise exception 'check_licence'; end if;
  elsif note is null then raise exception 'need_note';
  end if;
  update public.host_applications x set status = case p_decision when 'approve' then 'approved' when 'changes' then 'needs_changes' else 'rejected' end,
    review_note = note where x.id = h.id;
  action := public.admin_log(a, 'host_' || p_decision, h.user_id, null, h.id::text, null,
    left(concat_ws(' ', note, case when p_decision = 'approve' and h.kind = 'professional' then '(Licence checked: ' || btrim(p_checked_where) || ')' end), 1000));
  insert into public.team_notes (user_id, kind, body, action_id) values (h.user_id, 'reply', case p_decision
    when 'approve' then 'You''re a Circles host now. Thank you for looking after people here.'
    when 'changes' then 'Your host application needs a small change: ' || note
    else 'We can''t say yes to your host application this time: ' || note end, action);
  return jsonb_build_object('member', h.user_id, 'note_to', jsonb_build_array(h.user_id));
end;
$$;

-- Hosts -------------------------------------------------------------------------------------------------------------------------
create or replace function public.admin_hosts(p_search text default '', p_filter text default 'all', p_key text default null, p_limit int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('hosts');
  words text := public.starts_with_words(p_search);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.user_id, 'key', x.created_at || '|' || x.user_id, 'nickname', x.nickname, 'since', x.created_at, 'kind', x.kind,
      'full_name', x.full_name, 'credential', x.credential, 'offers', coalesce(x.offers_one_on_one, false), 'price', x.price_naira,
      'one_on_one_blocked', coalesce(x.one_on_one_blocked, false), 'rooms', public.rooms_hosted(x.user_id),
      'last_day', (select max(s.on_day) from public.support_host_sessions s where s.host_id = x.user_id),
      'reports_open', (select count(*) from public.reports r where r.reported_user_id = x.user_id and r.status in ('open', 'reviewing')),
      'reports_upheld', (select count(*) from public.reports r where r.reported_user_id = x.user_id and r.status = 'actioned'),
      'rating', (select round(avg(q.rating), 1) from public.one_on_one_requests q where q.host_id = x.user_id having count(q.rating) >= 5),
      'trusted', public.one_on_one_trusted(x.user_id), 'paused', public.is_banned(x.user_id), 'own', public.is_own_case(a, x.user_id)) order by x.created_at desc, x.user_id desc)
    from (
      select h.user_id, h.created_at, p.nickname, hp.kind, hp.full_name, hp.credential, hp.offers_one_on_one, hp.price_naira, hp.one_on_one_blocked
      from public.hosts h join public.profiles p on p.id = h.user_id left join public.host_profiles hp on hp.user_id = h.user_id
      where lower(p.nickname) like words and (p_key is null or (h.created_at, h.user_id) < (public.key_time(p_key), public.key_id(p_key)))
        and case p_filter
          when 'listener' then hp.kind = 'listener' when 'professional' then hp.kind = 'professional'
          when 'reported' then exists (select 1 from public.reports r where r.reported_user_id = h.user_id and r.status in ('open', 'reviewing'))
          when 'quiet' then h.created_at < now() - interval '30 days'
            and not exists (select 1 from public.support_host_sessions s where s.host_id = h.user_id and s.on_day > current_date - 30)
          else true end
      order by h.created_at desc, h.user_id desc limit public.page_size(p_limit)
    ) x
  ), '[]'::jsonb);
end;
$$;

-- One-on-one off or on for one host, while they stay a host. Off also cancels the sessions people had booked.
create or replace function public.admin_host_one_on_one(p_user uuid, p_blocked boolean, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('hosts');
  tell jsonb := '[]';
begin
  if public.is_own_case(a, p_user) then raise exception 'about_you'; end if;
  if char_length(btrim(coalesce(p_note, ''))) < 3 then raise exception 'need_note'; end if;
  update public.host_profiles h set one_on_one_blocked = p_blocked, online_until = case when p_blocked then null else h.online_until end, updated_at = now() where h.user_id = p_user;
  if not found then raise exception 'not_host'; end if;
  if p_blocked then
    update public.one_on_one_requests q set status = 'declined', responded_at = now() where q.host_id = p_user and q.status = 'pending';
    with gone as (update public.host_times t set cancelled_at = now()
      where t.host_id = p_user and t.kind = 'session' and t.cancelled_at is null and t.starts_at > now() returning t.booked_by)
    select coalesce(jsonb_agg(distinct g.booked_by) filter (where g.booked_by is not null), '[]'::jsonb) into tell from gone g;
  end if;
  perform public.admin_log(a, case when p_blocked then 'one_on_one_off' else 'one_on_one_on' end, p_user, null, null, null, p_note);
  return jsonb_build_object('member', p_user, 'note_to', '[]'::jsonb, 'booked', tell);
end;
$$;

-- What was a removal from a support room or a session is shown without saying so (CLAUDE.md, Never list).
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
      select jsonb_agg(jsonb_build_object('reason', v.reason, 'room', v.title, 'at', v.created_at) order by v.created_at desc)
      from (select x.reason, x.created_at, case when rm.door <> 'support' and rm.kind <> 'one_on_one' then rm.title end as title
            from public.room_removals x left join public.rooms rm on rm.id = x.room_id where x.user_id = p_user order by x.created_at desc limit 20) v), '[]'::jsonb)
  );
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.admin_people(text, text, text, int)', 'public.admin_person(uuid)', 'public.admin_fix_birth_date(uuid, date, text)',
    'public.admin_applications(text, text, int)', 'public.admin_review(uuid, text, text, boolean, text)',
    'public.admin_hosts(text, text, text, int)', 'public.admin_host_one_on_one(uuid, boolean, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array[
    'public.admin_must_any(text[])', 'public.starts_with_words(text)', 'public.key_time(text)', 'public.key_id(text)', 'public.member_past(uuid, bigint)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end;
$$;
