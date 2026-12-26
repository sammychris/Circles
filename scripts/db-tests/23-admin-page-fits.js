// The admin's own pages, opened on this database instead of the sample data: the names the page asks for and
// the names the database answers with are the same.
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { admins } = require('../admin-test-help.js');
const dir = path.join(__dirname, '..', '..', 'admin');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = async (ctx) => {
  const { as, check, assert, db } = ctx;
  const { person, owner } = await admins(ctx);
  // Something on every page.
  const [a, b, c] = [await person('fit_ada'), await person('fit_bola'), await person('fit_chi')];
  await as(a, 'select public.submit_report($1, $2, null, $3, $4)', [b, 'fit_bola', 'hate', 'fit report words']);
  const report = (await db.query('select id from public.reports where reporter_id = $1', [a])).rows[0].id;
  await db.query('update public.reports set here = $2 where id = $1', [report, JSON.stringify([{ id: c, name: 'fit_chi' }])]);
  await db.query("insert into public.report_messages (report_id, message_id, by_reporter, body, sent_at, reported) values ($1, gen_random_uuid(), false, 'fit private words', now(), true)", [report]);
  const alert = (await db.query('insert into public.danger_alerts (presser_id, at_risk_id, threat_id) values ($1, $1, $2) returning id', [c, b])).rows[0].id;
  for (const [u, kind] of [[a, 'listener'], [b, 'professional']]) {
    const pro = kind === 'professional';
    await as(u, 'select public.submit_host_application($1, $2, $3, $4, $5, $6, $7, $8, $9, true, true)',
      [kind, 'fit I listen well', ['stress'], ['english'], 'fit I want to help here', pro ? 'Bola Ade' : null, pro ? 'Counsellor' : null, pro ? 'A body' : null, pro ? '123' : null]);
  }
  await as(a, "select public.send_feedback('question', 'fit question words')");
  await db.query("insert into public.groups (name, door, days, start_time, created_by) values ('Fit club', 'talk', '{1,3}', '20:00', $1)", [a]);
  await db.query("insert into public.scheduled_rooms (title, door, starts_at, created_by) values ('Fit evening', 'talk', now() + interval '1 day', $1)", [a]);
  await owner.call('admin_danger_phone', ['fit_ada', true]);

  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8').replace(/<script src=.*<\/script>/g, '');
  const { window } = new JSDOM(html, { url: 'https://admin.example/', runScripts: 'outside-only' });
  window.scrollTo = () => {};
  const broken = [];
  // Named, the way Supabase calls them, so a wrong name fails here.
  const rpc = async (fn, args = {}) => {
    const names = Object.keys(args);
    const call = `select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as r`;
    await db.exec(`set role authenticated; set request.jwt.claim.sub = '${owner.id}'; set request.jwt.claims = '{"aal":"aal2"}';`);
    try {
      return JSON.parse(JSON.stringify((await db.query(call, names.map((n) => args[n]))).rows[0].r));
    } catch (e) {
      const code = Object.keys(window.AdminWords.errors).find((x) => e.message.includes(x));
      if (!code) broken.push(`${fn}: ${e.message}`);
      throw Object.assign(e, { code: code || 'failed' });
    } finally {
      await db.exec("reset role; set request.jwt.claim.sub = ''; set request.jwt.claims = '';");
    }
  };
  // One question at a time: this database has a single connection, and who's asking is set on it.
  let line = Promise.resolve();
  const queued = (fn, args) => {
    const run = line.then(() => rpc(fn, args));
    line = run.catch(() => {});
    return run;
  };
  const load = (name) => window.eval(fs.readFileSync(path.join(dir, name), 'utf8'));
  ['config.js', 'words.js', 'live.js', 'sample.js'].forEach(load);
  window.AdminSample = () => ({
    sample: true,
    people: [{ id: 'x', label: 'x' }],
    signedIn: () => true,
    rpc: queued,
    server: async (body) => {
      if (body.action === 'do') await queued(body.fn, body.args);
      return { ok: true, missed: [], rooms: [] };
    },
  });
  load('app.js');
  await window.AdminApp.ready;

  const main = () => window.document.querySelector('main').textContent.replace(/\s+/g, ' ');
  const go = async (to) => {
    window.location.hash = `#/${to}`;
    await wait(20);
    for (let i = 0; i < 100 && /Loading…/.test(main()); i += 1) await wait(10);
    return main();
  };
  const press = async (words, within = window.document) => {
    const x = [...within.querySelectorAll('button')].find((y) => y.textContent.startsWith(words));
    assert(x, `no button ${words}`);
    x.click();
    await wait(60);
  };
  const fill = (label, value, within = window.document) => {
    const l = [...within.querySelectorAll('label')].find((y) => y.textContent.startsWith(label));
    window.document.getElementById(l.htmlFor).value = value;
  };
  const card = (words) => [...window.document.querySelectorAll('.card')].find((y) => y.textContent.includes(words));

  await check('every admin page opens on the real database', async () => {
    const pages = [['safety', 'fit_bola'], ['safety/done', ''], [`report/${report}`, 'fit report words'], [`alert/${alert}`, 'fit_chi'], ['people', 'fit_ada'], [`person/${b}`, 'fit_bola'],
      ['hosts', 'fit I listen well'], ['hosts/done', ''], ['hosts/all', 'ppl_app1'], ['messages/appeals', ''], ['messages/appeals-done', ''], ['messages/help', 'fit question words'], ['messages/help-done', ''],
      ['groups', 'Fit club'], ['groups/times', 'Fit evening'], ['settings', 'fit_ada'], ['team', 'Owner'], ['record', 'Paused']];
    for (const [to, words] of pages) {
      const text = await go(to);
      const bad = /That didn’t open|Something went wrong|undefined|\[object|NaN|Invalid Date/.test(text);
      assert(text.includes(words) && !bad, `${to}: ${text.slice(0, 300)} ${broken.join('; ')}`);
    }
  });

  await check('and its buttons work there', async () => {
    await go(`report/${report}`);
    await press("I'm on it");
    await press('Read them');
    assert(main().includes('fit private words'));
    await press('Pause');
    fill('Which rule?', 'hate');
    fill('Note for the team', 'fit note');
    await press('Pause fit_bola');
    assert.strictEqual((await db.query('select status from public.reports where id = $1', [report])).rows[0].status, 'actioned');
    await go(`person/${b}`);
    await press('Undo this');
    fill('Why?', 'fit undo');
    await press('Undo it');
    assert.strictEqual((await db.query('select 1 from public.bans where user_id = $1', [b])).rows.length, 0);
    await go('hosts');
    await press('Approve', card('fit_ada'));
    assert.strictEqual((await db.query('select 1 from public.hosts where user_id = $1', [a])).rows.length, 1);
    await go('messages/help');
    fill('Reply', 'fit reply', card('fit question words'));
    await press('Send reply', card('fit question words'));
    await go('groups');
    await press('Take it down', card('Fit club'));
    fill('Which rule?', 'scam', card('Fit club'));
    fill('Note for the team', 'fit down', card('Fit club'));
    await press('Take it down', card('Fit club'));
    await go('settings');
    await press('Save the time');
    assert.strictEqual((await as(a, 'select * from public.my_team_notes()')).rows.length, 3);
    assert.deepStrictEqual(broken, []);
  });
  window.close();
};
