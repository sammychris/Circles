// The danger button: who can read and write alerts, and what the Circles team sees.
module.exports = async ({ as, fails, check, assert, db }) => {
  const u = {};
  for (const name of ['kemi', 'lola', 'boss']) {
    u[name] = (await db.query('select gen_random_uuid() as id')).rows[0].id;
    await db.query('insert into auth.users (id) values ($1)', [u[name]]);
    await db.query('insert into public.profiles (id, nickname) values ($1, $2)', [u[name], `danger_${name}`]);
  }
  await db.query('insert into public.team_members (user_id) values ($1)', [u.boss]);
  const id = (
    await db.query(
      "insert into public.danger_alerts (presser_id, at_risk_id, threat_id, threat_nickname, room_id) values ($1, $1, $2, 'danger_lola', null) returning id",
      [u.kemi, u.lola],
    )
  ).rows[0].id;
  const list = async (who) => (await as(who, 'select public.team_alerts() as a')).rows[0].a;

  await check('nobody reads alerts or the team from the app, not even the person who pressed', async () => {
    await fails(as(u.kemi, 'select * from public.danger_alerts'), 'permission denied');
    await fails(as(u.kemi, 'insert into public.danger_alerts (presser_id) values ($1)', [u.kemi]), 'permission denied');
    await fails(as(u.kemi, 'select * from public.team_members'), 'permission denied');
    await fails(as(u.kemi, 'insert into public.team_members (user_id) values ($1)', [u.kemi]), 'permission denied');
    assert.strictEqual(await list(u.kemi), null);
    await fails(as(u.lola, 'select public.team_alert_mark($1, true)', [[id]]), 'not_team');
  });

  await check('the team sees who pressed, who the danger is, and whether they are blocked', async () => {
    let a = (await list(u.boss)).find((x) => x.id === id);
    assert.strictEqual(a.presser, 'danger_kemi');
    assert.strictEqual(a.threat, 'danger_lola');
    assert.strictEqual(a.worried_about, null);
    assert.strictEqual(a.blocked, false);
    await as(u.kemi, 'insert into public.blocks (blocker_id, blocked_id) values ($1, $2)', [u.kemi, u.lola]);
    a = (await list(u.boss)).find((x) => x.id === id);
    assert.strictEqual(a.blocked, true);
  });

  await check('seen, then dealt with; the time first seen is kept', async () => {
    await as(u.boss, 'select public.team_alert_mark($1, false)', [[id]]);
    const seen = (await list(u.boss)).find((x) => x.id === id).seen_at;
    assert(seen);
    await as(u.boss, 'select public.team_alert_mark($1, true)', [[id]]);
    const a = (await list(u.boss)).find((x) => x.id === id);
    assert.strictEqual(a.seen_at, seen);
    assert(a.done_at);
  });

  await check('an alert outlives the accounts in it', async () => {
    await db.query('delete from auth.users where id = any($1)', [[u.kemi, u.lola]]);
    const a = (await list(u.boss)).find((x) => x.id === id);
    assert.strictEqual(a.presser, null);
    assert.strictEqual(a.threat, 'danger_lola');
  });

  await check('reporting the same person again and again never fails for being too long', async () => {
    const [a, b] = [(await db.query('select gen_random_uuid() as id')).rows[0].id, (await db.query('select gen_random_uuid() as id')).rows[0].id];
    await db.query('insert into auth.users (id) values ($1), ($2)', [a, b]);
    for (let i = 0; i < 6; i++) await as(a, "select public.submit_report($1, 'x', null, 'danger', $2)", [b, `${i} ${'long '.repeat(60)}`]);
    const r = (await db.query('select details, urgent from public.reports where reporter_id = $1', [a])).rows;
    assert.strictEqual(r.length, 1);
    assert(r[0].details.length <= 4000 && r[0].details.includes('5 long') && r[0].details.includes('0 long'));
  });
};
