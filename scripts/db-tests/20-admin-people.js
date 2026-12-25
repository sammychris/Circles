// The people and hosts pages.
const { admins } = require('../admin-test-help.js');
module.exports = async (ctx) => {
  const { as, fails, check, assert, db } = ctx;
  const { admin, person, owner, id } = await admins(ctx);
  const sam = await admin('Peo', ['safety']);
  const hana = await admin('Hana', ['hosts']);
  const pe = [];
  for (const n of ['ppl_ada', 'ppl_bola', 'ppl_chi', 'pplxdan']) pe.push(await person(n));
  await db.query("update public.profiles set nickname = 'zz_new' where id = $1", [pe[2]]);
  const apply = async (nick, kind = 'listener') => {
    const u = await person(nick);
    const pro = kind === 'professional';
    await as(u, 'select public.submit_host_application($1, $2, $3, $4, $5, $6, $7, $8, $9, true, true)',
      [kind, 'I listen well to people', ['stress'], ['english'], 'I want to help people here', pro ? 'Ada Obi' : null, pro ? 'Counsellor' : null, pro ? 'A body' : null, pro ? '123' : null]);
    return { u, app: (await db.query('select id from public.host_applications where user_id = $1', [u])).rows[0].id };
  };

  await check('finding people: from the first letters, an old name too, and an underscore is just an underscore', async () => {
    const found = await sam.call('admin_people', ['PPL_']);
    assert.deepStrictEqual(found.map((p) => p.nickname), ['ppl_ada', 'ppl_bola', 'zz_new']);
    assert.strictEqual(found[2].was, 'ppl_chi');
    const one = await sam.call('admin_people', ['ppl_', 'all', null, 1]);
    const two = await sam.call('admin_people', ['ppl_', 'all', one[0].key, 1]);
    assert.strictEqual(two[0].nickname, 'ppl_bola');
    assert.deepStrictEqual(await sam.call('admin_people', ['%']), []);
  });

  await check('going through everyone page by page misses nobody and shows nobody twice', async () => {
    const all = Number((await db.query('select count(*) as n from public.profiles')).rows[0].n);
    const seen = [];
    for (let key = null; ;) {
      const page = await sam.call('admin_people', ['', 'all', key, 7]);
      seen.push(...page.map((p) => p.id));
      if (page.length < 7) break;
      key = page[6].key;
    }
    assert.strictEqual(seen.length, all);
    assert.strictEqual(new Set(seen).size, all);
    const paused = await sam.call('admin_people', ['', 'closed']);
    assert(paused.length > 0 && paused.every((p) => p.ban && !p.ban.until));
  });

  await check("a person's page says 18 or not, never the birth date; only the owner puts a wrong one right", async () => {
    const x = await sam.call('admin_person', [pe[0]]);
    assert.strictEqual(x.adult, true);
    assert(!JSON.stringify(x).includes('1990'));
    await fails(sam.call('admin_fix_birth_date', [pe[0], '2015-01-01', 'typed wrong']), 'not_allowed');
    await owner.call('admin_fix_birth_date', [pe[0], '2015-01-01', 'typed wrong']);
    assert.strictEqual((await sam.call('admin_person', [pe[0]])).adult, false);
    assert(!JSON.stringify(await owner.call('admin_history')).includes('2015'));
  });

  await check('a removal from a support room never says it was one', async () => {
    await db.query("insert into public.rooms (id, door, kind, title, capacity, status, livekit_room_name) values ('ppl-sup', 'support', 'hosted', 'Feeling low', 6, 'open', 'x-ppl-sup')");
    await db.query("insert into public.room_removals (room_id, user_id, reason) values ('ppl-sup', $1, 'unkind')", [pe[1]]);
    const x = await sam.call('admin_person', [pe[1]]);
    assert.strictEqual(x.past.removals.length, 1);
    assert(!/Feeling low|ppl-sup|support/.test(JSON.stringify(x)));
  });

  await check('applications: a yes makes a host and tells them; anything else needs words', async () => {
    const { u, app } = await apply('ppl_app1');
    await fails(sam.call('admin_applications'), 'not_allowed');
    assert((await hana.call('admin_applications')).some((x) => x.id === app));
    await fails(hana.call('admin_review', [app, 'reject', '']), 'need_note');
    await hana.call('admin_review', [app, 'approve', null]);
    assert.strictEqual((await as(u, 'select public.am_i_host() as h')).rows[0].h, true);
    assert.strictEqual((await as(u, 'select * from public.my_team_notes()')).rows.length, 1);
    await fails(hana.call('admin_review', [app, 'reject', 'too late']), 'already_done');
    assert((await hana.call('admin_applications', ['done'])).some((x) => x.id === app));
  });

  await check('a professional can not be approved until the licence was looked up, and where goes in the record', async () => {
    const { app } = await apply('ppl_app2', 'professional');
    await fails(hana.call('admin_review', [app, 'approve', null, false, null]), 'check_licence');
    await fails(hana.call('admin_review', [app, 'approve', null, true, '']), 'check_licence');
    await hana.call('admin_review', [app, 'approve', null, true, 'the public register']);
    assert((await hana.call('admin_history'))[0].note.includes('the public register'));
  });

  await check('nobody approves themselves, nor someone who is paused', async () => {
    const { u, app } = await apply('ppl_app3');
    const self = await admin('Selfy', ['hosts'], 'ppl_app3');
    await fails(self.call('admin_review', [app, 'approve', null]), 'about_you');
    await db.query("insert into public.bans (user_id, until) values ($1, now() + interval '1 day')", [u]);
    await fails(hana.call('admin_review', [app, 'approve', null]), 'paused');
  });

  await check('hosts: the list, one-on-one off cancels what was booked, and on again', async () => {
    const h = (await db.query("select id from public.profiles where nickname = 'ppl_app1'")).rows[0].id;
    await db.query("insert into public.host_times (host_id, kind, starts_at, booked_by) values ($1, 'session', now() + interval '1 day', $2)", [h, pe[1]]);
    const row = (await hana.call('admin_hosts', ['ppl_app1']))[0];
    assert.strictEqual(row.kind, 'listener');
    assert.deepStrictEqual((await hana.call('admin_host_one_on_one', [h, true, 'a complaint'])).booked, [pe[1]]);
    assert.strictEqual((await hana.call('admin_hosts', ['ppl_app1']))[0].one_on_one_blocked, true);
    await hana.call('admin_host_one_on_one', [h, false, 'cleared']);
    await fails(hana.call('admin_host_one_on_one', [pe[1], true, 'not a host']), 'not_host');
    assert(await id());
  });
};
