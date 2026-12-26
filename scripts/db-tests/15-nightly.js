// The nightly hour: one set time every night, owned by nobody, any number of reminders, and as many rooms
// as it takes without leaving anyone on their own.
module.exports = async ({ as, fails, check, assert, db }) => {
  const people = [];
  for (let i = 0; i < 20; i++) {
    const id = (await db.query('select gen_random_uuid() as id')).rows[0].id;
    await db.query('insert into auth.users (id) values ($1)', [id]);
    people.push(id);
  }
  const [ada, bayo, kid] = people;
  await db.query("insert into public.birth_dates (id, date_of_birth) values ($1, (current_date - interval '15 years')::date)", [kid]);
  const group = (await as(ada, 'select * from public.nightly_hour()')).rows[0];
  const nights = async (who) =>
    (await as(who, "select * from public.upcoming_rooms(now() + interval '8 days')")).rows.filter((r) => r.group_id === group.group_id);

  await check('there is one nightly hour, at 9 pm in Lagos, on every night', async () => {
    assert.deepStrictEqual([String(group.start_time).slice(0, 5), group.time_zone], ['21:00', 'Africa/Lagos']);
    const list = await nights(ada);
    assert(list.length >= 7);
    const { rows } = await db.query("select distinct to_char(starts_at at time zone 'Africa/Lagos', 'HH24:MI') as t from public.scheduled_rooms where group_id = $1", [group.group_id]);
    assert.deepStrictEqual(rows, [{ t: '21:00' }]);
    await fails(db.query("insert into public.groups (name, door, days, start_time, nightly, created_by) values ('Another', 'talk', '{1}', '20:00', true, $1)", [ada]), 'groups_one_nightly');
    await fails(db.query("insert into public.groups (name, door, days, start_time) values ('Nobody’s', 'talk', '{1}', '20:00')"), 'groups_have_a_starter');
  });

  await check('anyone can have its reminder, without a limit and before the age question, but nobody known to be under 18', async () => {
    for (const p of people) if (p !== kid) await as(p, 'select public.remind_nightly(true)');
    await fails(as(kid, 'select public.remind_nightly(true)'), 'adults_only');
    const list = await nights(ada);
    assert(list.every((r) => r.regular && r.going === people.length - 1 && r.host_nickname === null && !r.mine));
    await as(bayo, 'select public.remind_nightly(false)');
    assert((await nights(bayo)).every((r) => !r.regular));
  });

  await check('only the server can move it or pick its rooms', async () => {
    await fails(as(ada, "select public.set_nightly_hour('20:00')"), 'permission denied');
    await fails(as(ada, 'select public.end_group($1)', [group.group_id]).then(async () => {
      if ((await db.query('select ended_at from public.groups where id = $1', [group.group_id])).rows[0].ended_at === null) throw new Error('still on');
    }), 'still on');
    await fails(as(ada, "select public.nightly_room(gen_random_uuid(), auth.uid(), '{}', '{}', '{}')"), 'permission denied');
    await fails(as(ada, 'select * from public.nightly_seats'), 'permission denied');
  });

  const tonight = (await nights(ada))[0].id;
  // Who is where, as the voice server would say it once everyone has connected.
  let here = {};
  const goIn = async (who, { avoid = [], removed = [], seen = here } = {}) => {
    const { rows } = await db.query('select public.nightly_room($1, $2, $3, $4, $5) as id', [tonight, who, JSON.stringify(seen), avoid, removed]);
    const room = rows[0].id;
    for (const k of Object.keys(here)) here[k] = here[k].filter((p) => p !== who);
    (here[room] ??= []).push(who);
    return room;
  };
  const settled = () => db.query("update public.nightly_seats set at = at - interval '1 minute'");

  await check('a rush fills one room before the next one opens', async () => {
    // Nobody shows up in the voice server yet: only the held seats keep the count.
    const rooms = [];
    for (const p of people.slice(0, 9)) rooms.push(await goIn(p, { seen: {} }));
    assert.strictEqual(new Set(rooms.slice(0, 8)).size, 1);
    assert.notStrictEqual(rooms[8], rooms[0]);
    const { rows } = await db.query('select capacity, custom, private, created_by, door from public.rooms where id = $1', [rooms[0]]);
    assert.deepStrictEqual(rows[0], { capacity: 8, custom: true, private: false, created_by: null, door: 'talk' });
  });

  await check('someone waiting alone gets the next person, even when another room is fuller', async () => {
    await settled();
    const [first, second] = Object.keys(here);
    here[first] = here[first].slice(0, 5);
    assert.strictEqual(await goIn(people[10]), second);
    // Nobody alone now: the fullest one with a seat.
    await settled();
    assert.strictEqual(await goIn(people[11]), first);
  });

  await check('going back in is to the same people', async () => {
    await settled();
    const [first, second] = Object.keys(here);
    const p = people[10];
    here[second] = [people[8]];
    here[first] = [people[0]];
    assert.strictEqual(await goIn(p), second);
  });

  await check('blocked people and rooms you were removed from are never picked', async () => {
    await settled();
    const [first, second] = Object.keys(here);
    here[first] = people.slice(0, 3);
    here[second] = [people[8], people[10]];
    assert.strictEqual(await goIn(people[12], { avoid: [people[1]] }), second);
    await settled();
    assert.strictEqual(await goIn(people[13], { removed: [first] }), second);
    await settled();
    const fresh = await goIn(people[14], { avoid: [people[1]], removed: [second] });
    assert(fresh !== first && fresh !== second);
  });

  await check('who sat where is forgotten after three hours', async () => {
    const seats = async () => (await db.query('select count(*)::int as n from public.nightly_seats')).rows[0].n;
    await as(ada, 'select * from public.nightly_hour()');
    assert((await seats()) > 0);
    await db.query("update public.nightly_seats set at = now() - interval '181 minutes'");
    await as(ada, 'select * from public.nightly_hour()');
    assert.strictEqual(await seats(), 0);
  });

  await check('a new time moves every night that has not begun, and it can be stopped and started again', async () => {
    await db.query("select public.set_nightly_hour('20:30')");
    const times = async () =>
      (await nights(ada)).filter((r) => r.id !== tonight).map((r) => new Date(r.starts_at).toISOString().slice(11, 16));
    const moved = await times();
    assert(moved.length >= 6 && moved.every((t) => t === '19:30'), moved.join());
    await fails(db.query("select public.set_nightly_hour('20:30', 'Not/AZone')"), 'unknown time zone');
    await db.query('select public.set_nightly_hour(null)');
    assert.strictEqual((await nights(ada)).length, 0);
    assert.strictEqual((await as(ada, 'select * from public.nightly_hour()')).rows.length, 0);
    await db.query("select public.set_nightly_hour('21:00')");
    assert((await nights(ada)).length >= 7);
  });
};
