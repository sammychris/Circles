// The safety inbox: what comes first, who may see and do what, and Undo.
const { admins } = require('../admin-test-help.js');
module.exports = async (ctx) => {
  const { as, fails, check, assert, db } = ctx;
  const { admin, person, owner } = await admins(ctx);
  const report = async (from, about, reason, words = 'words', room = null) => {
    await as(from, 'select public.submit_report($1, $2, $3, $4, $5)', [about, 'x', room, reason, words]);
    return (await db.query('select id from public.reports where reporter_id = $1 and reported_user_id is not distinct from $2 order by id desc limit 1', [from, about])).rows[0].id;
  };
  const one = async (sql, args) => (await db.query(sql, args)).rows[0];
  const act = (who, what, o = {}) => who.call('admin_act', [what, o.member ?? null, o.report ?? null, o.alert ?? null, o.rule ?? null, o.hours ?? null, o.note ?? 'a note', o.message ?? null]);
  await db.query("update public.reports set status = 'dismissed'");
  await db.query('update public.danger_alerts set done_at = now()');
  const sam = await admin('Sam', ['safety']);
  const [p1, p2, p3, bad, worse, kid] = await Promise.all([0]).then(async () => {
    const out = [];
    for (const n of ['saf_a', 'saf_b', 'saf_c', 'saf_bad', 'saf_worse', 'saf_kid']) out.push(await person(n));
    return out;
  });
  const spam = await report(p1, bad, 'scam');
  const under = await report(p1, kid, 'under18');
  const hate1 = await report(p1, worse, 'hate');
  const hate2 = await report(p2, worse, 'hate');
  const hate3 = await report(p3, worse, 'hate');
  const danger = await report(p3, bad, 'danger');
  const alert = (await one("insert into public.danger_alerts (presser_id, at_risk_id, threat_id, threat_nickname) values ($1, $1, $2, 'saf_bad') returning id, report_id", [p3, bad]));

  await check('danger first, then under 18, then the person most people reported; an alert joins its report', async () => {
    assert.strictEqual(Number(alert.report_id), Number(danger));
    const { items } = await sam.call('admin_inbox');
    assert.deepStrictEqual(items.map((i) => i.report_id), [danger, under, hate1, hate2, hate3, spam].map(Number));
    assert.strictEqual(items[0].danger, true);
    assert.strictEqual(items[2].reporters, 3);
    const page = await sam.call('admin_inbox', ['open', null, 1, 2]);
    assert.deepStrictEqual(page.items.map((i) => i.report_id), [under, hate1].map(Number));
    assert.deepStrictEqual((await sam.call('admin_inbox', ['open', 'scam'])).items.map((i) => i.report_id), [Number(spam)]);
  });

  await check('only admins who handle safety get in, and members never do', async () => {
    const mail = await admin('Mail', ['messages']);
    for (const f of [['admin_inbox', []], ['admin_report', [spam]], ['admin_report_messages', [spam]], ['admin_claim', [spam, null, true]]]) await fails(mail.call(...f), 'not_allowed');
    await fails(act(mail, 'dismiss', { report: spam }), 'not_allowed');
    await fails(act(mail, 'pause', { member: bad, rule: 'hate', hours: 24 }), 'not_allowed');
    await fails(as(p1, "select public.admin_act('close', $1, null, null, 'hate', null, 'note')", [bad]), 'not_admin');
    await fails(as(p1, 'select public.admin_inbox()'), 'not_admin');
  });

  await check('the page of a report: what was said, the past, and never a birth date or an email', async () => {
    const r = await sam.call('admin_report', [hate1]);
    assert.strictEqual(r.member, 'saf_worse');
    assert.strictEqual(r.reporter, 'saf_a');
    assert.strictEqual(r.past.reports.length, 2);
    const all = JSON.stringify(r);
    assert(!all.includes('birth') && !all.includes('1990') && !all.includes('email'));
  });

  await check('taking one on: the other admin sees who, and can not take it too', async () => {
    const tee = await admin('Tee', ['safety']);
    await sam.call('admin_claim', [danger, null, true]);
    assert.strictEqual((await tee.call('admin_inbox')).items[0].claimed_name, 'Sam');
    await fails(tee.call('admin_claim', [danger, null, true]), 'taken');
    assert((await one('select seen_at from public.danger_alerts where id = $1', [alert.id])).seen_at);
    await owner.call('admin_claim', [danger, null, true]);
  });

  await check('every action needs a note, and a rule when the person feels it', async () => {
    await fails(act(sam, 'dismiss', { report: spam, note: ' ' }), 'need_note');
    await fails(act(sam, 'warn', { report: spam }), 'need_rule');
    await fails(act(sam, 'pause', { report: spam, rule: 'scam', hours: 5 }), 'bad_time');
    await fails(act(sam, 'close', { report: spam, rule: 'scam' }), 'not_allowed');
  });

  await check('a warning reaches the person once; the report is done and can not be done twice', async () => {
    const r = await act(sam, 'warn', { report: spam, rule: 'scam', message: 'Please stop selling.' });
    assert.deepStrictEqual(r.note_to, [bad]);
    assert.strictEqual((await as(bad, 'select * from public.my_team_notes()')).rows[0].body, 'Please stop selling.');
    await fails(act(owner, 'dismiss', { report: spam }), 'already_done');
    assert((await sam.call('admin_inbox', ['done'])).items.some((i) => i.report_id === Number(spam)));
  });

  await check('pause, then undo: the account opens, the report is back, and the record says so', async () => {
    const r = await act(sam, 'pause', { report: hate1, rule: 'hate', hours: 168 });
    assert.strictEqual(r.kick, true);
    assert.strictEqual((await as(worse, 'select * from public.my_ban()')).rows[0].reason, 'Hate or harassment');
    const tee = await admin('Tia', ['safety']);
    await fails(tee.call('admin_undo', [r.action, 'why not']), 'not_allowed');
    await owner.call('admin_undo', [r.action, 'wrong person']);
    assert.strictEqual((await as(worse, 'select * from public.my_ban()')).rows.length, 0);
    assert.strictEqual((await one('select status from public.reports where id = $1', [hate1])).status, 'open');
    await fails(owner.call('admin_undo', [r.action, 'again']), 'undone_already');
  });

  await check('undoing an old pause never lifts a later closing, and a shorter pause never shortens a longer one', async () => {
    const x = await person('saf_steps');
    const month = await act(sam, 'pause', { member: x, rule: 'hate', hours: 720 });
    await act(sam, 'pause', { member: x, rule: 'unkind', hours: 24 });
    const b = await one("select until > now() + interval '29 days' as long from public.bans where user_id = $1", [x]);
    assert.strictEqual(b.long, true);
    await act(owner, 'close', { member: x, rule: 'threats' });
    await owner.call('admin_undo', [month.action, 'test']);
    assert.strictEqual((await one('select until from public.bans where user_id = $1', [x])).until, null);
    await fails(act(sam, 'pause', { member: x, rule: 'hate', hours: 24 }), 'closed_already');
  });

  await check('nobody handles a report about themselves; it is counted, not hidden; only the owner acts on the team', async () => {
    const mine = await person('saf_team');
    const mod = await admin('Mod', ['safety'], 'saf_team');
    const r = await report(p1, mine, 'hate');
    const box = await mod.call('admin_inbox');
    assert(!box.items.some((i) => i.report_id === Number(r)));
    assert.strictEqual(Number(box.about_you), 1);
    await fails(mod.call('admin_report', [r]), 'about_you');
    await fails(act(mod, 'dismiss', { report: r }), 'about_you');
    await fails(act(sam, 'pause', { report: r, rule: 'hate', hours: 24 }), 'on_the_team');
    await act(owner, 'pause', { report: r, rule: 'hate', hours: 24 });
  });

  await check('stopping a host: status, times and waiting requests go, the people who booked are named, Undo brings it back', async () => {
    const h = await person('saf_leads');
    await db.query('insert into public.hosts (user_id, note) values ($1, $2)', [h, 'first']);
    await db.query("insert into public.host_profiles (user_id, kind, online_until) values ($1, 'listener', now() + interval '1 hour')", [h]);
    await db.query("insert into public.host_times (host_id, kind, starts_at, booked_by) values ($1, 'session', now() + interval '2 days', $2)", [h, p1]);
    await db.query("insert into public.one_on_one_requests (user_id, host_id, minutes) values ($1, $2, 30)", [p2, h]);
    const r = await act(sam, 'stop_hosting', { member: h, rule: 'host' });
    assert.deepStrictEqual(r.booked, [p1]);
    assert.strictEqual((await as(h, 'select public.am_i_host() as h')).rows[0].h, false);
    assert.strictEqual((await one('select status from public.one_on_one_requests where host_id = $1', [h])).status, 'declined');
    await owner.call('admin_undo', [r.action, 'fine after all']);
    assert.strictEqual((await as(h, 'select public.am_i_host() as h')).rows[0].h, true);
    await fails(act(sam, 'stop_hosting', { member: p1, rule: 'host' }), 'not_host');
  });

  await check('private messages of a report: only the copies, and opening them is written down', async () => {
    await db.query("insert into public.report_messages (report_id, message_id, by_reporter, body, sent_at, reported) values ($1, gen_random_uuid(), false, 'horrid', now(), true)", [hate2]);
    const m = await sam.call('admin_report_messages', [hate2]);
    assert.strictEqual(m[0].body, 'horrid');
    assert(!JSON.stringify(m).includes('-0000-'));
    assert((await sam.call('admin_history')).some((l) => l.kind === 'read_messages' && l.report_id === Number(hate2)));
  });

  await check('a danger alert without a report can be handled, and reopened', async () => {
    const lone = (await one('insert into public.danger_alerts (presser_id, at_risk_id) values ($1, $1) returning id', [p2])).id;
    const item = (await sam.call('admin_inbox')).items.find((i) => i.alert_id === lone);
    assert.strictEqual(item.type, 'alert');
    assert.strictEqual((await sam.call('admin_report', [null, lone])).danger.presser, 'saf_b');
    await act(sam, 'dismiss', { alert: lone });
    assert(!(await sam.call('admin_inbox')).items.some((i) => i.alert_id === lone));
    await act(sam, 'reopen', { alert: lone });
    assert((await sam.call('admin_inbox')).items.some((i) => i.alert_id === lone));
  });

  await check('a danger press about someone in need: they are shown as in need, and can never be punished for it', async () => {
    const needy = await person('saf_needy');
    const r = await report(p2, needy, 'danger');
    const a = (await one('insert into public.danger_alerts (presser_id, at_risk_id) values ($1, $2) returning report_id', [p2, needy])).report_id;
    assert.strictEqual(Number(a), Number(r));
    const x = await sam.call('admin_report', [r]);
    assert.strictEqual(x.member_id, null);
    assert.strictEqual(x.danger.worried_about, 'saf_needy');
    await fails(act(sam, 'pause', { report: r, rule: 'danger', hours: 24 }), 'person_gone');
    await fails(act(sam, 'pause', { report: r, member: needy, rule: 'danger', hours: 24 }), 'at_risk');
    await act(sam, 'dismiss', { report: r });
  });

  await check('someone who deleted their account can not be acted on, but the report can still be closed', async () => {
    const gone = await person('saf_gone');
    const r = await report(p1, gone, 'hate');
    await db.query('delete from auth.users where id = $1', [gone]);
    await fails(act(sam, 'warn', { report: r, rule: 'hate' }), 'person_gone');
    await act(sam, 'dismiss', { report: r });
  });
};
