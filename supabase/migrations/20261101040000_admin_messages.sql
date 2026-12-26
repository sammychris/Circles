-- Appeals and Help & contact, and the team's answers. An answer reaches the person as a note in the app.
-- Safe to run more than once.

-- One appeal for each thing: a removal from a room, a warning, or a paused or closed account.
create table if not exists public.appeals (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('removal', 'warning', 'account')),
  -- What it's about, so it can't be sent twice: the room, the note, or the ban's start.
  about text not null,
  action_id bigint references public.admin_actions (id) on delete set null,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  answered_by text,
  changed boolean,
  reply text check (reply is null or char_length(reply) <= 1000),
  unique (user_id, kind, about)
);
create index if not exists appeals_open on public.appeals (created_at, id) where answered_at is null;
create index if not exists appeals_done on public.appeals (answered_at desc, id desc) where answered_at is not null;
alter table public.appeals enable row level security;
revoke all on public.appeals from anon, authenticated;
grant select, insert, update, delete on public.appeals to service_role;

-- Appeals already sent from the app before this.
insert into public.appeals (user_id, kind, about, body, created_at)
select v.user_id, 'removal', v.room_id, v.appeal, v.created_at from public.room_removals v where nullif(btrim(v.appeal), '') is not null
on conflict do nothing;

alter table public.feedback add column if not exists answered_at timestamptz;
alter table public.feedback add column if not exists answered_by text;
alter table public.feedback add column if not exists reply text check (reply is null or char_length(reply) <= 1000);
create index if not exists feedback_open on public.feedback (id) where answered_at is null;

-- In the app ---------------------------------------------------------------------------------------------------------
-- "This wasn't fair", as before, and now it also goes on the admin's list.
create or replace function public.appeal_removal(p_room text, p_text text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  words text := nullif(left(btrim(coalesce(p_text, '')), 300), '');
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if words is null then return; end if;
  update public.room_removals set appeal = words where room_id = p_room and user_id = auth.uid() and appeal is null;
  if found then
    insert into public.appeals as x (user_id, kind, about, body) values (auth.uid(), 'removal', p_room, words)
    -- Removed again from the same room, after an answer: that's a new appeal.
    on conflict (user_id, kind, about) do update set body = excluded.body, created_at = now(), answered_at = null, answered_by = null, changed = null, reply = null
      where x.answered_at is not null;
  end if;
end;
$$;

-- An appeal against a warning (p_note) or against a paused or closed account (no p_note). Works while paused.
create or replace function public.send_appeal(p_text text, p_note bigint default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  words text := nullif(left(btrim(coalesce(p_text, '')), 1000), '');
  b public.bans;
  n public.team_notes;
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if words is null then raise exception 'need_words'; end if;
  if p_note is null then
    select * into b from public.bans x where x.user_id = auth.uid() and (x.until is null or x.until > now());
    if b.user_id is null then raise exception 'not_found'; end if;
    insert into public.appeals (user_id, kind, about, action_id, body) values (auth.uid(), 'account', b.created_at::text, b.action_id, words);
  else
    select * into n from public.team_notes x where x.id = p_note and x.user_id = auth.uid() and x.kind = 'warning';
    if n.id is null then raise exception 'not_found'; end if;
    insert into public.appeals (user_id, kind, about, action_id, body) values (auth.uid(), 'warning', n.id::text, n.action_id, words);
  end if;
exception when unique_violation then raise exception 'sent_already';
end;
$$;

-- For the paused screen: was an appeal sent about this, and what did the team say?
create or replace function public.my_appeal()
returns table (sent_at timestamptz, answered_at timestamptz, reply text)
language sql
stable
security definer
set search_path = ''
as $$
  select x.created_at, x.answered_at, x.reply
  from public.bans b join public.appeals x on x.user_id = b.user_id and x.kind = 'account' and x.about = b.created_at::text
  where b.user_id = auth.uid() and (b.until is null or b.until > now());
$$;

-- For the admin ------------------------------------------------------------------------------------------------------------
create or replace function public.admin_appeals(p_show text default 'open', p_key text default null, p_limit int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('safety');
  open_ones boolean := p_show <> 'done';
  at timestamptz := public.key_time(p_key);
  last_id bigint := nullif(split_part(coalesce(p_key, ''), '|', 2), '')::bigint;
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'key', case when open_ones then x.created_at else x.answered_at end || '|' || x.id,
      'member_id', x.user_id, 'member', public.nick_of(x.user_id), 'kind', x.kind, 'body', x.body, 'at', x.created_at,
      'answered_at', x.answered_at, 'answered_by', x.answered_by, 'changed', x.changed, 'reply', x.reply,
      'action', (select jsonb_build_object('kind', l.kind, 'rule', l.rule, 'note', l.note, 'admin', l.admin_name, 'at', l.at, 'report_id', l.report_id, 'by_me', l.admin_id = a.user_id, 'undone_at', l.undone_at)
        from public.admin_actions l where l.id = x.action_id),
      'ban', case when x.kind = 'account' then (select jsonb_build_object('until', b.until, 'reason', b.reason) from public.bans b where b.user_id = x.user_id and (b.until is null or b.until > now())) end,
      -- A host's reason, without saying which support room it was.
      'removal', case when x.kind = 'removal' then (select jsonb_build_object('reason', v.reason, 'at', v.created_at,
          'room', case when rm.door <> 'support' and rm.kind <> 'one_on_one' then rm.title end, 'host', public.nick_of(v.by_host))
        from public.room_removals v left join public.rooms rm on rm.id = v.room_id where v.room_id = x.about and v.user_id = x.user_id) end) order by x.n)
    from (
      select p.*, row_number() over (order by case when open_ones then p.created_at end, case when open_ones then p.id end, p.answered_at desc, p.id desc) as n
      from public.appeals p
      where (p.answered_at is null) = open_ones and not public.is_own_case(a, p.user_id) and (at is null
        or (open_ones and (p.created_at, p.id) > (at, last_id)) or (not open_ones and (p.answered_at, p.id) < (at, last_id)))
      order by n limit public.page_size(p_limit)
    ) x
  ), '[]'::jsonb);
end;
$$;

-- The answer. p_changed true: the person was right, and what was done is taken back at once.
create or replace function public.admin_answer_appeal(p_id bigint, p_changed boolean, p_reply text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('safety');
  x public.appeals;
  l public.admin_actions;
  words text := nullif(left(btrim(coalesce(p_reply, '')), 1000), '');
  action bigint;
begin
  select * into x from public.appeals p where p.id = p_id for update;
  if x.id is null then raise exception 'not_found'; end if;
  if public.is_own_case(a, x.user_id) then raise exception 'about_you'; end if;
  if x.answered_at is not null then raise exception 'already_done'; end if;
  if words is null then raise exception 'need_note'; end if;
  select * into l from public.admin_actions p where p.id = x.action_id;
  -- Closing an account takes 'close', so opening one again does too.
  if p_changed and l.kind = 'close' then a := public.admin_must('close'); end if;
  if p_changed then
    if x.kind = 'account' then
      -- Only the ban they wrote about, never a newer one.
      delete from public.bans b where b.user_id = x.user_id and b.created_at::text = x.about;
      if not found then raise exception 'changed_since'; end if;
    elsif x.kind = 'removal' then
      delete from public.room_removals v where v.room_id = x.about and v.user_id = x.user_id;
    end if;
    update public.admin_actions p set undone_at = coalesce(p.undone_at, now()), undone_by = coalesce(p.undone_by, a.name) where p.id = x.action_id;
  end if;
  update public.appeals p set answered_at = now(), answered_by = a.name, changed = p_changed, reply = words where p.id = x.id;
  action := public.admin_log(a, case when p_changed then 'appeal_yes' else 'appeal_no' end, x.user_id, l.report_id, x.kind, null, words);
  -- Someone still paused reads the answer on the paused screen instead.
  if x.kind <> 'account' or p_changed then
    insert into public.team_notes (user_id, kind, body, action_id) values (x.user_id, 'appeal', words, action);
  end if;
  return jsonb_build_object('member', x.user_id, 'note_to', jsonb_build_array(x.user_id));
end;
$$;

-- Help & contact: problems, questions and ideas. Longest waiting first.
create or replace function public.admin_messages(p_show text default 'open', p_kind text default null, p_after bigint default null, p_limit int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('messages');
  open_ones boolean := p_show <> 'done';
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', x.id, 'key', x.id, 'member_id', x.user_id, 'member', public.nick_of(x.user_id), 'kind', x.kind, 'body', x.body,
      'at', x.created_at, 'answered_at', x.answered_at, 'answered_by', x.answered_by, 'reply', x.reply) order by case when open_ones then x.id else -x.id end)
    from (
      select f.* from public.feedback f
      where (f.answered_at is null) = open_ones and (p_kind is null or f.kind = p_kind)
        and (p_after is null or (open_ones and f.id > p_after) or (not open_ones and f.id < p_after))
      order by case when open_ones then f.id else -f.id end limit public.page_size(p_limit)
    ) x
  ), '[]'::jsonb);
end;
$$;

-- A reply, or just "done" when nothing needs saying.
create or replace function public.admin_answer_message(p_id bigint, p_reply text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.admins := public.admin_must('messages');
  f public.feedback;
  words text := nullif(left(btrim(coalesce(p_reply, '')), 1000), '');
  action bigint;
begin
  select * into f from public.feedback x where x.id = p_id for update;
  if f.id is null then raise exception 'not_found'; end if;
  if f.answered_at is not null then raise exception 'already_done'; end if;
  if words is not null and f.user_id is null then raise exception 'person_gone'; end if;
  update public.feedback x set answered_at = now(), answered_by = a.name, reply = words where x.id = f.id;
  action := public.admin_log(a, case when words is null then 'message_done' else 'message_reply' end, f.user_id, null, f.id::text, null, words);
  if words is not null then
    insert into public.team_notes (user_id, kind, body, action_id) values (f.user_id, 'reply', words, action);
  end if;
  return jsonb_build_object('member', f.user_id, 'note_to', case when words is null then '[]'::jsonb else jsonb_build_array(f.user_id) end);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.appeal_removal(text, text)', 'public.send_appeal(text, bigint)', 'public.my_appeal()', 'public.admin_appeals(text, text, int)',
    'public.admin_answer_appeal(bigint, boolean, text)', 'public.admin_messages(text, text, bigint, int)', 'public.admin_answer_message(bigint, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
