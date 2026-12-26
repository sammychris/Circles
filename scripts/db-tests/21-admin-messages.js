// Appeals and Help & contact.
const { admins } = require('../admin-test-help.js');
module.exports = async (ctx) => {
  const { as, fails, check, assert, db } = ctx;
  const { admin, person, owner } = await admins(ctx);
  const sam = await admin('Msam', ['safety']);
  const mel = await admin('Mel', ['messages']);
  const pause = (who, m) => who.call('admin_act', ['pause', m, null, null, 'hate', 168, 'a note', null]);
  const find = async (m, show = 'open') => (await sam.call('admin_appeals', [show])).find((x) => x.member_id === m);

  await check('a paused person can appeal once; a yes opens the account and undoes the record', async () => {
    const u = await person('msg_one');
    await fails(as(u, "select public.send_appeal('please')"), 'not_found');
    const { action } = await pause(sam, u);
    await as(u, "select public.send_appeal('It was not me')");
    await fails(as(u, "select public.send_appeal('again')"), 'sent_already');
    const x = await find(u);
    assert.strictEqual(x.action.by_me, true);
    await fails(mel.call('admin_appeals'), 'not_allowed');
    await fails(sam.call('admin_answer_appeal', [x.id, true, '']), 'need_note');
    await sam.call('admin_answer_appeal', [x.id, true, 'You were right. Sorry.']);
    assert.strictEqual((await as(u, 'select * from public.my_ban()')).rows.length, 0);
    assert.strictEqual((await as(u, 'select * from public.my_team_notes()')).rows[0].body, 'You were right. Sorry.');
    assert((await db.query('select undone_at from public.admin_actions where id = $1', [action])).rows[0].undone_at);
    await fails(sam.call('admin_answer_appeal', [x.id, true, 'twice']), 'already_done');
    assert((await find(u, 'done')).changed);
  });

  await check('a no is read on the paused screen; a later pause can be appealed again; an old yes never lifts a new ban', async () => {
    const u = await person('msg_two');
    await pause(sam, u);
    await as(u, "select public.send_appeal('unfair')");
    await sam.call('admin_answer_appeal', [(await find(u)).id, false, 'We looked again and it stays.']);
    assert.strictEqual((await as(u, 'select * from public.my_appeal()')).rows[0].reply, 'We looked again and it stays.');
    assert.strictEqual((await as(u, 'select * from public.my_team_notes()')).rows.length, 0);
    await new Promise((r) => setTimeout(r, 5));
    await owner.call('admin_act', ['close', u, null, null, 'threats', null, 'worse now', null]);
    assert.strictEqual((await as(u, 'select * from public.my_appeal()')).rows.length, 0);
    await as(u, "select public.send_appeal('please open it')");
    const x = await find(u);
    await fails(sam.call('admin_answer_appeal', [x.id, true, 'ok']), 'not_allowed');
    await db.query("update public.bans set created_at = now() + interval '1 second' where user_id = $1", [u]);
    await fails(owner.call('admin_answer_appeal', [x.id, true, 'ok']), 'changed_since');
  });

  await check('appealing a warning, and a removal from a room, which never names a support room', async () => {
    const u = await person('msg_three');
    const v = await person('msg_four');
    await sam.call('admin_act', ['warn', u, null, null, 'unkind', null, 'a note', null]);
    const note = (await as(u, 'select * from public.my_team_notes()')).rows[0].id;
    await fails(as(v, 'select public.send_appeal($1, $2)', ['not mine', note]), 'not_found');
    await as(u, 'select public.send_appeal($1, $2)', ['I was joking', note]);
    assert.strictEqual((await find(u)).kind, 'warning');
    await db.query("insert into public.rooms (id, door, kind, title, capacity, status, livekit_room_name) values ('msg-sup', 'support', 'hosted', 'Feeling low', 6, 'open', 'x-msg')");
    await db.query("insert into public.room_removals (room_id, user_id, reason) values ('msg-sup', $1, 'unkind')", [v]);
    await as(v, "select public.appeal_removal('msg-sup', 'I said nothing')");
    const x = await find(v);
    assert.strictEqual(x.removal.reason, 'unkind');
    assert(!/Feeling low|msg-sup|support/.test(JSON.stringify(x)));
    await sam.call('admin_answer_appeal', [x.id, true, 'Sorry about that.']);
    assert.strictEqual((await db.query("select 1 from public.room_removals where user_id = $1", [v])).rows.length, 0);
  });

  await check('Help & contact: a reply reaches the person, done can be silent, and only message admins see it', async () => {
    const u = await person('msg_five');
    await as(u, "select public.send_feedback('question', 'How do I change my name?')");
    await as(u, "select public.send_feedback('idea', 'More games please')");
    await fails(sam.call('admin_messages'), 'not_allowed');
    const mine = (await mel.call('admin_messages')).filter((m) => m.member === 'msg_five');
    assert.strictEqual(mine.length, 2);
    await mel.call('admin_answer_message', [mine[0].id, 'Me, then Nickname.']);
    await mel.call('admin_answer_message', [mine[1].id, null]);
    assert.strictEqual((await as(u, 'select * from public.my_team_notes()')).rows.length, 1);
    await fails(mel.call('admin_answer_message', [mine[0].id, 'again']), 'already_done');
    assert((await mel.call('admin_messages', ['done'])).some((m) => m.id === mine[0].id));
  });

  await check('members see none of it', async () => {
    const u = await person('msg_six');
    for (const t of ['appeals', 'team_notes', 'admin_actions', 'admins', 'feedback']) {
      const r = await as(u, `select * from public.${t}`).then((x) => x.rows.length, () => 0);
      assert.strictEqual(r, 0, t);
    }
    await fails(as(u, 'select public.admin_people()'), 'not_admin');
    await fails(as(u, 'select public.admin_messages()'), 'not_admin');
  });
};
