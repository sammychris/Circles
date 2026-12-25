// Private messages: friends any time, anyone else only through the room server, never past a block, and
// nothing in the answers that says who saved, blocked or left whom.
module.exports = async ({ as, fails, check, assert, db }) => {
  const u = {};
  for (const name of ['ada', 'bayo', 'chi', 'dami', 'efe', 'kid', 'boss']) {
    u[name] = (await db.query('select gen_random_uuid() as id')).rows[0].id;
    await db.query('insert into auth.users (id) values ($1)', [u[name]]);
    await db.query('insert into public.profiles (id, nickname) values ($1, $2)', [u[name], `Pm_${name}`]);
    await db.query("insert into public.birth_dates (id, date_of_birth) values ($1, $2)", [u[name], name === 'kid' ? new Date(Date.now() - 15 * 365 * 864e5).toISOString().slice(0, 10) : '1990-01-01']);
  }
  const key = async () => (await db.query('select gen_random_uuid() as id')).rows[0].id;
  const save = (a, b) => as(a, 'insert into public.saves (saver_id, saved_id) values ($1, $2) on conflict do nothing', [a, b]);
  const unsave = (a, b) => as(a, 'delete from public.saves where saver_id = $1 and saved_id = $2', [a, b]);
  const friends = async (a, b) => (await save(a, b), await save(b, a));
  const send = async (a, b, text = 'hello', k) => (await as(a, 'select public.send_private_message($1, $2, $3) as m', [b, text, k ?? (await key())])).rows[0].m;
  // As the room server does, once it has seen both in the room.
  const inRoom = async (a, b, text = 'hello', k) => (await db.query('select public.send_room_message($1, $2, $3, $4) as m', [a, b, text, k ?? (await key())])).rows[0].m;
  const read = async (a, b, open = false, after = null, before = null) =>
    (await as(a, 'select public.private_chat($1, $2, $3, $4) as c', [b, after, before, open])).rows[0].c;
  const chats = async (a) => (await as(a, 'select * from public.my_private_chats()')).rows;
  const texts = (c) => c.messages.map((m) => m.text);
  // Time passes for one chat, so the pace limits start again.
  const later = (mins) => db.query(`update public.private_messages set created_at = created_at - interval '${mins} minutes'`);
  await friends(u.ada, u.bayo);

  await check('friends can write, and both read the same', async () => {
    await send(u.ada, u.bayo, 'How far?');
    await send(u.bayo, u.ada, 'I dey 😄');
    assert.deepStrictEqual(texts(await read(u.ada, u.bayo)), ['How far?', 'I dey 😄']);
    const b = await read(u.bayo, u.ada);
    assert.deepStrictEqual(b.messages.map((m) => m.mine), [false, true]);
    assert.strictEqual(b.friend, true);
  });

  await check('going round the app: nothing can be read, written, changed or deleted directly', async () => {
    for (const t of ['private_chats', 'private_messages', 'report_messages'])
      for (const sql of [`select * from public.${t}`, `delete from public.${t}`]) await fails(as(u.ada, sql), 'permission denied');
    await fails(as(u.ada, 'update public.private_messages set body = $1', ['x']), 'permission denied');
    await fails(as(u.ada, 'insert into public.private_messages (low_id, high_id, from_id, no, rev, body, key) values ($1, $2, $3, 9, 9, $4, gen_random_uuid())', [u.ada, u.chi, u.ada, 'x']), 'permission denied');
  });

  await check('going round the app: a stranger is refused, and so is everything only the room server may do', async () => {
    await fails(send(u.chi, u.ada), 'closed');
    await fails(as(u.chi, 'select public.send_room_message($1, $2, $3, gen_random_uuid())', [u.chi, u.ada, 'hi']), 'permission denied');
    await fails(as(u.chi, 'select public.put_private_message($1, $2, $3, gen_random_uuid(), true)', [u.chi, u.ada, 'hi']), 'permission denied');
    await fails(as(u.chi, 'select public.private_alert_due($1, $2)', [u.chi, u.ada]), 'permission denied');
    for (const f of ['are_friends', 'either_blocked', 'i_blocked']) await fails(as(u.chi, `select public.${f}($1, $2)`, [u.ada, u.bayo]), 'permission denied');
    await fails(as(u.chi, 'select public.is_adult($1)', [u.ada]), 'permission denied');
    // Nobody signed in at all.
    await fails(as('', 'select * from public.my_private_chats()'), 'not_signed_in');
    await fails(as('', 'select public.send_private_message($1, $2, gen_random_uuid())', [u.ada, 'x']), 'not_signed_in');
  });

  await check("somebody else's chat can't be read, taken back or reported", async () => {
    assert.deepStrictEqual((await read(u.chi, u.ada)).messages, []);
    const { id } = (await read(u.ada, u.bayo)).messages[0];
    await as(u.bayo, 'select public.take_back_private_message($1)', [id]);
    await as(u.chi, 'select public.take_back_private_message($1)', [id]);
    assert.strictEqual(texts(await read(u.ada, u.bayo))[0], 'How far?');
    await fails(as(u.chi, "select public.report_private_messages($1, $2, 'hate', '')", [u.ada, id]), 'not_found');
  });

  await check('every reason about the other person is the same answer, so nobody learns who saved whom', async () => {
    // Chi saved Ada, Ada didn't save her. Ada saved Dami, Dami didn't save her. Efe: nobody saved anybody.
    await save(u.chi, u.ada);
    await save(u.ada, u.dami);
    const said = [];
    const ghost = await key();
    for (const [a, b] of [[u.chi, u.ada], [u.ada, u.chi], [u.ada, u.dami], [u.dami, u.ada], [u.efe, u.ada], [u.efe, ghost], [u.efe, u.efe], [u.efe, u.kid]])
      said.push(await send(a, b).then(() => 'sent', (e) => e.message));
    assert.deepStrictEqual([...new Set(said)], ['closed']);
    // Reading says nothing either.
    const seen = [];
    for (const [a, b] of [[u.chi, u.ada], [u.ada, u.dami], [u.dami, u.ada], [u.efe, u.ada], [u.efe, ghost]]) seen.push(JSON.stringify(await read(a, b)));
    assert.strictEqual(new Set(seen).size, 1);
    assert.deepStrictEqual(await chats(u.dami), []);
  });

  await check('un-saving closes the chat both ways, and saving again opens it again', async () => {
    await unsave(u.bayo, u.ada);
    await fails(send(u.ada, u.bayo), 'closed');
    await fails(send(u.bayo, u.ada), 'closed');
    assert.strictEqual((await read(u.ada, u.bayo)).friend, false);
    assert((await chats(u.ada)).every((c) => !c.friend));
    await save(u.bayo, u.ada);
    assert.strictEqual((await read(u.ada, u.bayo)).messages.length, 2);
    await send(u.ada, u.bayo, 'back');
  });

  await check('two strangers in one room can write; once the room server stops vouching, they cannot', async () => {
    await inRoom(u.efe, u.chi, 'I liked what you said');
    const row = (await chats(u.chi)).find((c) => c.person_id === u.efe);
    assert.deepStrictEqual([row.friend, row.unread, row.last_text], [false, 1, 'I liked what you said']);
    await inRoom(u.chi, u.efe, 'Thank you');
    await fails(send(u.efe, u.chi), 'closed');
    // Nothing kept says there was a room, or which kind.
    const { rows } = await db.query("select column_name from information_schema.columns where table_name in ('private_chats', 'private_messages') and column_name ~ 'room|door|support'");
    assert.deepStrictEqual(rows, []);
    // Half a day later it isn't in anyone's list, but can still be reported.
    await db.query("update public.private_chats set updated_at = now() - interval '13 hours' where low_id in ($1, $2) and high_id in ($1, $2)", [u.efe, u.chi]);
    assert.deepStrictEqual((await read(u.chi, u.efe)).messages, []);
    assert(!(await chats(u.chi)).some((c) => c.person_id === u.efe));
    assert((await as(u.chi, 'select * from public.closed_private_chats()')).rows.some((c) => c.person_id === u.efe));
  });

  await check('turning off messages from people in the room stops them, but not friends', async () => {
    await as(u.dami, 'select public.set_message_prefs(true, false)');
    await fails(inRoom(u.efe, u.dami), 'closed');
    await friends(u.dami, u.bayo);
    await send(u.bayo, u.dami, 'friends still can');
    // The other switches stay as they were.
    const p = (await as(u.dami, 'select * from public.notification_prefs')).rows[0];
    assert.deepStrictEqual([p.invitations, p.host_requests, p.messages, p.room_messages], [true, true, true, false]);
    await as(u.dami, 'select public.set_message_prefs(true, true)');
  });

  await check('nobody under 18 can write or be written to', async () => {
    await friends(u.kid, u.efe);
    await fails(send(u.kid, u.efe), 'adults_only');
    await fails(send(u.efe, u.kid), 'closed');
    await fails(inRoom(u.efe, u.kid), 'closed');
  });

  await check('a paused account can neither write nor read', async () => {
    await friends(u.efe, u.bayo);
    await send(u.efe, u.bayo, 'before');
    await db.query("insert into public.bans (user_id) values ($1)", [u.efe]);
    await fails(send(u.efe, u.bayo), 'paused');
    await fails(read(u.efe, u.bayo), 'paused');
    assert.deepStrictEqual(await chats(u.efe), []);
    await db.query('delete from public.bans where user_id = $1', [u.efe]);
  });

  await check('trying again after a lost answer never sends twice', async () => {
    const k = await key();
    const one = await send(u.efe, u.bayo, 'once', k);
    const two = await send(u.efe, u.bayo, 'once', k);
    assert.strictEqual(one.id, two.id);
    assert.strictEqual(texts(await read(u.bayo, u.efe)).filter((t) => t === 'once').length, 1);
    // The same key can't be used to slip into another chat.
    await fails(send(u.efe, u.kid, 'once', k), 'closed');
    // Un-saved before trying again: it had gone, so it still says so.
    await unsave(u.bayo, u.efe);
    assert.strictEqual((await send(u.efe, u.bayo, 'once', k)).id, one.id);
    await save(u.bayo, u.efe);
    // The phone recognises its own by the key; the other side never gets it.
    assert((await read(u.efe, u.bayo)).messages.some((m) => m.key === k));
    assert((await read(u.bayo, u.efe)).messages.filter((m) => !m.mine).every((m) => m.key === null));
  });

  await check('hidden characters, long gaps and long texts are cleaned; empty ones refused', async () => {
    await later(1);
    await send(u.ada, u.bayo, '  a\u202Eb\u200B\u0007c\n\n\n\n\nd  ');
    await send(u.ada, u.bayo, 'é😄'.repeat(400));
    const t = texts(await read(u.bayo, u.ada)).slice(-2);
    assert.strictEqual(t[0], 'abc\n\nd');
    assert.strictEqual(Array.from(t[1]).length, 500);
    await fails(send(u.ada, u.bayo, ' \u200B\n '), 'empty');
    await fails(as(u.ada, 'select public.send_private_message($1, null, gen_random_uuid())', [u.bayo]), 'empty');
    await fails(as(u.ada, 'select public.send_private_message($1, $2, null)', [u.bayo, 'x']), 'empty');
  });

  await check('far too many: 5 in 10 seconds, 20 in a row to a friend with no answer, 5 to anyone else, 100 an hour', async () => {
    await later(1);
    await send(u.bayo, u.ada, 'answer');
    const flood = async (n, how) => {
      const out = [];
      for (let i = 0; i < n; i++) out.push(await how(i).then(() => 'sent', (e) => e.message));
      return out;
    };
    const fast = await flood(12, (i) => send(u.ada, u.bayo, `m${i}`));
    assert.deepStrictEqual([fast.filter((x) => x === 'sent').length, fast[5], fast[11]], [5, 'too_fast', 'too_fast']);
    for (let i = 0; i < 3; i++) (await later(1), await flood(5, () => send(u.ada, u.bayo)));
    await later(1);
    await fails(send(u.ada, u.bayo), 'wait_for_answer');
    await send(u.bayo, u.ada, 'sorry, was out');
    await send(u.ada, u.bayo, 'no wahala');
    // Someone in a room who isn't a friend.
    await later(1);
    const room = await flood(5, () => inRoom(u.dami, u.chi));
    await later(1);
    assert.deepStrictEqual([...new Set(room)], ['sent']);
    await fails(inRoom(u.dami, u.chi), 'wait_for_answer');
    // An hour's worth, spread out so the pace is fine.
    await db.query(`insert into public.private_messages (low_id, high_id, from_id, no, rev, body, key, created_at)
      select low_id, high_id, $1, 1000 + g, 0, 'x', gen_random_uuid(), now() - interval '30 minutes' from public.private_chats, generate_series(1, 100) g
      where low_id = least($1::uuid, $2::uuid) and high_id = greatest($1::uuid, $2::uuid)`, [u.bayo, u.ada]);
    await fails(send(u.bayo, u.ada), 'too_many');
    await db.query('delete from public.private_messages where no > 1000');
  });

  await check('going from room to room writing to everyone stops at 10 people an hour', async () => {
    const spam = u.boss;
    let sent = 0;
    let last = '';
    for (let i = 0; i < 12; i++) {
      const id = await key();
      await db.query('insert into auth.users (id) values ($1)', [id]);
      await db.query("insert into public.birth_dates (id, date_of_birth) values ($1, '1990-01-01')", [id]);
      await later(1);
      await inRoom(spam, id, 'Buy my course').then(() => (sent += 1), (e) => (last = e.message));
    }
    assert.deepStrictEqual([sent, last], [10, 'too_many']);
  });

  await check('a phone asks only for what changed, and a message taken back is gone from both', async () => {
    const before = await read(u.bayo, u.ada);
    assert.deepStrictEqual((await read(u.bayo, u.ada, false, before.rev)).messages, []);
    await later(1);
    const m = await send(u.ada, u.bayo, 'oops, wrong person');
    const news = await read(u.bayo, u.ada, false, before.rev);
    assert.deepStrictEqual(texts(news), ['oops, wrong person']);
    await as(u.ada, 'select public.take_back_private_message($1)', [m.id]);
    const gone = await read(u.bayo, u.ada, false, news.rev);
    assert.deepStrictEqual(gone.messages.map((x) => [x.id, x.text]), [[m.id, null]]);
    assert(!JSON.stringify(await read(u.bayo, u.ada)).includes('oops'));
    assert.strictEqual((await chats(u.bayo)).find((c) => c.person_id === u.ada).last_text, null);
  });

  await check('earlier messages come 50 at a time', async () => {
    await db.query(`update public.private_chats set rev = 5000 where low_id = least($1::uuid, $2::uuid) and high_id = greatest($1::uuid, $2::uuid)`, [u.dami, u.bayo]);
    await db.query(`insert into public.private_messages (low_id, high_id, from_id, no, rev, body, key, created_at)
      select least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid), $1, 100 + g, 100 + g, 'n' || g, gen_random_uuid(), now() - interval '2 days' + g * interval '1 second' from generate_series(1, 120) g`, [u.dami, u.bayo]);
    const p1 = await read(u.bayo, u.dami);
    const p2 = await read(u.bayo, u.dami, false, null, p1.messages[0].no);
    const p3 = await read(u.bayo, u.dami, false, null, p2.messages[0].no);
    assert.deepStrictEqual([p1.messages.length, p1.more, p1.messages[49].text, p2.messages.length, p2.messages[49].text, p3.more], [50, true, 'n120', 50, 'n70', false]);
  });

  await check('unread counts what they wrote until you open it, and the other side is told nothing', async () => {
    await later(1);
    await send(u.efe, u.bayo, 'one');
    await send(u.efe, u.bayo, 'two');
    const n = async () => (await chats(u.bayo)).find((c) => c.person_id === u.efe).unread;
    assert((await n()) >= 2);
    const was = JSON.stringify(await read(u.efe, u.bayo));
    await read(u.bayo, u.efe, true);
    assert.strictEqual(await n(), 0);
    assert.strictEqual(JSON.stringify(await read(u.efe, u.bayo)), was);
    assert.deepStrictEqual(Object.keys((await chats(u.efe))[0]), ['person_id', 'nickname', 'friend', 'last_text', 'last_mine', 'last_at', 'unread']);
  });

  await check("a friend's phone rings once, not while they're looking, and never for someone in a room", async () => {
    const due = async (a, b) => (await db.query('select public.private_alert_due($1, $2) as d', [a, b])).rows[0].d;
    await later(1);
    await db.query("update public.private_chats set low_here_at = now() - interval '1 hour', high_here_at = now() - interval '1 hour', low_alerted_at = null, high_alerted_at = null");
    assert.strictEqual(await due(u.efe, u.bayo), false, 'nothing new');
    await send(u.efe, u.bayo, 'three');
    assert.strictEqual(await due(u.efe, u.bayo), true);
    await send(u.efe, u.bayo, 'four');
    assert.strictEqual(await due(u.efe, u.bayo), false, 'already rang');
    await read(u.bayo, u.efe, true);
    await send(u.efe, u.bayo, 'five');
    assert.strictEqual(await due(u.efe, u.bayo), false, 'looking at it');
    await inRoom(u.chi, u.dami, 'psst');
    assert.strictEqual(await due(u.chi, u.dami), false, 'not friends');
  });

  await check('a report carries the messages themselves, from the database, even after a take-back and a block', async () => {
    await later(1);
    await send(u.bayo, u.efe, 'leave me alone');
    const bad = await send(u.efe, u.bayo, 'something cruel');
    await as(u.efe, 'select public.take_back_private_message($1)', [bad.id]);
    await as(u.bayo, 'insert into public.blocks (blocker_id, blocked_id) values ($1, $2)', [u.bayo, u.efe]);
    const r = (await as(u.bayo, "select public.report_private_messages($1, $2, 'hate', 'see this') as r", [u.efe, bad.id])).rows[0].r;
    assert.strictEqual(r, 'sent');
    const rep = (await db.query('select * from public.reports where reporter_id = $1 and reported_user_id = $2', [u.bayo, u.efe])).rows;
    assert.strictEqual(rep.length, 1);
    assert(rep[0].evidence.includes('something cruel') && rep[0].reported_nickname === 'Pm_efe' && rep[0].details === 'see this');
    const copies = (await db.query('select * from public.report_messages where report_id = $1 order by sent_at', [rep[0].id])).rows;
    assert.deepStrictEqual(copies.filter((c) => c.reported).map((c) => [c.body, c.taken_back, c.from_nickname, c.by_reporter]), [['something cruel', true, 'Pm_efe', false]]);
    // The one who reports is never named in it.
    assert(copies.every((c) => c.from_nickname !== 'Pm_bayo'));
    assert(copies.length > 1 && copies.length <= 16);
    // The one reported can't see any of it, and their own message can't be put in as evidence against them by id.
    await fails(as(u.efe, 'select * from public.report_messages'), 'permission denied');
    // A second report of the same person joins the first.
    assert.strictEqual((await as(u.bayo, "select public.report_private_messages($1, null, 'threats', '') as r", [u.efe])).rows[0].r, 'merged');
  });

  await check('a block closes the chat; whoever was blocked sees exactly what an un-save would show', async () => {
    await fails(send(u.efe, u.bayo), 'closed');
    await fails(send(u.bayo, u.efe), 'closed');
    await fails(inRoom(u.efe, u.bayo), 'closed');
    await fails(inRoom(u.bayo, u.efe), 'closed');
    const mine = await read(u.bayo, u.efe, true);
    assert.deepStrictEqual([mine.friend, mine.messages], [false, []]);
    assert(!(await chats(u.bayo)).some((x) => x.person_id === u.efe));
    // Dami un-saves Bayo; Bayo blocked Efe. Bayo's and Efe's views have the same shape.
    await unsave(u.dami, u.bayo);
    await db.query('update public.private_chats set updated_at = now()');
    const shape = async (a, b) => {
      const c = await read(a, b);
      const row = (await chats(a)).find((x) => x.person_id === b);
      return [c.friend, c.rev > 0, c.messages.length > 0, row?.friend, (await as(a, 'select * from public.closed_private_chats()')).rows.some((x) => x.person_id === b)];
    };
    assert.deepStrictEqual(await shape(u.efe, u.bayo), await shape(u.bayo, u.dami));
    // The blocked one saves again by hand, going round the app: still closed.
    await save(u.efe, u.bayo);
    await save(u.bayo, u.efe);
    await fails(send(u.efe, u.bayo), 'closed');
    await as(u.bayo, 'delete from public.blocks where blocker_id = $1', [u.bayo]);
    await later(1);
    await send(u.efe, u.bayo, 'a new start');
    assert.deepStrictEqual(texts(await read(u.bayo, u.efe)), ['a new start']);
  });

  await check('two who are not friends and meet again half a day later start afresh', async () => {
    await later(5);
    await inRoom(u.chi, u.boss, 'last week');
    await db.query("update public.private_chats set updated_at = now() - interval '13 hours' where low_id = least($1::uuid, $2::uuid) and high_id = greatest($1::uuid, $2::uuid)", [u.chi, u.boss]);
    await inRoom(u.chi, u.boss, 'today');
    assert.deepStrictEqual(texts(await read(u.boss, u.chi)), ['today']);
  });

  await check('after 30 days messages are deleted, but what was reported stays with the report', async () => {
    const n = async (t) => Number((await db.query(`select count(*) n from public.${t}`)).rows[0].n);
    const copies = await n('report_messages');
    await db.query("update public.private_messages set created_at = now() - interval '31 days'");
    await db.query("update public.private_chats set updated_at = now() - interval '31 days'");
    // Not shown even before anything sweeps them.
    assert.deepStrictEqual((await read(u.ada, u.bayo)).messages, []);
    await chats(u.chi);
    assert.deepStrictEqual([await n('private_messages'), await n('private_chats'), await n('report_messages')], [0, 0, copies]);
  });

  await check('deleting an account takes its messages with it, on both sides', async () => {
    await send(u.ada, u.bayo, 'mine');
    await send(u.bayo, u.ada, 'yours');
    await db.query('delete from auth.users where id = $1', [u.ada]);
    assert.strictEqual(Number((await db.query('select count(*) n from public.private_messages')).rows[0].n), 0);
    await db.query('delete from auth.users where id = $1', [u.efe]);
    const kept = (await db.query("select * from public.report_messages where from_nickname = 'Pm_efe'")).rows;
    assert(kept.length > 0 && kept.every((c) => c.from_id === null));
  });
};
