// The admin area's doors: who gets in, what each may do, and the record.
const { admins } = require('../admin-test-help.js');
module.exports = async (ctx) => {
  const { as, fails, check, assert, db } = ctx;
  const { admin, person, owner } = await admins(ctx);

  await check('nobody outside the team gets in, and the tables are closed to every phone', async () => {
    const p = await person('gate_pat');
    assert.strictEqual((await as(p, 'select public.admin_me() as m')).rows[0].m, null);
    for (const q of ['public.admin_team()', 'public.admin_history()']) await fails(as(p, `select ${q}`), 'not_admin');
    for (const t of ['admins', 'admin_actions', 'team_notes']) await fails(as(p, `select * from public.${t}`), 'permission denied');
    await fails(as(p, 'select public.admin_must($1)', ['']), 'permission denied');
    await fails(as(p, "select public.rule_words('hate')"), 'permission denied');
  });

  await check('a password alone is not enough: every page needs the 6-digit code', async () => {
    const me = (await as(owner.id, 'select public.admin_me() as m')).rows[0].m;
    assert.strictEqual(me.code, false);
    await fails(as(owner.id, 'select public.admin_team()'), 'need_code');
    assert.strictEqual((await owner.call('admin_me')).code, true);
  });

  await check('the owner adds an admin and chooses what they can do; an admin can do neither', async () => {
    const mia = await admin('Mia', ['messages']);
    assert.deepStrictEqual((await mia.call('admin_me')).can, ['messages']);
    await fails(mia.call('admin_team'), 'not_allowed');
    await fails(mia.call('admin_team_save', [mia.id, 'Mia', null, ['safety', 'close'], null, false]), 'not_allowed');
    await owner.call('admin_team_save', [mia.id, 'Mia', null, ['safety'], null, false]);
    assert.deepStrictEqual((await mia.call('admin_me')).can, ['safety']);
    await fails(owner.call('admin_team_save', [mia.id, 'Mia', null, ['everything'], null, false]), 'check');
    await owner.call('admin_team_save', [mia.id, 'Mia', null, ['safety'], null, true]);
    assert.strictEqual(await mia.call('admin_me'), null);
    await fails(mia.call('admin_history'), 'not_admin');
  });

  await check("an account someone uses in Circles can never become an admin's account", async () => {
    const m = await person('base_member');
    await fails(owner.call('admin_team_save', [m, 'Sneaky', 'm@example.com', ['safety'], null, false]), 'is_member');
  });

  await check('the owner cannot be changed or removed from the page', async () => {
    await fails(owner.call('admin_team_save', [owner.id, 'X', null, [], null, true]), 'is_owner');
  });

  await check('the record: the owner sees all of it, an admin only their own', async () => {
    const leo = await admin('Leo', ['rooms']);
    const all = await owner.call('admin_history');
    assert(all.some((x) => x.kind === 'team_add' && x.about === 'Leo'));
    assert(all.some((x) => x.kind === 'team_remove' && x.about === 'Mia'));
    assert.deepStrictEqual(await leo.call('admin_history'), []);
    const first = await owner.call('admin_history', [null, null, 2]);
    const next = await owner.call('admin_history', [null, first[1].id, 2]);
    assert.strictEqual(first.length, 2);
    assert(next.every((x) => x.id < first[1].id));
  });

  await check('a note from the team is seen once, only by the person it is for', async () => {
    const [p, q] = [await person('note_p'), await person('note_q')];
    await db.query("insert into public.team_notes (user_id, kind, rule, body) values ($1, 'warning', 'hate', 'Please be kind.')", [p]);
    const n = (await as(p, 'select * from public.my_team_notes()')).rows;
    assert.strictEqual(n[0].rule, 'Hate or harassment');
    assert.strictEqual((await as(q, 'select * from public.my_team_notes()')).rows.length, 0);
    await as(q, 'select public.see_team_note($1)', [n[0].id]);
    assert.strictEqual((await as(p, 'select * from public.my_team_notes()')).rows.length, 1);
    await as(p, 'select public.see_team_note($1)', [n[0].id]);
    assert.strictEqual((await as(p, 'select * from public.my_team_notes()')).rows.length, 0);
  });
};
