// What people ran into when they lived in the app for an evening: sessions you can go back to, set times
// with a host, asking again, invitations to rooms that emptied, and stricter names.
const { readFileSync } = require('fs');
const { join } = require('path');

module.exports = async ({ as, fails, check, assert, db }) => {
  const u = {};
  for (const name of ['mira', 'tola', 'dayo', 'femi']) {
    u[name] = (await db.query('select gen_random_uuid() as id')).rows[0].id;
    await db.query('insert into auth.users (id) values ($1)', [u[name]]);
    await db.query('insert into public.profiles (id, nickname) values ($1, $2)', [u[name], `sess_${name}`]);
    await db.query("insert into public.birth_dates (id, date_of_birth) values ($1, date '1990-01-01')", [u[name]]);
  }
  // Mira is a professional with a checked licence, so she can offer one-on-one straight away.
  await db.query('insert into public.hosts (user_id) values ($1)', [u.mira]);
  await db.query(
    `insert into public.host_profiles (user_id, kind, full_name, credential, issuing_body, intro, topics, languages, offers_one_on_one, session_minutes, online_until)
     values ($1, 'professional', 'Mira Bello', 'Psychologist', 'MDCN', 'Here to listen to you.', '{Stress}', '{English}', true, 30, now() + interval '4 hours')`,
    [u.mira],
  );
  const start = async (who) => {
    const id = (await as(who, 'select public.request_one_on_one($1) as id', [u.mira])).rows[0].id;
    const room = (await as(u.mira, 'select public.respond_one_on_one($1, true) as r', [id])).rows[0].r;
    return { id, room };
  };
  const sync = async (room, here) => (await db.query('select * from public.sync_one_on_one($1, $2)', [room, here])).rows[0];
  const open = async (who) => (await as(who, 'select * from public.my_open_session()')).rows[0] ?? null;
  const shift = (id, set) => db.query(`update public.one_on_one_requests set ${set} where id = $1`, [id]);
  let s;

  await check('a dropped call stops the clock, and coming back starts it where it was', async () => {
    s = await start(u.tola);
    await sync(s.room, 2);
    await shift(s.id, "ends_at = now() + interval '10 minutes'");
    let c = await sync(s.room, 1);
    assert.strictEqual(c.paused, true);
    assert(Math.abs(c.seconds_left - 600) < 5);
    // Four minutes go by with one of them gone.
    await shift(s.id, "ends_at = ends_at - interval '4 minutes', paused_at = paused_at - interval '4 minutes'");
    assert.strictEqual((await sync(s.room, 1)).open, true);
    c = await sync(s.room, 2);
    assert.strictEqual(c.paused, false);
    assert(Math.abs(c.seconds_left - 600) < 5, `${c.seconds_left}`);
  });

  await check('both can go back in while it is open, and nobody else hears of it', async () => {
    assert.strictEqual((await open(u.tola)).room_id, s.room);
    assert.strictEqual((await open(u.tola)).nickname, 'sess_mira');
    assert.strictEqual((await open(u.mira)).i_host, true);
    assert.strictEqual(await open(u.dayo), null);
    await fails(as(u.tola, 'select * from public.sync_one_on_one($1, 2)', [s.room]), 'permission denied');
  });

  await check('only the host adds time, ten minutes at a time, up to an hour', async () => {
    await fails(as(u.tola, 'select public.add_session_time($1)', [s.room]), 'ended');
    for (let i = 0; i < 6; i++) await as(u.mira, 'select public.add_session_time($1)', [s.room]);
    await fails(as(u.mira, 'select public.add_session_time($1)', [s.room]), 'most_added');
    assert(Math.abs((await sync(s.room, 2)).seconds_left - 4200) < 5);
  });

  await check('when the time is up there is a minute for goodbyes, then it closes', async () => {
    await shift(s.id, "ends_at = now() - interval '30 seconds'");
    let c = await sync(s.room, 2);
    assert.strictEqual(c.open, true);
    assert(c.seconds_left < 0);
    // Leaving during the goodbye doesn't keep a finished session alive.
    await sync(s.room, 1);
    await shift(s.id, "ends_at = ends_at - interval '1 minute', paused_at = paused_at - interval '1 minute'");
    c = await sync(s.room, 1);
    assert.strictEqual(c.open, false);
    assert.strictEqual(await open(u.tola), null);
  });

  await check('a session where someone may be in danger is never closed by the clock; a mistake takes it back', async () => {
    const d = await start(u.tola);
    await shift(d.id, "ends_at = now() - interval '20 minutes'");
    const alert = (await db.query('insert into public.danger_alerts (presser_id, at_risk_id, room_id) values ($1, $2, $3) returning id', [u.mira, u.tola, d.room])).rows[0].id;
    let c = await sync(d.room, 2);
    assert.strictEqual(c.danger, true);
    assert.strictEqual(c.open, true);
    await db.query('update public.danger_alerts set mistake_at = now() where id = $1', [alert]);
    c = await sync(d.room, 2);
    assert.strictEqual(c.open, false);
  });

  await check('blocking someone takes away the way back to a session with them', async () => {
    const d = await start(u.dayo);
    await sync(d.room, 1);
    assert(await open(u.dayo));
    await as(u.dayo, "insert into public.blocks (blocker_id, blocked_id, blocked_nickname) values ($1, $2, 'sess_mira')", [u.dayo, u.mira]);
    assert.strictEqual(await open(u.dayo), null);
    assert.strictEqual(await open(u.mira), null);
    await db.query('delete from public.blocks where blocker_id = $1', [u.dayo]);
  });

  await check('requests that came to nothing never lock anyone out; sessions do, and say for how long', async () => {
    for (let i = 0; i < 8; i++) {
      const id = (await as(u.femi, 'select public.request_one_on_one($1) as id', [u.mira])).rows[0].id;
      await as(u.femi, 'select public.cancel_one_on_one($1)', [id]);
    }
    for (let i = 0; i < 5; i++) await start(u.femi);
    await fails(as(u.femi, 'select public.request_one_on_one($1)', [u.mira]), 'too_many 3');
    await db.query("update public.one_on_one_requests set responded_at = responded_at - interval '61 minutes' where user_id = $1", [u.femi]);
    await start(u.femi);
  });

  const at = async (words) => (await db.query(`select date_trunc('minute', now()) + interval '${words}' as t`)).rows[0].t;
  let slot;
  await check('a host sets times: support rooms everyone sees, and one-on-ones one person can book', async () => {
    await as(u.mira, "select public.add_host_time('room', $1)", [await at('5 hours')]);
    slot = (await as(u.mira, "select public.add_host_time('session', $1) as id", [await at('1 day')])).rows[0].id;
    await fails(as(u.mira, "select public.add_host_time('session', $1)", [await at('1 day')]), 'already_set');
    await fails(as(u.mira, "select public.add_host_time('room', $1)", [await at('-1 hour')]), 'bad_time');
    await fails(as(u.tola, "select public.add_host_time('room', $1)", [await at('6 hours')]), 'not_host');
    const next = (await as(u.tola, 'select * from public.next_support_rooms()')).rows;
    assert.deepStrictEqual(next.map((n) => n.nickname), ['sess_mira']);
    assert.strictEqual((await as(u.tola, 'select * from public.host_free_times($1)', [u.mira])).rows.length, 1);
    await fails(as(u.tola, 'select * from public.host_times'), 'permission denied');
  });

  await check('two people never get the same time, and it frees up when someone cancels', async () => {
    await as(u.tola, 'select public.book_host_time($1)', [slot]);
    await fails(as(u.dayo, 'select public.book_host_time($1)', [slot]), 'not_available');
    assert.strictEqual((await as(u.dayo, 'select * from public.host_free_times($1)', [u.mira])).rows.length, 0);
    assert.strictEqual((await as(u.tola, 'select * from public.my_booked_times()')).rows[0].nickname, 'Mira Bello');
    assert.strictEqual((await as(u.mira, 'select * from public.my_host_times()')).rows.find((t) => t.id === slot).nickname, 'sess_tola');
    assert.strictEqual((await as(u.dayo, 'select public.cancel_host_time($1) as r', [slot])).rows[0].r, null);
    await as(u.tola, 'select public.cancel_host_time($1)', [slot]);
    await as(u.dayo, 'select public.book_host_time($1)', [slot]);
  });

  await check('a booked time opens 5 minutes before, in one room for the two of them', async () => {
    await fails(as(u.dayo, 'select public.open_booked_time($1)', [slot]), 'not_yet');
    await db.query("update public.host_times set starts_at = now() + interval '4 minutes' where id = $1", [slot]);
    const a = (await as(u.dayo, 'select public.open_booked_time($1) as r', [slot])).rows[0].r;
    const b = (await as(u.mira, 'select public.open_booked_time($1) as r', [slot])).rows[0].r;
    assert.strictEqual(a, b);
    await fails(as(u.tola, 'select public.open_booked_time($1)', [slot]), 'not_available');
  });

  await check('an invitation goes away when the room empties, and comes back if someone returns', async () => {
    await db.query(
      "insert into public.rooms (id, door, kind, title, capacity, status, livekit_room_name, custom, created_by) values ('emptying', 'talk', 'peer', 'Late talk', 6, 'open', 'circles-emptying', true, $1)",
      [u.tola],
    );
    await db.query("insert into public.invitations (from_user, to_user, room_id) values ($1, $2, 'emptying')", [u.tola, u.dayo]);
    const seen = async () => (await as(u.dayo, 'select * from public.my_invitations()')).rows.filter((i) => i.room_id === 'emptying').length;
    assert.strictEqual(await seen(), 1);
    await db.query("update public.rooms set emptied_at = now() where id = 'emptying'");
    assert.strictEqual(await seen(), 0);
    await db.query("update public.rooms set emptied_at = null where id = 'emptying'");
    assert.strictEqual(await seen(), 1);
  });

  await check('"Tell me when someone is here" is private', async () => {
    await as(u.tola, "select public.tell_me_when_someone_is_here('talk')");
    await as(u.tola, "select public.tell_me_when_someone_is_here('talk')");
    await fails(as(u.dayo, 'select * from public.people_notify'), 'permission denied');
    assert.strictEqual((await db.query('select count(*)::int as n from public.people_notify where user_id = $1', [u.tola])).rows[0].n, 1);
  });

  await check('names: the database and the app agree', async () => {
    const cases = JSON.parse(readFileSync(join(__dirname, '..', 'name-cases.json'), 'utf8'));
    for (const n of cases.ok) {
      // Someone in an earlier check may have the name already; that's another matter.
      await db.query('update public.profiles set nickname = $1 where id = $2', [n, u.femi]).catch((e) => assert(!e.message.includes('reserved_nickname'), n));
    }
    for (const n of [...cases.reserved, ...cases.rude]) {
      try {
        await db.query('update public.profiles set nickname = $1 where id = $2', [n, u.femi]);
      } catch (e) {
        assert(e.message.includes('reserved_nickname'), e.message);
        continue;
      }
      assert.fail(`"${n}" was let in`);
    }
  });

  await check('a nickname changes once a week, however it is asked for', async () => {
    await as(u.tola, "select public.set_nickname('Tola_New')");
    await fails(as(u.tola, "select public.set_nickname('Tola_Newer')"), 'too_soon');
  });
};
