// Wrong passwords slow down the place they come from, not everyone else.
module.exports = async ({ as, check, assert, db }) => {
  const fail = async (name, source) => (await db.query('select public.login_failed($1, $2) as locked', [name, source])).rows[0].locked;
  const locked = async (name) =>
    (await db.query('select source from public.login_tries where nickname = $1 and locked_until > now() order by source', [name])).rows.map((r) => r.source);

  await check('five wrong passwords lock only the place they came from', async () => {
    for (let i = 0; i < 4; i++) assert.strictEqual(await fail('tries_a', 'net:one'), false);
    assert.strictEqual(await fail('tries_a', 'net:one'), true);
    assert.deepStrictEqual(await locked('tries_a'), ['net:one']);
    assert.strictEqual(await fail('tries_a', 'net:two'), false);
    assert.strictEqual(await fail('tries_a', 'dev:known'), false);
    assert.strictEqual(await fail('tries_b', 'net:one'), false, 'another nickname from the same place');
  });

  await check('thirty from many networks slow all networks, never a known phone', async () => {
    let last = false;
    for (let i = 0; i < 30; i++) last = await fail('tries_c', `net:n${i}`);
    assert.strictEqual(last, true);
    assert.deepStrictEqual(await locked('tries_c'), ['all']);
    assert.strictEqual(await fail('tries_c', 'dev:known'), false);
  });

  await check('the count starts again after an hour', async () => {
    for (let i = 0; i < 4; i++) await fail('tries_d', 'net:one');
    await db.query("update public.login_tries set since = now() - interval '61 minutes' where nickname = 'tries_d'");
    assert.strictEqual(await fail('tries_d', 'net:one'), false);
  });

  await check('people cannot read or write the counts', async () => {
    const id = (await db.query('select gen_random_uuid() as id')).rows[0].id;
    await assert.rejects(as(id, 'select * from public.login_tries'));
    await assert.rejects(as(id, 'select * from public.login_devices'));
    await assert.rejects(as(id, "select public.login_failed('tries_a', 'net:one')"));
  });
};
