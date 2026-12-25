-- Logging in with a nickname and password: wrong tries slow down whoever is guessing, not the person
-- the nickname belongs to. Tries are counted per nickname and where they come from (a network address,
-- stored only as a hash), and a phone that has logged in to the account before has its own count.
-- Replaces login_failures (20261014), which the room server stops using once its new version is live.
-- Safe to run more than once.

create table if not exists public.login_tries (
  nickname text not null check (char_length(nickname) <= 20),
  -- 'net:<hash>' (a network), 'dev:<hash>' (a phone that has logged in before) or 'all' (every network
  -- together, so guessing from many places at once is slowed down too).
  source text not null check (char_length(source) <= 80),
  failures int not null default 0,
  since timestamptz not null default now(),
  locked_until timestamptz,
  primary key (nickname, source)
);

-- Phones that have logged in to an account, by a hash of the random code the app keeps.
create table if not exists public.login_devices (
  user_id uuid not null references auth.users (id) on delete cascade,
  device text not null check (char_length(device) <= 80),
  last_at timestamptz not null default now(),
  primary key (user_id, device)
);

-- Only the room server reads and writes these.
alter table public.login_tries enable row level security;
alter table public.login_devices enable row level security;
revoke all on public.login_tries from anon, authenticated;
revoke all on public.login_devices from anon, authenticated;

-- One wrong password. 5 within an hour from one place lock that place out of the nickname for 15
-- minutes; 30 within an hour from all networks together lock every network (never a known phone).
-- Returns whether the place the try came from is locked now.
create or replace function public.login_failed(p_nickname text, p_source text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  s text;
  most int;
begin
  delete from public.login_tries where since < now() - interval '1 day' and (locked_until is null or locked_until < now());
  foreach s in array (case when p_source like 'net:%' then array[p_source, 'all'] else array[p_source] end) loop
    most := case when s = 'all' then 30 else 5 end;
    insert into public.login_tries as t (nickname, source, failures) values (p_nickname, s, 1)
    on conflict (nickname, source) do update set
      failures = case when t.since < now() - interval '1 hour' then 1 else t.failures + 1 end,
      since = case when t.since < now() - interval '1 hour' then now() else t.since end;
    update public.login_tries t
    set failures = 0, since = now(), locked_until = now() + interval '15 minutes'
    where t.nickname = p_nickname and t.source = s and t.failures >= most;
  end loop;
  return exists (
    select 1 from public.login_tries t
    where t.nickname = p_nickname and t.locked_until > now()
      and (t.source = p_source or (t.source = 'all' and p_source like 'net:%'))
  );
end;
$$;

revoke all on function public.login_failed(text, text) from public, anon, authenticated;
grant execute on function public.login_failed(text, text) to service_role;
