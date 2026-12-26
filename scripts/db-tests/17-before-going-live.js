// What was put right before going live: the server's access, reports that vanished, bans that didn't hold.
module.exports = async ({ as, fails, check, assert, db }) => {
  const person = async (nickname) => {
    const id = (await db.query('select gen_random_uuid() as id')).rows[0].id;
    await db.query('insert into auth.users (id) values ($1)', [id]);
    await db.query('insert into public.profiles (id, nickname) values ($1, $2)', [id, nickname]);
    return id;
  };
  const phone = (user, device) => db.query('insert into public.login_devices (user_id, device) values ($1, $2) on conflict do nothing', [user, device]);
  const ban = async (user) => (await db.query('select reason, until, from_mark from public.bans where user_id = $1', [user])).rows[0];

  await check('the server can use every table, and nobody else got anything new', async () => {
    const closed = (
      await db.query(
        `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'r'
           and not (has_table_privilege('service_role', c.oid, 'select') and has_table_privilege('service_role', c.oid, 'insert')
             and has_table_privilege('service_role', c.oid, 'update') and has_table_privilege('service_role', c.oid, 'delete'))`,
      )
    ).rows;
    assert.deepStrictEqual(closed, []);
    for (const t of ['login_tries', 'team_members', 'danger_alerts', 'private_messages', 'ban_marks']) {
      const r = (await db.query(`select has_table_privilege('authenticated', 'public.${t}', 'select') as app, has_table_privilege('anon', 'public.${t}', 'select') as anyone`)).rows[0];
      assert.deepStrictEqual(r, { app: false, anyone: false }, t);
    }
    // Every table keeps Row Level Security.
    const open = (await db.query("select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and relkind = 'r' and not relrowsecurity")).rows;
    assert.deepStrictEqual(open, []);
  });

  await check('a report after the first was closed is a new one, still open', async () => {
    const [a, b] = [await person('live_ann'), await person('live_ben')];
    const send = (reason, words) => as(a, "select public.submit_report($1, 'live_ben', 'r1', $2, $3) as s", [b, reason, words]).then((r) => r.rows[0].s);
    assert.strictEqual(await send('other', 'first'), 'sent');
    assert.strictEqual(await send('sexual', 'second'), 'merged');
    let r = (await db.query('select * from public.reports where reporter_id = $1', [a])).rows;
    assert.strictEqual(r.length, 1);
    assert.deepStrictEqual(r[0].also_reasons, ['sexual']);
    assert(r[0].details.includes('first') && r[0].details.includes('second'));
    await db.query("update public.reports set status = 'dismissed' where id = $1", [r[0].id]);
    assert.strictEqual(await send('danger', 'third'), 'sent');
    r = (await db.query("select * from public.reports where reporter_id = $1 and status = 'open'", [a])).rows;
    assert.strictEqual(r.length, 1);
    assert.strictEqual(r[0].urgent, true);
  });

  await check('deleting the account does not end a ban: same nickname and same phone', async () => {
    const bad = await person('live_bad');
    await phone(bad, 'phone-1');
    await db.query("insert into public.bans (user_id, reason) values ($1, 'Hate or harassment')", [bad]);
    await phone(bad, 'phone-2');
    await db.query('delete from auth.users where id = $1', [bad]);
    await fails(person('LIVE_bad'), 'nickname_taken');
    for (const device of ['phone-1', 'phone-2']) {
      const again = await person(`live_again_${device.slice(-1)}`);
      await phone(again, device);
      const b = await ban(again);
      assert.strictEqual(b.reason, 'Hate or harassment');
      assert(b.from_mark);
    }
  });

  await check('a friend with an older account who logs in on that phone is left alone', async () => {
    const friend = await person('live_friend');
    await db.query("update public.profiles set created_at = now() - interval '2 days' where id = $1", [friend]);
    await phone(friend, 'phone-1');
    assert.strictEqual(await ban(friend), undefined);
  });

  await check('a ban taken back leaves nothing behind, and a pause runs out', async () => {
    const c = await person('live_cleared');
    await phone(c, 'phone-9');
    await db.query("insert into public.bans (user_id, reason) values ($1, 'x')", [c]);
    await db.query('delete from public.bans where user_id = $1', [c]);
    assert.strictEqual((await db.query('select 1 from public.ban_marks where user_id = $1', [c])).rows.length, 0);
    await db.query("insert into public.bans (user_id, reason, until) values ($1, 'x', now() - interval '1 minute')", [c]);
    const d = await person('live_after');
    await phone(d, 'phone-9');
    assert.strictEqual(await ban(d), undefined);
  });
};
