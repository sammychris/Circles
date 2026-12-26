// Live rooms, groups, settings and the counts in the menu.
const { admins } = require('../admin-test-help.js');
module.exports = async (ctx) => {
  const { as, fails, check, assert, db } = ctx;
  const { admin, person, owner } = await admins(ctx);
  const roo = await admin('Roo', ['rooms']);
  const sam = await admin('Rsam', ['safety', 'rooms']);
  const set = await admin('Seth', ['settings']);
  const u = await person('rom_one');
  const v = await person('rom_two');
  const room = (id, door, kind, title, priv = false) => db.query(
    "insert into public.rooms (id, door, kind, title, capacity, status, private, livekit_room_name) values ($1, $2, $3, $4, $5, 'open', $6, 'v-' || $1)", [id, door, kind, title, kind === 'one_on_one' ? 2 : 6, priv]);
  await room('rom-talk', 'talk', 'peer', 'Evening talk');
  await room('rom-sup', 'support', 'hosted', 'Feeling low');
  await room('rom-one', 'support', 'one_on_one', 'Private session');
  await room('rom-inv', 'talk', 'peer', 'Only us', true);
  const names = [['v-rom-talk', 'v-rom-sup', 'v-rom-one', 'v-rom-inv', 'v-unknown']];

  await check('live rooms: titles of private ones stay private, and only counts can be seen of closed ones', async () => {
    const list = await roo.call('admin_rooms', names);
    assert.strictEqual(list.length, 4);
    assert(!/Only us|Private session/.test(JSON.stringify(list)));
    assert.strictEqual((await roo.call('admin_room_look', ['rom-talk'])).name, 'v-rom-talk');
    for (const r of ['rom-sup', 'rom-one', 'rom-inv']) await fails(sam.call('admin_room_look', [r]), 'room_is_private');
  });

  await check('a report from a support room opens it, to safety admins only, and looking is written down', async () => {
    await as(u, "select public.submit_report(null, null, 'rom-sup', 'room', 'shouting')");
    await fails(roo.call('admin_room_look', ['rom-sup']), 'not_allowed');
    await sam.call('admin_room_look', ['rom-sup']);
    assert((await sam.call('admin_history')).some((l) => l.kind === 'room_look' && l.about === 'rom-sup'));
  });

  await check('ending a room and removing someone; the record never says which support room', async () => {
    await fails(sam.call('admin_room_act', ['rom-sup', 'remove', v, 'unkind', ' ']), 'need_note');
    await sam.call('admin_room_act', ['rom-sup', 'remove', v, 'unkind', 'shouting']);
    const line = (await sam.call('admin_history')).find((l) => l.kind === 'room_remove');
    assert.strictEqual(line.about, null);
    await roo.call('admin_room_act', ['rom-talk', 'end', null, null, 'spam room']);
    assert.strictEqual((await db.query("select status from public.rooms where id = 'rom-talk'")).rows[0].status, 'closed');
    await fails(roo.call('admin_room_act', ['rom-talk', 'end', null, null, 'again']), 'already_done');
  });

  await check('groups: public ones only, page by page; taking one down tells its maker', async () => {
    for (const [n, p] of [['Rom Ludo', false], ['Rom Chess', false], ['Rom Secret', true]]) {
      await db.query("insert into public.groups (name, door, days, start_time, private, created_by) values ($1, 'play', '{1}', '20:00', $2, $3)", [n, p, u]);
    }
    const one = await roo.call('admin_groups', ['groups', 'rom', null, 1]);
    const two = await roo.call('admin_groups', ['groups', 'rom', one[0].key, 5]);
    assert.deepStrictEqual([...one, ...two].map((g) => g.name).sort(), ['Rom Chess', 'Rom Ludo']);
    await roo.call('admin_take_down', ['groups', one[0].id, 'scam', 'selling things']);
    assert.strictEqual((await as(u, 'select * from public.my_team_notes()')).rows[0].rule, 'Scams, spam or selling');
    await fails(roo.call('admin_take_down', ['groups', one[0].id, 'scam', 'again']), 'already_done');
    const nightly = (await db.query('select id from public.groups where nightly')).rows[0].id;
    await fails(roo.call('admin_take_down', ['groups', nightly, 'scam', 'oops']), 'already_done');
  });

  await check('settings: the nightly hour, and only the owner chooses whose phones ring', async () => {
    await fails(roo.call('admin_settings'), 'not_allowed');
    await set.call('admin_set_nightly', ['20:30', null]);
    assert.strictEqual((await set.call('admin_settings')).nightly.time, '20:30');
    await fails(set.call('admin_set_nightly', ['20:30', 'Nowhere/Here']), 'bad_zone');
    await set.call('admin_set_nightly', ['21:00', null]);
    await fails(set.call('admin_danger_phone', ['rom_one', true]), 'not_allowed');
    await owner.call('admin_danger_phone', ['ROM_one', true]);
    assert.strictEqual((await set.call('admin_settings')).phones.find((p) => p.nickname === 'rom_one').ready, false);
    await owner.call('admin_danger_phone', ['rom_one', false]);
  });

  await check('the counts only cover what this admin may open', async () => {
    const c = await roo.call('admin_counts');
    assert.strictEqual(c.safety, null);
    assert.strictEqual(c.messages, null);
    const box = await sam.call('admin_inbox', ['open', null, 0, 100]);
    assert.strictEqual(Number((await sam.call('admin_counts')).safety), box.items.length);
  });

  await check("only the server can look up an account by its email", async () => {
    await fails(as(u, "select public.account_by_email('a@b.c')"), 'permission denied');
    await fails(owner.call('account_by_email', ['a@b.c']), 'permission denied');
  });
};
