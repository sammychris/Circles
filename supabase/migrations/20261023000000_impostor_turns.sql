-- Find the Impostor: turns can end early, people who leave aren't waited for, more words, and no word
-- twice while the same room keeps playing. Safe to run more than once.

-- When voting opened, if everyone was done before their time was up.
alter table public.impostor_rounds add column if not exists voting_from timestamptz;

-- Someone in a round who has left: they said so themselves on the way out, or two others saw them go.
create table if not exists public.impostor_gone (
  round_id uuid not null references public.impostor_rounds (id) on delete cascade,
  person uuid not null,
  seen_by uuid not null,
  primary key (round_id, person, seen_by)
);
alter table public.impostor_gone enable row level security;
-- No policies: only reachable through the functions below.

-- The words. Things people in Nigeria know without thinking.
create or replace function public.impostor_words()
returns text[]
language sql
immutable
as $$ select array[
  'Suya', 'Danfo', 'NEPA', 'Jollof', 'Okada', 'Agbada', 'Puff-puff', 'Keke', 'Garri', 'Ankara',
  'Owambe', 'Pepper soup', 'Akara', 'Moi moi', 'Chin chin', 'Zobo', 'Egusi', 'Plantain', 'Generator',
  'Aso ebi', 'Bole', 'Kunu', 'Gele', 'Tokunbo', 'BRT', 'Mama put', 'Shawarma', 'Agege bread', 'Fanta',
  'Nollywood', 'Molue', 'Eba', 'Ofada rice', 'Kilishi', 'Tiger nuts',
  'Pounded yam', 'Amala', 'Ewedu', 'Okra soup', 'Afang', 'Edikang ikong', 'Bitter leaf', 'Ugba', 'Nkwobi',
  'Isi ewu', 'Catfish', 'Boli', 'Roasted corn', 'Coconut', 'Udara', 'Mango', 'Pawpaw', 'Sugarcane',
  'Groundnut', 'Gala', 'La Casera', 'Malt', 'Palm wine', 'Ice block', 'Pure water', 'Indomie', 'Buns',
  'Meat pie', 'Egg roll', 'Fried rice', 'Yam porridge', 'Beans', 'Custard', 'Ogi', 'Tea and bread',
  'Traffic', 'Go-slow', 'Bus conductor', 'Pothole', 'Third Mainland Bridge', 'Petrol queue', 'Jerrycan',
  'Inverter', 'Rechargeable lamp', 'Candle', 'Standing fan', 'Mosquito net', 'Borehole', 'Water tank',
  'Bucket', 'Mortar and pestle', 'Grinding stone', 'Charcoal stove', 'Cooler', 'Wrapper', 'Kaftan',
  'Isiagu', 'Fila', 'Coral beads', 'Slippers', 'Braids', 'Barber', 'Tailor', 'Market', 'Balogun',
  'Computer Village', 'POS', 'Recharge card', 'Ajo', 'Landlord', 'Agent', 'Face-me-I-face-you',
  'Boarding school', 'School uniform', 'WAEC', 'JAMB', 'NYSC', 'Prefect', 'Assembly', 'Cutlass',
  'Talking drum', 'Afrobeats', 'Highlife', 'Masquerade', 'Naming ceremony', 'Traditional wedding',
  'Spraying money', 'Souvenir', 'Canopy', 'Plastic chair', 'MC', 'DJ', 'Village meeting', 'New yam festival',
  'Harmattan', 'Rainy season', 'Super Eagles', 'Viewing centre', 'Table tennis', 'Ayo', 'Whot', 'Ludo',
  'Suwe', 'Ten ten', 'Tortoise', 'Moonlight stories', 'Goat', 'Cockerel', 'Lizard', 'Agama', 'Camel',
  'Zuma Rock', 'Olumo Rock', 'Obudu', 'Yankari', 'River Niger', 'Canoe', 'Fishing net', 'Cocoa', 'Cassava'
] $$;

create or replace function public.start_impostor_round(p_room text, p_game text, p_players uuid[])
returns table (round_id uuid, speaking_order uuid[])
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  players uuid[];
  word_now text;
  last_two uuid[];
  picked uuid;
  chosen_order uuid[];
  new_id uuid;
begin
  if uid is null then
    raise exception 'not_signed_in';
  end if;
  -- Never in support rooms (CLAUDE.md, Never list): games only in play rooms.
  if not exists (select 1 from public.rooms where id = p_room and door = 'play') then
    raise exception 'not_a_play_room';
  end if;
  select array_agg(distinct p) into players from unnest(p_players) p;
  if players is null or not (uid = any (players)) then
    raise exception 'not_a_player';
  end if;
  if array_length(players, 1) < 3 or array_length(players, 1) > 6 then
    raise exception 'needs_3_to_6_players';
  end if;

  select array_agg(p order by random()) into chosen_order from unnest(players) p;

  perform public.sweep_impostor_rounds();

  -- A word this room hasn't had yet, while it keeps playing.
  select w into word_now from unnest(public.impostor_words()) w
  where not exists (select 1 from public.impostor_rounds r where r.room_id = p_room and r.word = w)
  order by random() limit 1;
  if word_now is null then
    select w into word_now from unnest(public.impostor_words()) w order by random() limit 1;
  end if;

  -- Anyone can be the impostor again, so the last one is never ruled out, but not three times running.
  select array_agg(x.impostor) into last_two
  from (select r.impostor from public.impostor_rounds r where r.room_id = p_room order by r.created_at desc limit 2) x;
  select p into picked from unnest(players) p
  where not (coalesce(array_length(last_two, 1), 0) = 2 and last_two[1] = last_two[2] and p = last_two[1])
  order by random() limit 1;

  insert into public.impostor_rounds (room_id, game_id, word, impostor, players, speaking_order, created_by)
  values (p_room, left(coalesce(p_game, ''), 64), word_now, picked, players, chosen_order, uid)
  returning id into new_id;

  return query select new_id, chosen_order;
end;
$$;

-- Everyone is done describing: voting opens now. Any player can say so; it can't be moved later, and
-- opening it early gives nothing away, because the answer still waits for everyone's vote.
create or replace function public.open_impostor_vote(p_round uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.impostor_rounds r
  set voting_from = now()
  where r.id = p_round and r.voting_from is null and auth.uid() = any (r.players)
    and now() < r.created_at + make_interval(secs => (select speak_seconds from public.impostor_timing()) * array_length(r.players, 1));
end;
$$;

create or replace function public.impostor_person_left(p_round uuid, p_person uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.impostor_rounds r where r.id = p_round and auth.uid() = any (r.players) and p_person = any (r.players)
  ) then
    raise exception 'not_a_player';
  end if;
  insert into public.impostor_gone (round_id, person, seen_by) values (p_round, p_person, auth.uid()) on conflict do nothing;
end;
$$;

-- Has everyone who is still here voted?
create or replace function public.impostor_all_voted(p_round uuid)
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select exists (select 1 from public.impostor_votes v where v.round_id = p_round)
    and not exists (
      select 1 from public.impostor_rounds r, unnest(r.players) as p(player)
      where r.id = p_round
        and not exists (select 1 from public.impostor_votes v where v.round_id = r.id and v.voter = p.player)
        and not exists (
          select 1 from public.impostor_gone g where g.round_id = r.id and g.person = p.player
          group by g.person having bool_or(g.seen_by = g.person) or count(distinct g.seen_by) >= 2
        )
    );
$$;

create or replace function public.cast_impostor_vote(p_round uuid, p_target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.impostor_rounds;
  t record;
  opens timestamptz;
begin
  select * into r from public.impostor_rounds where id = p_round;
  if r.id is null or not (auth.uid() = any (r.players)) then
    raise exception 'not_a_player';
  end if;
  if not (p_target = any (r.players)) or p_target = auth.uid() then
    raise exception 'invalid_vote';
  end if;
  select * into t from public.impostor_timing();
  opens := coalesce(r.voting_from, r.created_at + make_interval(secs => t.speak_seconds * array_length(r.players, 1)));
  -- Votes only while voting is open (a few seconds' grace for slow phones), and before the answer is out.
  if now() < opens - interval '5 seconds' then
    raise exception 'not_voting_yet';
  end if;
  if public.impostor_all_voted(p_round) or now() > opens + make_interval(secs => t.vote_seconds) then
    raise exception 'voting_closed';
  end if;
  insert into public.impostor_votes (round_id, voter, target)
  values (p_round, auth.uid(), p_target)
  on conflict (round_id, voter) do update set target = excluded.target;
end;
$$;

create or replace function public.impostor_result(p_round uuid)
returns table (ready boolean, impostor uuid, word text, target uuid, votes bigint, my_vote uuid)
language plpgsql
security definer
set search_path = ''
stable
as $$
declare
  r public.impostor_rounds;
  t record;
  over_at timestamptz;
begin
  select * into r from public.impostor_rounds where id = p_round;
  if r.id is null or auth.uid() is null then
    raise exception 'not_a_player';
  end if;
  select * into t from public.impostor_timing();
  over_at := coalesce(r.voting_from, r.created_at + make_interval(secs => t.speak_seconds * array_length(r.players, 1)))
    + make_interval(secs => t.vote_seconds);

  if not public.impostor_all_voted(p_round) and now() < over_at then
    return query select false, null::uuid, null::text, null::uuid, 0::bigint,
      (select v.target from public.impostor_votes v where v.round_id = p_round and v.voter = auth.uid());
    return;
  end if;

  return query
    select true, r.impostor, r.word, p.player, count(v.voter),
      (select v2.target from public.impostor_votes v2 where v2.round_id = p_round and v2.voter = auth.uid())
    from unnest(r.players) as p(player)
    left join public.impostor_votes v on v.round_id = p_round and v.target = p.player
    group by p.player;
end;
$$;

-- The word list and the check above stay on the server: a phone never needs them.
revoke all on function public.impostor_words() from public, anon, authenticated;
revoke all on function public.impostor_all_voted(uuid) from public, anon, authenticated;
revoke all on function public.open_impostor_vote(uuid) from public, anon;
revoke all on function public.impostor_person_left(uuid, uuid) from public, anon;
revoke all on function public.start_impostor_round(text, text, uuid[]) from public, anon;
revoke all on function public.cast_impostor_vote(uuid, uuid) from public, anon;
revoke all on function public.impostor_result(uuid) from public, anon;
grant execute on function public.open_impostor_vote(uuid) to authenticated;
grant execute on function public.impostor_person_left(uuid, uuid) to authenticated;
grant execute on function public.start_impostor_round(text, text, uuid[]) to authenticated;
grant execute on function public.cast_impostor_vote(uuid, uuid) to authenticated;
grant execute on function public.impostor_result(uuid) to authenticated;
