// The admin's pages. Everything someone typed is put on the page as text, never as HTML.
(function () {
  'use strict';
  const W = window.AdminWords;
  const config = window.CIRCLES_ADMIN || {};
  const live = !!(config.url && config.key);
  const api = live ? window.AdminLive(config) : window.AdminSample();
  const PAGE = 30;
  const COUNTS_MS = 20000;
  const IDLE_MS = 30 * 60000;

  // Building blocks ------------------------------------------------------------------------------------------------
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    add(el, children);
    return el;
  }
  function add(el, children) {
    for (const c of children.flat(9)) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
    return el;
  }
  const put = (el, ...children) => { el.replaceChildren(); return add(el, children); };
  const p = (text, cls) => h('p', { class: cls }, text);
  const chip = (text, cls) => h('span', { class: `chip ${cls || ''}` }, text);
  const link = (text, href, cls) => h('a', { href: `#/${href}`, class: cls }, text);
  const card = (...children) => h('section', { class: 'card' }, ...children);
  const title = (text) => h('h2', {}, text);

  const DAY = 86400000;
  const clock = (d) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const full = (at) => new Date(at).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const day = (at) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  function ago(at) {
    const ms = Date.now() - new Date(at).getTime();
    if (ms < 60000) return 'just now';
    if (ms < 3600000) return `${Math.floor(ms / 60000)} min ago`;
    if (ms < DAY) { const n = Math.floor(ms / 3600000); return n === 1 ? '1 hour ago' : `${n} hours ago`; }
    if (ms < 7 * DAY) { const n = Math.floor(ms / DAY); return n === 1 ? 'yesterday' : `${n} days ago`; }
    return day(at);
  }
  const time = (at) => h('time', { datetime: at, title: full(at) }, ago(at));
  const count = (n, one, many) => `${n} ${Number(n) === 1 ? one : many || `${one}s`}`;
  const banWords = (b) => (b ? (b.until ? `Paused until ${full(b.until)}` : 'Account closed') : null);

  // A button that can't be pressed twice while it works.
  function button(text, onPress, cls) {
    const b = h('button', { type: 'button', class: cls || 'quiet' }, text);
    b.addEventListener('click', async () => {
      if (b.disabled) return;
      b.disabled = true;
      try { await onPress(b); } finally { b.disabled = false; }
    });
    return b;
  }
  let fields = 0;
  function field(label, input, help) {
    const id = `f${(fields += 1)}`;
    input.id = id;
    if (help) input.setAttribute('aria-describedby', `${id}h`);
    return h('div', { class: 'field' }, h('label', { for: id }, label), input, help ? h('p', { class: 'help', id: `${id}h` }, help) : null);
  }
  const area = (max, value) => h('textarea', { rows: 3, maxlength: max, value: value || '' });
  const text = (props) => h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', ...props });
  const choose = (options, value) => h('select', {}, options.map(([v, words]) => h('option', { value: v, selected: v === value }, words)));
  const rulePicker = (value) => choose([['', 'Choose a rule'], ...Object.entries(W.rules)], value || '');
  const problem = () => h('p', { class: 'problem', role: 'alert' });

  let toastTimer = null;
  function toast(words) {
    const el = document.getElementById('toast');
    clearTimeout(toastTimer);
    put(el, words);
    el.className = 'on';
    toastTimer = setTimeout(() => { el.className = ''; el.replaceChildren(); }, 6000);
  }

  // Runs one change on the server, and says what happened.
  async function change(fn, args, done) {
    const r = await api.server({ action: 'do', fn, args });
    const missed = (r && r.missed) || [];
    const more = missed.includes('room') ? " But the voice server didn't answer, so check Live rooms to see if they're still in one." : missed.includes('alert') ? " Their phone couldn't be told, but they'll see it in the app." : '';
    toast(done + more);
    void refreshCounts();
  }

  // A long list, a page at a time. `get(key)` asks for what comes after `key`.
  function list({ get, row, empty, keyOf, cls }) {
    const items = h('div', { class: cls || 'list' });
    const foot = h('div', { class: 'more' });
    const box = h('div', {}, items, foot);
    let key = null;
    let shown = 0;
    async function next() {
      put(foot, p('Loading…', 'soft'));
      try {
        const got = await get(key, shown);
        const rows = Array.isArray(got) ? got : got.items;
        for (const x of rows) items.append(row(x));
        shown += rows.length;
        if (rows.length > 0) key = keyOf ? keyOf(rows[rows.length - 1]) : rows[rows.length - 1].key;
        put(foot, shown === 0 ? p(empty, 'empty') : rows.length >= PAGE ? button('Show more', next) : null);
      } catch (e) {
        if (stopped(e)) return;
        put(foot, p(W.say(e), 'problem'), button('Try again', next));
      }
    }
    box.ready = next();
    return box;
  }

  // Tabs that live in the address, so Back works.
  const tabs = (now, all) => h('nav', { class: 'tabs', 'aria-label': 'On this page' }, all.map(([href, words, n]) =>
    h('a', { href: `#/${href}`, 'aria-current': href === now ? 'page' : null }, words, n ? h('span', { class: 'count' }, n) : null)));

  // Who's signed in ---------------------------------------------------------------------------------------------------
  let me = null;
  let counts = {};
  const can = (...needs) => !!me && needs.some((n) => me.can.includes(n));
  // Signed out, or the second step has run out: back to the start, whatever page this was.
  function stopped(e) {
    if (e && ['signed_out', 'not_admin', 'need_code'].includes(e.code)) { me = null; void start(e.code === 'signed_out' ? 'You were signed out. Sign in again.' : W.say(e)); return true; }
    return false;
  }

  const PAGES = [
    { id: 'safety', name: 'Safety', may: () => can('safety'), count: () => counts.safety },
    { id: 'people', name: 'People', may: () => can('safety') },
    { id: 'hosts', name: 'Hosts', may: () => can('hosts'), count: () => counts.applications },
    { id: 'messages', name: 'Messages', may: () => can('messages', 'safety'), count: () => (counts.messages || 0) + (counts.appeals || 0) },
    { id: 'rooms', name: 'Live rooms', may: () => can('rooms', 'safety') },
    { id: 'groups', name: 'Groups', may: () => can('rooms', 'safety') },
    { id: 'settings', name: 'Settings', may: () => can('settings') },
    { id: 'team', name: 'Team', may: () => can('owner') },
    { id: 'record', name: 'Record', may: () => true },
  ];

  const app = document.getElementById('app');
  let main = null;
  let menu = null;
  let alarm = null;

  function frame() {
    menu = h('nav', { id: 'menu', 'aria-label': 'Pages' });
    main = h('main', { id: 'main', tabindex: '-1' });
    alarm = h('div', { id: 'alarm' });
    const open = h('button', { type: 'button', class: 'quiet open-menu', 'aria-expanded': 'false', 'aria-controls': 'menu' }, 'Menu');
    open.addEventListener('click', () => { const on = !document.body.classList.contains('menu-open'); document.body.classList.toggle('menu-open', on); open.setAttribute('aria-expanded', String(on)); });
    put(app,
      api.sample ? sampleBar() : null,
      h('header', {}, h('a', { href: '#/', class: 'brand' }, 'Circles', h('span', {}, 'admin')), open),
      h('div', { class: 'body' }, h('div', { class: 'side' }, menu, h('div', { class: 'who' }, p(me.name, 'strong'), p(me.role === 'owner' ? 'Owner' : 'Admin', 'soft'),
        api.sample ? null : button('Sign out', async () => { await api.signOut(); me = null; await start(); }))), h('div', { class: 'content' }, alarm, main)));
    drawMenu();
  }
  function sampleBar() {
    const pick = choose(api.people.map((x) => [x.id, x.label]), me.id);
    pick.addEventListener('change', async () => { api.become(pick.value); me = await api.rpc('admin_me'); counts = {}; frame(); if (location.hash === '#/' || !location.hash) await show(); else location.hash = '#/'; void refreshCounts(); });
    pick.setAttribute('aria-label', 'See it as');
    return h('div', { class: 'sample' }, h('span', {}, h('strong', {}, 'Sample data.'), ' Nobody here is real and nothing is saved.'), h('label', {}, 'See it as ', pick));
  }
  function drawMenu() {
    if (!menu) return;
    const now = location.hash.split('/')[1] || (PAGES.find((x) => x.may()) || {}).id;
    put(menu, PAGES.filter((x) => x.may()).map((x) => {
      const n = x.count ? Number(x.count() || 0) : 0;
      return h('a', { href: `#/${x.id}`, 'aria-current': x.id === now ? 'page' : null }, x.name, n > 0 ? h('span', { class: 'count', 'aria-label': `${n} waiting` }, n > 99 ? '99+' : n) : null);
    }));
  }

  // Every 20 seconds: what's waiting, and whether someone pressed danger.
  let lastDanger = 0;
  async function refreshCounts() {
    if (!me) return;
    try { counts = (await api.rpc('admin_counts')) || {}; } catch (e) { if (!stopped(e) && alarm && e.code === 'offline') put(alarm, p("You're offline, so new alerts can't show here.", 'warning')); return; }
    drawMenu();
    const n = Number(counts.danger || 0);
    document.title = n > 0 ? `(${n}) DANGER · Circles admin` : 'Circles admin';
    if (alarm) put(alarm, n > 0 ? h('a', { href: '#/safety', class: 'danger-bar', role: 'alert' }, n === 1 ? 'Someone pressed danger. Nobody has looked yet.' : `${n} danger alerts nobody has looked at yet.`) : null);
    if (n > lastDanger) beep();
    lastDanger = n;
  }
  function beep() {
    try {
      const sound = new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.25, 0.5].forEach((at) => { const o = sound.createOscillator(); o.connect(sound.destination); o.frequency.value = 880; o.start(sound.currentTime + at); o.stop(sound.currentTime + at + 0.15); });
    } catch { /* No sound until the page has been touched. The bar and the tab's title still show it. */ }
  }

  // Signing in ----------------------------------------------------------------------------------------------------------------
  function gate(heading, line, ...children) {
    menu = main = alarm = null;
    document.title = 'Circles admin';
    put(app, h('main', { class: 'gate' }, h('div', { class: 'brand' }, 'Circles', h('span', {}, 'admin')), h('h1', { tabindex: '-1' }, heading), line ? p(line, 'soft') : null, ...children));
  }
  // Enter sends the form, like anywhere else.
  function form(submitWords, inputs, onSend) {
    const err = problem();
    const b = h('button', { type: 'submit', class: 'main' }, submitWords);
    const f = h('form', {}, inputs, err, b);
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (b.disabled) return;
      b.disabled = true;
      put(err);
      try { await onSend(); } catch (x) { put(err, W.say(x)); } finally { b.disabled = false; }
    });
    return f;
  }
  const codeInput = () => text({ inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 10 });

  async function start(note) {
    if (!api.signedIn()) return signInPage(note);
    try {
      const who = await api.rpc('admin_me');
      if (!who) { await api.signOut(); return signInPage(W.errors.not_admin); }
      if (!who.code) return await secondStepPage(note);
      me = who;
    } catch (e) {
      if (e.code === 'signed_out') return signInPage(note || 'You were signed out. Sign in again.');
      return gate('Circles admin', W.say(e), button('Try again', () => start(), 'main'));
    }
    frame();
    await show();
    void refreshCounts();
  }
  function signInPage(note) {
    const email = text({ type: 'email', autocomplete: 'username', required: true });
    const password = h('input', { type: 'password', autocomplete: 'current-password', required: true });
    gate('Sign in', note, form('Sign in', [field('Email', email), field('Password', password)], async () => { await api.signIn(email.value.trim(), password.value); await start(); }),
      button('First time here, or forgot your password?', firstTimePage));
  }
  function firstTimePage() {
    const email = text({ type: 'email', autocomplete: 'username', required: true });
    const code = codeInput();
    const password = h('input', { type: 'password', autocomplete: 'new-password', minlength: 12, required: true });
    gate('Choose a password', 'Ask the owner for a sign-in code. It works once.',
      form('Carry on', [field('Email', email), field('Sign-in code', code), field('New password', password, 'At least 12 letters or numbers. Use one you use nowhere else.')], async () => {
        if (password.value.length < 12) throw { code: 'weak_password' };
        // A code works once: if only the password was refused, don't ask for the code again.
        if (!api.signedIn()) await api.signInWithCode(email.value.trim(), code.value.replace(/\s/g, ''));
        await api.setPassword(password.value);
        await start();
      }),
      button('Back to sign in', async () => { await api.signOut(); signInPage(); }));
  }
  async function secondStepPage(note) {
    const step = await api.secondStep();
    const code = codeInput();
    const send = form('Carry on', [field('6-digit code', code)], async () => { await api.enterCode(step.id, code.value.replace(/\s/g, '')); await start(); });
    const out = button('Sign out', async () => { await api.signOut(); signInPage(); });
    if (step.qr) {
      gate('Set up your second step', 'This keeps the admin closed even if someone learns your password.',
        h('ol', { class: 'steps' }, h('li', {}, 'On your phone, open an authenticator app, like Google Authenticator.'), h('li', {}, 'Add an account and scan this picture.'), h('li', {}, 'Type the 6 digits it shows.')),
        h('img', { class: 'qr', src: step.qr, alt: 'The picture to scan with your authenticator app' }),
        h('details', {}, h('summary', {}, "Can't scan it?"), p('Type this into the app instead:'), h('code', {}, step.secret)), send, out);
    } else gate('Enter your code', note || 'Open your authenticator app and type the 6 digits for Circles admin.', send, out);
    code.focus();
  }

  // Safety ----------------------------------------------------------------------------------------------------------------------
  function caseRow(x) {
    const about = x.member || (x.danger ? 'Not known who' : x.reason === 'room' ? 'A room' : 'Someone who left Circles');
    return h('a', { class: `row ${x.danger || x.reason === 'danger' ? 'is-danger' : x.urgent ? 'is-urgent' : ''}`, href: `#/${x.report_id ? `report/${x.report_id}` : `alert/${x.alert_id}`}` },
      h('span', { class: 'row-main' }, h('strong', {}, x.danger ? 'Danger pressed' : W.reasons[x.reason] || x.reason), h('span', {}, x.danger ? (x.worried_about ? `Worried about ${x.worried_about}` : x.member ? `Because of ${x.member}` : 'For themselves') : about)),
      h('span', { class: 'chips' },
        x.mistake ? chip('Pressed by mistake') : null, x.late ? chip('Waiting too long', 'red') : null, x.reporters > 1 ? chip(`${x.reporters} people reported them`, 'orange') : null,
        x.has_messages ? chip('Private messages') : null, x.claimed_name && !x.done_at ? chip(x.claimed_by_me ? "You're on it" : `${x.claimed_name} is on it`, 'green') : null, x.status === 'dismissed' ? chip('Nothing wrong') : null, x.status === 'actioned' ? chip('Done', 'green') : null),
      h('span', { class: 'row-end soft' }, time(x.done_at || x.at)));
  }
  function safetyPage(show) {
    const done = show === 'done';
    const pick = choose([['', 'Every reason'], ...Object.entries(W.reasons)], '');
    const box = h('div', {});
    const about = h('div', {});
    const draw = () => put(box, list({ empty: done ? 'Nothing here yet.' : 'Nothing waiting. All clear.', row: caseRow, get: async (key, shown) => {
      const r = await api.rpc('admin_inbox', { p_show: done ? 'done' : 'open', p_reason: pick.value || null, p_offset: shown, p_limit: PAGE });
      if (Number(r.about_you) > 0) put(about, p(`${count(r.about_you, 'report is', 'reports are')} about you. Another admin has to handle ${Number(r.about_you) === 1 ? 'it' : 'them'}.`, 'warning'));
      return r.items;
    } }));
    pick.addEventListener('change', draw);
    draw();
    return page('Safety', 'Danger first, then anything about under 18s or sexual talk, then the people most others reported.',
      tabs(done ? 'safety/done' : 'safety', [['safety', 'Waiting', counts.safety], ['safety/done', 'Done']]), about, field('Show', pick), box);
  }

  const pastList = (past) => [
    past.actions.length ? h('ul', { class: 'plain' }, past.actions.map((a) => h('li', {}, h('strong', {}, W.kinds[a.kind] || a.kind), a.rule ? ` for ${W.rules[a.rule].toLowerCase()}` : '', `, by ${a.admin}, `, time(a.at), a.undone_at ? ' (undone)' : '', a.note ? h('span', { class: 'said' }, a.note) : null))) : null,
    past.reports.length ? h('ul', { class: 'plain' }, past.reports.map((r) => h('li', {}, can('safety') ? link(W.reasons[r.reason] || r.reason, `report/${r.id}`) : W.reasons[r.reason] || r.reason, ', ', time(r.at), { open: ', waiting', reviewing: ', someone is on it', actioned: ', acted on', dismissed: ', nothing wrong' }[r.status]))) : null,
    past.removals.length ? h('ul', { class: 'plain' }, past.removals.map((r) => h('li', {}, `Taken out of ${r.room ? `"${r.room}"` : 'a room'} for ${(W.removalReasons[r.reason] || r.reason).toLowerCase()}, `, time(r.at)))) : null,
    !past.actions.length && !past.reports.length && !past.removals.length ? p('Nothing else in their past.', 'soft') : null,
  ];

  // What can be done about someone. `about`: { member, name, report, alert, host, rule, banned }
  function actions(about, after) {
    const box = h('div', { class: 'act' });
    const open = (kind) => {
      const err = problem();
      const rule = rulePicker(about.rule);
      const note = area(1000);
      const hours = choose([['24', '24 hours'], ['168', '7 days'], ['720', '30 days']], '24');
      const message = area(1000, kind === 'warn' ? 'If it happens again, your account may be paused.' : 'You can no longer host. You can still use Circles like everyone else.');
      const felt = kind !== 'dismiss' && kind !== 'note';
      const words = { dismiss: 'Close it: nothing wrong', warn: `Send ${about.name} a warning`, pause: `Pause ${about.name}`, close: `Close ${about.name}'s account`, stop_hosting: `Stop ${about.name} hosting`, note: 'Save the note' }[kind];
      const done = { dismiss: 'Closed. Nothing wrong.', warn: `${about.name} will see the warning next time they open Circles.`, pause: `${about.name} is paused and out of any room.`, close: `${about.name}'s account is closed.`, stop_hosting: `${about.name} can no longer host.`, note: 'Note saved.' }[kind];
      const go = button(words, async () => {
        put(err);
        try {
          await change('admin_act', { p_act: kind, p_member: about.member || null, p_report: about.report || null, p_alert: about.alert || null, p_rule: felt ? rule.value || null : null, p_hours: kind === 'pause' ? Number(hours.value) : null, p_note: note.value.trim(), p_message: kind === 'warn' || kind === 'stop_hosting' ? message.value : null }, done);
          after(kind);
        } catch (e) { if (!stopped(e)) put(err, W.say(e)); }
      }, kind === 'close' || kind === 'pause' || kind === 'stop_hosting' ? 'red' : 'main');
      put(box, h('div', { class: 'panel' },
        felt ? field('Which rule?', rule, `${about.name} sees this.`) : null, kind === 'pause' ? field('For how long?', hours, 'They are taken out of any room now, and can appeal.') : null,
        kind === 'close' ? p('They are taken out of any room and can’t come back with this account, this nickname or this phone. They can appeal.', 'warning') : null,
        kind === 'warn' || kind === 'stop_hosting' ? field('What they read', message) : null,
        field('Note for the team', note, `Why. ${felt ? `${about.name} never sees this.` : 'Only the team sees this.'}`), err, h('div', { class: 'buttons' }, go, button('Back', () => first()))));
      (felt ? rule : note).focus();
    };
    const first = () => put(box, h('div', { class: 'buttons' },
      about.report || about.alert ? button('Nothing wrong', () => open('dismiss'), 'quiet') : null,
      about.member ? [button('Warn', () => open('warn')), about.closed ? null : button('Pause', () => open('pause')),
        can('close') && !about.closed ? button('Close account', () => open('close')) : null, about.host ? button('Stop hosting', () => open('stop_hosting')) : null] : null,
      about.report || about.member ? button('Add a note', () => open('note')) : null));
    first();
    return box;
  }

  async function reportPage(id, alertId) {
    const r = await api.rpc('admin_report', { p_report: id ? Number(id) : null, p_alert: alertId || null });
    const open = r.status === 'open' || r.status === 'reviewing';
    const reload = () => show();
    const claim = (on) => async () => { try { await api.rpc('admin_claim', { p_report: r.report_id, p_alert: r.alert_id, p_on: on }); toast(on ? "You're on it. Other admins can see that." : 'Let go.'); void refreshCounts(); await reload(); } catch (e) { if (!stopped(e)) { toast(W.say(e)); await reload(); } } };
    const danger = r.danger;
    const person = r.member_id ? link(r.member || 'Someone', `person/${r.member_id}`) : r.member || (danger ? 'They didn’t say who' : r.reason === 'room' ? 'The whole room' : 'They deleted their account');

    const messages = h('div', {});
    if (Number(r.messages) > 0) put(messages, p(`${count(r.messages, 'private message')} came with this report. Opening them is written in the record.`), button('Read them', async () => {
      try {
        const got = await api.rpc('admin_report_messages', { p_report: r.report_id });
        put(messages, h('div', { class: 'chat' }, got.map((m) => h('div', { class: `said-by ${m.by_reporter ? 'reporter' : ''} ${m.reported ? 'reported' : ''}` }, h('span', { class: 'soft' }, m.by_reporter ? r.reporter || 'Reporter' : r.member || 'Them', ', ', time(m.at), m.reported ? ', the one reported' : '', m.taken_back ? ', taken back' : ''), p(m.body)))));
      } catch (e) { if (!stopped(e)) toast(W.say(e)); }
    }));
    const photos = h('div', {});
    if (/ photos? by /.test(r.evidence || '')) put(photos, button('See the photos', async () => {
      try {
        const got = await api.server({ action: 'photos', reportId: r.report_id });
        put(photos, got.photos.length ? h('div', { class: 'photos' }, got.photos.map((src) => h('img', { src, alt: 'A photo from the table', loading: 'lazy' }))) : p('The photos are gone. They are deleted about 3 hours after a room.', 'soft'));
      } catch (e) { if (!stopped(e)) toast(W.say(e)); }
    }));

    return page(danger ? 'Someone pressed danger' : W.reasons[r.reason] || r.reason, null,
      h('div', { class: 'chips' }, r.urgent && open ? chip('Urgent', 'red') : null, r.also_reasons.map((x) => chip(`Also: ${W.reasons[x] || x}`)), open ? null : chip(r.status === 'dismissed' ? 'Closed: nothing wrong' : 'Done', 'green'), r.claimed_name ? chip(open ? (r.claimed_by_me ? "You're on it" : `${r.claimed_name} is on it`) : `By ${r.claimed_name}`, 'green') : null),
      open && !r.claimed_by_me ? h('div', { class: 'buttons' }, button(danger ? "I've seen it. I'm on it" : "I'm on it", claim(true), 'main')) : open ? h('div', { class: 'buttons' }, button('Let someone else take it', claim(false))) : null,
      danger ? card(title('What we know'), h('dl', {},
        h('dt', {}, 'Who pressed'), h('dd', {}, r.reporter_id ? link(danger.presser || 'Someone', `person/${r.reporter_id}`) : 'They deleted their account'),
        h('dt', {}, 'Who may be in danger'), h('dd', {}, danger.worried_about_id ? link(danger.worried_about || 'Someone', `person/${danger.worried_about_id}`) : 'The person who pressed'),
        h('dt', {}, 'Because of'), h('dd', {}, person),
        h('dt', {}, 'Your phones'), h('dd', {}, danger.alerted_at ? ['Rang ', time(danger.alerted_at)] : 'No phone rang. Check Settings.'),
        danger.blocked ? [h('dt', {}, 'Blocked'), h('dd', {}, 'They have blocked this person.')] : null,
        danger.mistake_at ? [h('dt', {}, 'Then'), h('dd', {}, 'They said it was pressed by mistake.')] : null)) : null,
      card(title(danger ? 'The room' : 'What happened'), h('dl', {},
        danger ? null : [h('dt', {}, 'About'), h('dd', {}, person, r.member_host ? chip('Host', 'orange') : null, r.member_ban ? chip(banWords(r.member_ban), 'red') : null)],
        h('dt', {}, 'Sent'), h('dd', {}, full(r.at)),
        h('dt', {}, 'Where'), h('dd', {}, r.room ? [`${r.room.title || 'A room'} (${W.doors[r.room.door] || r.room.door})`, r.room.open ? chip('Open now', 'green') : chip('Ended')] : 'Not in a room')),
        r.details ? h('blockquote', {}, r.details) : p('They wrote nothing.', 'soft'), r.evidence ? h('blockquote', { class: 'evidence' }, r.evidence) : null, photos, messages),
      r.here && r.here.length ? card(title('Also in the room then'), h('div', { class: 'chips' }, r.here.map((x) => h('a', { class: 'chip', href: `#/person/${x.id}` }, x.name || 'Someone')))) : null,
      open ? card(title('What to do'), danger && !r.member_id ? p('Nobody is named as the danger, so there is nobody to warn or pause. If you find out who it is, open their page from People.', 'soft') : null,
        actions({ member: r.member_id, name: r.member || 'them', report: r.report_id, alert: r.report_id ? null : r.alert_id, host: r.member_host, rule: W.ruleFor[r.reason], closed: r.member_ban && !r.member_ban.until }, (kind) => { if (kind === 'note') void reload(); else location.hash = '#/safety'; }))
        : card(title('What was done'), r.actions.length ? r.actions.map((a) => h('div', { class: 'done' }, p([W.kinds[a.kind] || a.kind, `, by ${a.admin}`].join('')), a.note ? h('blockquote', {}, a.note) : null, a.undone_at ? p('Undone', 'soft') : W.undoable(a.kind) ? undoButton(a.id, reload) : null)) : p('Nothing was written down.', 'soft')),
      r.member_id ? card(title('Their past, 90 days'), pastList(r.past)) : null,
      danger ? null : card(title('Who reported it'), r.reporter_id ? [h('p', {}, link(r.reporter || 'Someone', `person/${r.reporter_id}`)), p(`${count(r.reporter_sent, 'report')} sent so far. ${Number(r.reporter_dismissed) ? `${r.reporter_dismissed} had nothing wrong.` : ''} Never tell anyone who reported them.`, 'soft')] : p('They deleted their account.', 'soft')));
  }
  function undoButton(id, after) {
    const box = h('div', {});
    const first = () => put(box, button('Undo this', () => {
      const note = area(1000); const err = problem();
      put(box, h('div', { class: 'panel' }, field('Why?', note, 'It goes in the record.'), err, h('div', { class: 'buttons' }, button('Undo it', async () => {
        put(err);
        try { await change('admin_undo', { p_action: id, p_note: note.value.trim() }, 'Undone.'); await after(); } catch (e) { if (!stopped(e)) put(err, W.say(e)); }
      }, 'main'), button('Back', first))));
      note.focus();
    }));
    first();
    return box;
  }

  // People --------------------------------------------------------------------------------------------------------------------------
  function searchList(label, filters, draw) {
    const find = text({ type: 'search', placeholder: 'First letters of a nickname' });
    const pick = choose(filters, filters[0][0]);
    const box = h('div', {});
    let timer = null;
    const go = () => put(box, draw(find.value.trim(), pick.value));
    find.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(go, 300); });
    pick.addEventListener('change', () => { find.value = ''; go(); });
    go();
    return [h('div', { class: 'finders' }, field(label, find), field('Show', pick)), box];
  }
  function peoplePage() {
    return page('People', null, searchList('Find someone', [['all', 'Everyone, newest first'], ['reported', 'With reports waiting'], ['paused', 'Paused'], ['closed', 'Closed'], ['hosts', 'Hosts']], (words, filter) =>
      list({ empty: words ? 'Nobody has a nickname that starts like that.' : 'Nobody here.', get: (key) => api.rpc('admin_people', { p_search: words, p_filter: filter, p_key: key, p_limit: PAGE }), row: (x) =>
        h('a', { class: 'row', href: `#/person/${x.id}` }, h('span', { class: 'row-main' }, h('strong', {}, x.nickname || 'No nickname yet'), x.was ? h('span', {}, `Was ${x.was}`) : null),
          h('span', { class: 'chips' }, x.host ? chip('Host', 'orange') : null, x.ban ? chip(x.ban.until ? 'Paused' : 'Closed', 'red') : null, Number(x.reports) ? chip(count(x.reports, 'report')) : null),
          h('span', { class: 'row-end soft' }, `Joined ${day(x.joined_at)}`)) })));
  }
  async function personPage(id) {
    const x = await api.rpc('admin_person', { p_user: id });
    const name = x.nickname || 'Someone';
    const reload = () => show();
    const birth = () => {
      const box = h('div', {});
      const first = () => put(box, button('Their birth date is wrong', () => {
        const date = h('input', { type: 'date' }); const note = area(1000); const err = problem();
        put(box, h('div', { class: 'panel' }, field('The right date', date), field('Note for the team', note, 'How you know. The date itself is never kept in the record.'), err, h('div', { class: 'buttons' }, button('Change it', async () => {
          put(err);
          try { await api.rpc('admin_fix_birth_date', { p_user: id, p_date: date.value || null, p_note: note.value.trim() }); toast('Changed.'); await reload(); } catch (e) { if (!stopped(e)) put(err, W.say(e)); }
        }, 'main'), button('Back', first))));
      }));
      first();
      return box;
    };
    return page(name, null,
      h('div', { class: 'chips' }, x.ban ? chip(banWords(x.ban), 'red') : chip('Active', 'green'), x.host ? chip(x.host.kind === 'professional' ? 'Professional host' : 'Host', 'orange') : null, x.team ? chip('On the team') : null, x.adult === true ? chip('18 or over') : x.adult === false ? chip('Under 18', 'red') : chip('Age not asked yet')),
      card(h('dl', {}, h('dt', {}, 'Joined'), h('dd', {}, day(x.joined_at)),
        x.old_nicknames.length ? [h('dt', {}, 'Used to be'), h('dd', {}, x.old_nicknames.map((n) => n.nickname).join(', '))] : null,
        x.ban ? [h('dt', {}, 'Because of'), h('dd', {}, x.ban.reason, x.ban.from_mark ? ' (they came back on the phone of a closed account)' : '')] : null,
        h('dt', {}, 'Reports they sent'), h('dd', {}, `${x.reports_sent}${Number(x.reports_sent_dismissed) ? `, ${x.reports_sent_dismissed} with nothing wrong` : ''}`),
        x.host ? [h('dt', {}, 'Rooms hosted'), h('dd', {}, x.host.rooms)] : null), can('owner') && x.adult !== null ? birth() : null),
      can('safety') ? card(title('What to do'), x.ban && x.ban.action ? undoButton(x.ban.action, reload) : null,
        actions({ member: id, name, host: !!x.host, closed: x.ban && !x.ban.until }, () => void reload())) : null,
      card(title('Their past'), pastList(x.past)),
      x.notes.length ? card(title('What we sent them'), h('ul', { class: 'plain' }, x.notes.map((n) => h('li', {}, h('strong', {}, { warning: 'Warning', appeal: 'Answer to an appeal', reply: 'Message' }[n.kind]), ', ', time(n.at), n.seen_at ? ', read' : ', not opened yet', h('span', { class: 'said' }, n.body))))) : null,
      p('Their friends, saves, private chats and birth date are never shown here, and neither is a support room.', 'soft small'));
  }

  // Hosts ------------------------------------------------------------------------------------------------------------------------------
  const hostTabs = (now) => tabs(now, [['hosts', 'Waiting', counts.applications], ['hosts/done', 'Answered'], ['hosts/all', 'All hosts']]);
  function applicationCard(x, done) {
    const pro = x.kind === 'professional';
    const el = card(h('div', { class: 'card-top' }, h('h2', {}, can('safety') || can('hosts') ? link(x.member || 'Someone', `person/${x.member_id}`) : x.member), h('span', { class: 'soft' }, time(x.at))),
      h('div', { class: 'chips' }, chip(pro ? 'Professional' : 'Trained listener', 'orange'), done ? chip({ approved: 'Approved', needs_changes: 'Asked for changes', rejected: 'Said no' }[x.status], x.status === 'approved' ? 'green' : '') : null,
        Number(x.reports) ? chip(count(x.reports, 'report'), 'red') : null, Number(x.actions) ? chip(`Warned or paused ${count(x.actions, 'time')}`, 'red') : null, Number(x.times_before) ? chip(`Applied ${count(x.times_before, 'time')} before`) : null, x.paused ? chip('Paused now', 'red') : null),
      h('dl', {}, h('dt', {}, 'What people will read'), h('dd', {}, x.intro), h('dt', {}, 'Why they want to host'), h('dd', {}, x.why), h('dt', {}, 'Talks about'), h('dd', {}, x.topics.join(', ')), h('dt', {}, 'Languages'), h('dd', {}, x.languages.join(', ')),
        pro ? [h('dt', {}, 'Real name'), h('dd', {}, x.full_name), h('dt', {}, 'Credential'), h('dd', {}, x.credential), h('dt', {}, 'Given by'), h('dd', {}, x.issuing_body), h('dt', {}, 'Licence number'), h('dd', {}, x.licence_number)] : null,
        done && x.review_note ? [h('dt', {}, 'What we said'), h('dd', {}, x.review_note)] : null));
    if (done) return el;
    if (x.own) return add(el, [p('This is your own application, so another admin has to look at it.', 'warning')]);
    const box = h('div', { class: 'act' });
    const send = async (decision, note, checked, where, err) => {
      put(err);
      try { await change('admin_review', { p_id: x.id, p_decision: decision, p_note: note || null, p_checked: checked, p_checked_where: where || null }, decision === 'approve' ? `${x.member} is a host now.` : `${x.member} will see your note.`); el.remove(); } catch (e) { if (!stopped(e)) put(err, W.say(e)); }
    };
    const first = () => {
      const err = problem();
      put(box, err, h('div', { class: 'buttons' }, button('Approve', () => (pro ? licence() : send('approve', null, false, null, err)), 'main'), button('Ask for changes', () => reply('changes')), button('Say no', () => reply('reject'))));
    };
    const licence = () => {
      const tick = h('input', { type: 'checkbox' }); const where = text({ maxlength: 200, autocapitalize: 'sentences' }); const err = problem();
      put(box, h('div', { class: 'panel' }, h('label', { class: 'tick' }, tick, 'I looked up this licence, and the name and number match.'), field('Where did you check?', where, 'For example, the public register of the body that gave it.'), err, h('div', { class: 'buttons' }, button('Approve', () => send('approve', null, tick.checked, where.value.trim(), err), 'main'), button('Back', first))));
    };
    const reply = (kind) => {
      const note = area(500); const err = problem();
      put(box, h('div', { class: 'panel' }, field(kind === 'changes' ? 'What should they change?' : 'What should we tell them?', note, `${x.member} reads this.`), err, h('div', { class: 'buttons' }, button(kind === 'changes' ? 'Ask for changes' : 'Say no', () => send(kind, note.value.trim(), false, null, err), 'main'), button('Back', first))));
      note.focus();
    };
    first();
    return add(el, [box]);
  }
  function hostCard(x) {
    const box = h('div', { class: 'act' });
    const turn = (off) => {
      const note = area(1000); const err = problem();
      put(box, h('div', { class: 'panel' }, off ? p('They stay a host in group support rooms. Sessions people booked with them are cancelled, and those people are told.', 'soft') : null, field('Note for the team', note), err, h('div', { class: 'buttons' }, button(off ? 'Turn it off' : 'Turn it on', async () => {
        put(err);
        try { await change('admin_host_one_on_one', { p_user: x.id, p_blocked: off, p_note: note.value.trim() }, off ? 'One-on-one is off for them.' : 'One-on-one is on again for them.'); await show(); } catch (e) { if (!stopped(e)) put(err, W.say(e)); }
      }, 'main'), button('Back', first))));
    };
    const first = () => put(box, x.own ? p('This is you.', 'soft') : h('div', { class: 'buttons' }, button(x.one_on_one_blocked ? 'Turn one-on-one on' : 'Turn one-on-one off', () => turn(!x.one_on_one_blocked)), button('Stop hosting', () => put(box, stopHosting(x, first)))));
    first();
    return card(h('div', { class: 'card-top' }, h('h2', {}, link(x.nickname, `person/${x.id}`)), h('span', { class: 'soft' }, `Since ${day(x.since)}`)),
      h('div', { class: 'chips' }, chip(x.kind === 'professional' ? 'Professional' : 'Trained listener', 'orange'), x.paused ? chip('Paused', 'red') : null, Number(x.reports_open) ? chip(`${count(x.reports_open, 'report')} waiting`, 'red') : null, Number(x.reports_upheld) ? chip(`${count(x.reports_upheld, 'report')} acted on`, 'red') : null, x.one_on_one_blocked ? chip('One-on-one off') : x.trusted ? chip('Can do one-on-one', 'green') : null),
      h('dl', {}, x.full_name ? [h('dt', {}, 'Real name'), h('dd', {}, `${x.full_name}${x.credential ? `, ${x.credential}` : ''}`)] : null, h('dt', {}, 'Rooms hosted'), h('dd', {}, x.rooms), h('dt', {}, 'Last hosted'), h('dd', {}, x.last_day ? day(x.last_day) : 'Not yet'), x.rating ? [h('dt', {}, 'Rating'), h('dd', {}, `${x.rating} out of 5`)] : null), box);
  }
  function stopHosting(x, back) {
    const rule = rulePicker('host'); const note = area(1000); const message = area(1000, 'You can no longer host. You can still use Circles like everyone else.'); const err = problem();
    return h('div', { class: 'panel' }, p('Their set times are cancelled, and anyone who booked is told.', 'soft'), field('Which rule?', rule, `${x.nickname} sees this.`), field('What they read', message), field('Note for the team', note, `Why. ${x.nickname} never sees this.`), err,
      h('div', { class: 'buttons' }, button(`Stop ${x.nickname} hosting`, async () => {
        put(err);
        try { await change('admin_act', { p_act: 'stop_hosting', p_member: x.id, p_report: null, p_alert: null, p_rule: rule.value || null, p_hours: null, p_note: note.value.trim(), p_message: message.value }, `${x.nickname} can no longer host.`); await show(); } catch (e) { if (!stopped(e)) put(err, W.say(e)); }
      }, 'red'), button('Back', back)));
  }
  function hostsPage(which) {
    if (which === 'all') {
      return page('Hosts', null, hostTabs('hosts/all'), searchList('Find a host', [['all', 'Everyone, newest first'], ['reported', 'With reports waiting'], ['quiet', 'Quiet for 30 days'], ['listener', 'Trained listeners'], ['professional', 'Professionals']], (words, filter) =>
        list({ cls: 'cards', empty: 'No hosts here.', get: (key) => api.rpc('admin_hosts', { p_search: words, p_filter: filter, p_key: key, p_limit: PAGE }), row: hostCard })));
    }
    const done = which === 'done';
    return page('Hosts', done ? null : 'People who asked to host, longest waiting first.', hostTabs(done ? 'hosts/done' : 'hosts'),
      list({ cls: 'cards', empty: done ? 'Nothing here yet.' : 'Nobody is waiting.', get: (key) => api.rpc('admin_applications', { p_show: done ? 'done' : 'open', p_key: key, p_limit: PAGE }), row: (x) => applicationCard(x, done) }));
  }

  // Messages and appeals ------------------------------------------------------------------------------------------------------------------
  const letterTabs = (now) => tabs(now, [can('safety') ? ['messages/appeals', 'Appeals', counts.appeals] : null, can('safety') ? ['messages/appeals-done', 'Answered appeals'] : null, can('messages') ? ['messages/help', 'Help & contact', counts.messages] : null, can('messages') ? ['messages/help-done', 'Answered'] : null].filter(Boolean));
  function appealCard(x, done) {
    const a = x.action;
    const what = x.kind === 'removal' && x.removal ? `Taken out of ${x.removal.room ? `"${x.removal.room}"` : 'a room'}${x.removal.host ? ` by ${x.removal.host}` : ''} for ${(W.removalReasons[x.removal.reason] || '').toLowerCase()}` : a ? `${W.kinds[a.kind] || a.kind}${a.rule ? ` for ${W.rules[a.rule].toLowerCase()}` : ''}, by ${a.admin}` : { removal: 'Taken out of a room', warning: 'A warning', account: 'A paused or closed account' }[x.kind];
    const el = card(h('div', { class: 'card-top' }, h('h2', {}, link(x.member || 'Someone', `person/${x.member_id}`)), h('span', { class: 'soft' }, time(x.at))),
      h('dl', {}, h('dt', {}, 'What happened'), h('dd', {}, what, a && a.report_id ? [' ', link('See the report', `report/${a.report_id}`)] : null), a && a.note ? [h('dt', {}, 'The team’s note'), h('dd', {}, a.note)] : null, x.ban ? [h('dt', {}, 'Now'), h('dd', {}, banWords(x.ban))] : null),
      h('blockquote', {}, x.body));
    if (done) return add(el, [h('div', { class: 'chips' }, chip(x.changed ? 'We agreed' : 'We kept it', x.changed ? 'green' : '')), h('p', { class: 'soft' }, `${x.answered_by}, `, time(x.answered_at)), h('blockquote', {}, x.reply)]);
    const box = h('div', { class: 'act' });
    const first = () => put(box, a && a.by_me ? p('You made this decision. If there is another admin, let them look at it with fresh eyes.', 'warning') : null, h('div', { class: 'buttons' }, button("They're right", () => answer(true)), button('Keep it', () => answer(false))));
    const answer = (yes) => {
      const reply = area(1000, yes ? 'We looked again, and you were right. We have taken it back. Sorry about that.' : 'We looked again, and our decision stays.'); const err = problem();
      put(box, h('div', { class: 'panel' }, p(yes ? { removal: 'The removal is taken back.', warning: 'The warning is taken back.', account: 'Their account opens again straight away.' }[x.kind] : 'Nothing changes for them.', 'soft'), field('What we tell them', reply), err, h('div', { class: 'buttons' }, button(yes ? 'Take it back and tell them' : 'Keep it and tell them', async () => {
        put(err);
        try { await change('admin_answer_appeal', { p_id: x.id, p_changed: yes, p_reply: reply.value.trim() }, `${x.member || 'They'} will see your answer.`); el.remove(); } catch (e) { if (!stopped(e)) put(err, W.say(e)); }
      }, 'main'), button('Back', first))));
      reply.focus();
    };
    first();
    return add(el, [box]);
  }
  function messageCard(x, done) {
    const el = card(h('div', { class: 'card-top' }, h('h2', {}, x.member_id && can('safety') ? link(x.member || 'Someone', `person/${x.member_id}`) : x.member || 'Someone who left'), h('span', { class: 'soft' }, time(x.at))),
      h('div', { class: 'chips' }, chip({ problem: 'Problem', question: 'Question', idea: 'Idea' }[x.kind], x.kind === 'problem' ? 'orange' : '')), h('blockquote', {}, x.body));
    if (done) return add(el, [h('p', { class: 'soft' }, x.reply ? `${x.answered_by} replied ` : `${x.answered_by} marked it done `, time(x.answered_at)), x.reply ? h('blockquote', {}, x.reply) : null]);
    const reply = area(1000); const err = problem();
    const send = (words) => async () => {
      put(err);
      if (words && !reply.value.trim()) return void put(err, 'Write your reply first.');
      try { await change('admin_answer_message', { p_id: x.id, p_reply: words ? reply.value.trim() : null }, words ? `${x.member} will see your reply in Circles.` : 'Marked done.'); el.remove(); } catch (e) { if (!stopped(e)) put(err, W.say(e)); }
    };
    return add(el, [x.member_id ? field('Reply', reply, 'They read it the next time they open Circles.') : null, err, h('div', { class: 'buttons' }, x.member_id ? button('Send reply', send(true), 'main') : null, button('Done, no reply', send(false)))]);
  }
  function messagesPage(which) {
    const now = which || (can('safety') ? 'appeals' : 'help');
    const done = now.endsWith('-done');
    if (now.startsWith('appeals')) {
      return page('Messages', done ? null : 'People who say a decision was wrong, longest waiting first.', letterTabs(`messages/${now}`),
        list({ cls: 'cards', empty: done ? 'Nothing here yet.' : 'No appeals waiting.', get: (key) => api.rpc('admin_appeals', { p_show: done ? 'done' : 'open', p_key: key, p_limit: PAGE }), row: (x) => appealCard(x, done) }));
    }
    const pick = choose([['', 'Everything'], ['problem', 'Problems'], ['question', 'Questions'], ['idea', 'Ideas']], '');
    const box = h('div', {});
    const draw = () => put(box, list({ cls: 'cards', empty: done ? 'Nothing here yet.' : 'No messages waiting.', get: (key) => api.rpc('admin_messages', { p_show: done ? 'done' : 'open', p_kind: pick.value || null, p_after: key, p_limit: PAGE }), row: (x) => messageCard(x, done) }));
    pick.addEventListener('change', draw);
    draw();
    return page('Messages', done ? null : 'What people wrote in Help & contact, longest waiting first.', letterTabs(`messages/${now}`), field('Show', pick), box);
  }

  // Live rooms ----------------------------------------------------------------------------------------------------------------------------------
  function roomCard(r) {
    const closed = r.door === 'support' || r.kind === 'one_on_one' || r.private;
    const name = r.kind === 'one_on_one' ? 'A one-on-one' : r.title || (r.private ? 'An invite-only room' : 'A room');
    const box = h('div', { class: 'act' });
    const who = h('div', {});
    const ask = (words, danger, rule, run) => {
      const note = area(1000); const pick = rulePicker(''); const err = problem();
      put(box, h('div', { class: 'panel' }, rule ? field('Which rule?', pick) : null, field('Note for the team', note, 'Why.'), err, h('div', { class: 'buttons' }, button(words, async () => { put(err); try { await run(note.value.trim(), pick.value || null); } catch (e) { if (!stopped(e)) put(err, W.say(e)); } }, danger ? 'red' : 'main'), button('Back', first))));
      note.focus();
    };
    const look = async () => {
      try {
        const got = await api.server({ action: 'room', roomId: r.id });
        put(who, got.people.length ? h('ul', { class: 'people' }, got.people.map((x) => h('li', {}, can('safety') ? link(x.nickname || 'Someone', `person/${x.id}`) : h('span', {}, x.nickname || 'Someone'), button('Take out', () => ask(`Take ${x.nickname} out`, true, true, async (note, rule) => {
          await change('admin_room_act', { p_room: r.id, p_act: 'remove', p_member: x.id, p_rule: rule, p_note: note }, `${x.nickname} is out, and can’t go back into this room.`); first(); await look();
        }))))) : p('The room is empty now.', 'soft'));
      } catch (e) { if (!stopped(e)) toast(W.say(e)); }
    };
    const first = () => put(box, h('div', { class: 'buttons' }, !closed || (r.case && can('safety')) ? button('Who is here', look) : null, button('End room', () => ask(`End it for ${r.here === 1 ? '1 person' : `all ${r.here}`}`, true, false, async (note) => {
      await change('admin_room_act', { p_room: r.id, p_act: 'end', p_member: null, p_rule: null, p_note: note }, 'The room has ended.'); await show();
    }))));
    first();
    return card(h('div', { class: 'card-top' }, h('h2', {}, name), h('span', { class: 'soft' }, `${r.here} of ${r.capacity}`)),
      h('div', { class: 'chips' }, r.danger ? chip('Danger pressed here', 'red') : r.case ? chip('Reported', 'red') : null, r.noHost ? chip('No host in the room', 'red') : null, chip(W.doors[r.door] || r.door), r.private ? chip('Invite only') : null, r.nightly ? chip('Nightly hour', 'orange') : null, r.at ? h('span', { class: 'chip' }, 'Opened ', time(r.at)) : null),
      closed && !r.case ? p('Who is in this room is private. Only how many people are in it is shown.', 'soft') : null, who, box);
  }
  async function roomsPage() {
    const { rooms } = await api.server({ action: 'rooms' });
    const people = rooms.reduce((n, r) => n + r.here, 0);
    return page('Live rooms', rooms.length ? `${count(people, 'person', 'people')} in ${count(rooms.length, 'room')} right now.` : null, h('div', { class: 'buttons' }, button('Look again', () => show())),
      rooms.length ? h('div', { class: 'cards' }, rooms.map(roomCard)) : p('No rooms are open right now.', 'empty'), p('You can’t listen to a room from here. Nobody can.', 'soft small'));
  }

  // Groups ----------------------------------------------------------------------------------------------------------------------------------------
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function groupsPage(which) {
    const kind = which === 'times' ? 'times' : 'groups';
    const find = text({ type: 'search', placeholder: 'A word in the name' });
    const box = h('div', {});
    let timer = null;
    const row = (x) => {
      const act = h('div', { class: 'act' });
      const el = card(h('div', { class: 'card-top' }, h('h2', {}, x.name), h('span', { class: 'soft' }, W.doors[x.door])),
        h('dl', {}, h('dt', {}, 'Started by'), h('dd', {}, x.by_id && can('safety') ? link(x.by || 'Someone', `person/${x.by_id}`) : x.by || 'Someone who left'),
          h('dt', {}, 'Meets'), h('dd', {}, kind === 'times' ? full(x.starts_at) : `${x.days.length === 7 ? 'Every day' : x.days.map((d) => DAYS[d]).join(', ')} at ${String(x.time).slice(0, 5)}, ${x.time_zone.replace(/_/g, ' ')}`),
          kind === 'groups' ? [h('dt', {}, 'Regulars'), h('dd', {}, `${x.regulars} of ${x.capacity}`)] : null), act);
      const first = () => put(act, h('div', { class: 'buttons' }, button('Take it down', () => {
        const rule = rulePicker(''); const note = area(1000); const err = problem();
        put(act, h('div', { class: 'panel' }, p(`It stops showing and won't meet. ${x.by || 'Whoever started it'} is told which rule it broke.`, 'soft'), field('Which rule?', rule), field('Note for the team', note, 'Why.'), err, h('div', { class: 'buttons' }, button('Take it down', async () => {
          put(err);
          try { await change('admin_take_down', { p_kind: kind, p_id: x.id, p_rule: rule.value || null, p_note: note.value.trim() }, 'Taken down.'); el.remove(); } catch (e) { if (!stopped(e)) put(err, W.say(e)); }
        }, 'red'), button('Back', first))));
      })));
      first();
      return el;
    };
    const draw = () => put(box, list({ cls: 'cards', empty: 'Nothing here.', get: (key) => api.rpc('admin_groups', { p_kind: kind, p_search: find.value.trim(), p_key: key, p_limit: PAGE }), row }));
    find.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(draw, 300); });
    draw();
    return page('Groups', 'Only the ones anyone can see. Invite-only ones reach you through a report.', tabs(kind === 'times' ? 'groups/times' : 'groups', [['groups', 'Weekly groups'], ['groups/times', 'One evening']]), field('Find', find), box);
  }

  // Settings ----------------------------------------------------------------------------------------------------------------------------------------
  async function settingsPage() {
    const s = await api.rpc('admin_settings');
    const at = h('input', { type: 'time', value: s.nightly ? s.nightly.time : '21:00' });
    const zone = text({ value: s.nightly ? s.nightly.time_zone : 'Africa/Lagos' });
    const err = problem();
    const save = (value, words) => async () => { put(err); try { await api.rpc('admin_set_nightly', { p_time: value(), p_time_zone: zone.value.trim() || null }); toast(words); await show(); } catch (e) { if (!stopped(e)) put(err, W.say(e)); } };
    const nick = text({ maxlength: 20 });
    const err2 = problem();
    const phone = (name, on) => async () => { put(err2); try { await api.rpc('admin_danger_phone', { p_nickname: name(), p_on: on }); toast(on ? 'Added. Ask them to open Me, then Danger alerts, and send themselves a test.' : 'Removed.'); await show(); } catch (e) { if (!stopped(e)) put(err2, W.say(e)); } };
    return page('Settings', null,
      card(title('In Circles now'), h('dl', {}, h('dt', {}, 'People'), h('dd', {}, s.people), h('dt', {}, 'Hosts'), h('dd', {}, s.hosts), h('dt', {}, 'Waiting for a support room to open'), h('dd', {}, s.waiting_support))),
      card(title('The nightly hour'), p(s.nightly && s.nightly.on ? `On, every night at ${s.nightly.time}. ${count(s.nightly.reminders, 'person', 'people')} asked for the reminder.` : 'Off.'), field('Time', at), field('Time zone', zone), err,
        h('div', { class: 'buttons' }, button(s.nightly && s.nightly.on ? 'Save the time' : 'Turn it on', save(() => at.value, 'Saved. Nights that haven’t started move to the new time.'), 'main'), s.nightly && s.nightly.on ? button('Turn it off', save(() => null, 'The nightly hour is off.')) : null)),
      card(title('Phones that ring for danger'), s.phones.length === 0 ? p('Nobody’s phone rings when someone presses danger. Add at least one.', 'warning') : h('ul', { class: 'people' }, s.phones.map((x) => h('li', {}, h('span', {}, x.nickname || 'Someone', ' ', x.ready ? chip('Can ring', 'green') : chip('Can’t ring: alerts are off on their phone', 'red')), can('owner') ? button('Remove', phone(() => x.nickname, false)) : null))),
        can('owner') ? [field('Add someone by nickname', nick, 'They also see every danger alert in the app, so choose someone you trust.'), err2, h('div', { class: 'buttons' }, button('Add', phone(() => nick.value.trim(), true)))] : p('Only the owner chooses whose phones ring.', 'soft')));
  }

  // Team -----------------------------------------------------------------------------------------------------------------------------------------------
  const canTicks = (now) => {
    const boxes = Object.entries(W.can).map(([k, [name, line]]) => { const i = h('input', { type: 'checkbox', checked: now.includes(k), value: k }); return { i, el: h('label', { class: 'tick' }, i, h('span', {}, h('strong', {}, name), h('span', { class: 'soft' }, line))) }; });
    return { el: h('fieldset', {}, h('legend', {}, 'What they can do'), boxes.map((b) => b.el)), get: () => boxes.filter((b) => b.i.checked).map((b) => b.i.value) };
  };
  const codeCard = (name, code) => card(title(`A sign-in code for ${name}`), code ? [h('p', { class: 'code' }, code), p(`Give it to ${name} yourself, not in a group. It works once, for about an hour. They open this admin page, press "First time here", and choose their own password.`, 'soft')] : p('The code couldn’t be made. Press New sign-in code to try again.', 'warning'));
  async function teamPage(made) {
    const team = await api.rpc('admin_team');
    const top = h('div', {}, made || null);
    const row = (x) => {
      const box = h('div', { class: 'act' });
      const err = problem();
      const gone = !!x.removed_at;
      const edit = () => {
        const name = text({ value: x.name, maxlength: 40, autocapitalize: 'words' }); const member = text({ value: x.member || '', maxlength: 20 }); const ticks = canTicks(x.can);
        put(box, h('div', { class: 'panel' }, field('Name', name), ticks.el, field('Their own Circles nickname', member, 'If they use Circles too. They then never handle a report about themselves.'), err, h('div', { class: 'buttons' }, button('Save', async () => {
          put(err);
          try { await api.rpc('admin_team_save', { p_user: x.id, p_name: name.value, p_email: null, p_can: ticks.get(), p_member_nickname: member.value.trim() || null, p_removed: false }); toast('Saved. It works straight away.'); await show(); } catch (e) { if (!stopped(e)) put(err, W.say(e)); }
        }, 'main'), button('Back', first))));
      };
      const sure = (words, line, run) => put(box, h('div', { class: 'panel' }, p(line), err, h('div', { class: 'buttons' }, button(words, async () => { put(err); try { await run(); } catch (e) { if (!stopped(e)) put(err, W.say(e)); } }, 'red'), button('Back', first))));
      const first = () => put(box, x.role === 'owner' ? null : gone ? h('div', { class: 'buttons' }, button('Bring back', edit)) : h('div', { class: 'buttons' }, button('Change', edit),
        button('New sign-in code', () => sure('Make a code', `Only if ${x.name} can't get in. The code signs in as them.`, async () => { const r = await api.server({ action: 'team_code', id: x.id }); put(top, codeCard(x.name, r.code)); first(); })),
        button('Lost their phone', () => sure('Reset their second step', `Only if ${x.name} lost the phone with their 6-digit codes. They set up a new one next time they sign in.`, async () => { await api.server({ action: 'team_reset', id: x.id }); toast('Reset.'); first(); })),
        button('Take off the team', () => sure('Take them off', `${x.name} can't open the admin from now on. What they did stays in the record.`, async () => { await api.rpc('admin_team_save', { p_user: x.id, p_name: x.name, p_email: null, p_can: x.can, p_member_nickname: x.member, p_removed: true }); toast(`${x.name} is off the team.`); await show(); }))));
      first();
      return card(h('div', { class: 'card-top' }, h('h2', {}, x.name), h('span', { class: 'soft' }, x.last_at ? ['Last did something ', time(x.last_at)] : 'Nothing done yet')),
        h('div', { class: 'chips' }, x.role === 'owner' ? chip('Owner: everything', 'orange') : gone ? chip('Off the team') : x.can.length ? x.can.map((k) => chip(W.can[k][0])) : chip('Can’t open anything yet', 'red')),
        p([x.email, x.member ? `${x.member} in Circles` : null].filter(Boolean).join(', '), 'soft'), box);
    };
    const addPage = h('div', {});
    const first = () => put(addPage, h('div', { class: 'buttons' }, button('Add an admin', () => {
      const name = text({ maxlength: 40, autocapitalize: 'words' }); const email = text({ type: 'email' }); const member = text({ maxlength: 20 }); const ticks = canTicks([]); const err = problem();
      put(addPage, card(title('Add an admin'), field('Name', name, 'The rest of the team sees this next to what they do.'), field('Email', email, 'They sign in with it. Not one they already use in the Circles app.'), ticks.el, field('Their own Circles nickname', member, 'If they use Circles too. They then never handle a report about themselves.'), err, h('div', { class: 'buttons' }, button('Add them', async () => {
        put(err);
        if (!ticks.get().length) return void put(err, 'Tick at least one thing they can do.');
        try { const r = await api.server({ action: 'team_add', name: name.value.trim(), email: email.value.trim(), can: ticks.get(), member: member.value.trim() || null }); await show(codeCard(name.value.trim(), r.code)); } catch (e) { if (!stopped(e)) put(err, W.say(e)); }
      }, 'main'), button('Back', first))));
      name.focus();
    }, 'main')));
    first();
    return page('Team', 'Who can open this admin, and what each person can do. Only you see this page.', top, addPage, h('div', { class: 'cards' }, team.map(row)));
  }

  // Record -----------------------------------------------------------------------------------------------------------------------------------------------
  async function recordPage() {
    const owner = can('owner');
    const box = h('div', {});
    const pick = owner ? choose([['', 'Everyone'], ...(await api.rpc('admin_team')).map((x) => [x.id, x.name])], '') : null;
    const row = (x) => h('div', { class: 'row flat' }, h('span', { class: 'row-main' }, h('strong', {}, W.kinds[x.kind] || x.kind), h('span', {}, [x.member_id && can('safety', 'hosts') ? link(x.member || 'Someone', `person/${x.member_id}`) : x.member || (['take_down', 'team_add', 'team_change', 'team_remove', 'team_code', 'team_reset', 'nightly'].includes(x.kind) ? x.about : null), x.rule ? ` for ${W.rules[x.rule].toLowerCase()}` : null]), x.note ? h('span', { class: 'said' }, x.note) : null,
      x.undone_at ? h('span', { class: 'soft' }, `Undone by ${x.undone_by || 'someone'}`) : W.undoable(x.kind) ? undoButton(x.id, () => show()) : null), h('span', { class: 'row-end soft' }, x.admin, ', ', time(x.at), x.report_id && can('safety') ? [', ', link('report', `report/${x.report_id}`)] : null));
    const draw = () => put(box, list({ empty: 'Nothing yet.', keyOf: (x) => x.id, get: (key) => api.rpc('admin_history', { p_admin: pick ? pick.value || null : null, p_before: key, p_limit: PAGE }), row }));
    if (pick) pick.addEventListener('change', draw);
    draw();
    return page('Record', owner ? 'Everything every admin has done. Nobody can delete it from here.' : 'What you have done.', pick ? field('Show', pick) : null, box);
  }

  // Moving between pages ------------------------------------------------------------------------------------------------------------------------------------
  const page = (heading, line, ...children) => add(h('div', { class: 'page' }, h('h1', { tabindex: '-1' }, heading), line ? p(line, 'soft lead') : null), children);
  let turn = 0;
  let where = '';
  async function show(extra) {
    if (!me || !main) return;
    const mine = (turn += 1);
    const home = (PAGES.find((x) => x.may()) || {}).id;
    const [name, a] = (location.hash.replace(/^#\//, '') || home).split('/');
    const routes = {
      safety: ['safety', () => safetyPage(a)], report: ['safety', () => reportPage(a, null)], alert: ['safety', () => reportPage(null, a)], people: ['people', peoplePage], person: [null, () => personPage(a)],
      hosts: ['hosts', () => hostsPage(a)], messages: ['messages', () => messagesPage(a)], rooms: ['rooms', roomsPage], groups: ['groups', () => groupsPage(a)], settings: ['settings', settingsPage], team: ['team', () => teamPage(extra)], record: ['record', recordPage],
    };
    const route = routes[name];
    const moved = where !== location.hash;
    where = location.hash;
    document.body.classList.remove('menu-open');
    drawMenu();
    if (!route || (route[0] && !PAGES.find((x) => x.id === route[0]).may())) { put(main, page('Not here', "This page doesn't exist, or you don't have permission to open it.")); return; }
    if (moved) put(main, p('Loading…', 'soft'));
    try {
      const made = await route[1]();
      if (mine !== turn) return;
      put(main, made);
    } catch (e) {
      if (mine !== turn || stopped(e)) return;
      put(main, page('That didn’t open', W.say(e), h('div', { class: 'buttons' }, button('Try again', () => show(), 'main'))));
    }
    if (moved) { window.scrollTo(0, 0); const top = main.querySelector('h1'); if (top) top.focus({ preventScroll: true }); }
  }

  window.addEventListener('hashchange', () => void show());
  setInterval(() => { if (!document.hidden) void refreshCounts(); }, COUNTS_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refreshCounts(); });
  // Left alone for half an hour: signed out, so an open laptop doesn't stay open to everyone.
  let touched = Date.now();
  ['pointerdown', 'keydown', 'scroll'].forEach((e) => window.addEventListener(e, () => { touched = Date.now(); }, { passive: true }));
  setInterval(async () => { if (me && live && Date.now() - touched > IDLE_MS) { await api.signOut(); me = null; await start('You were away for a while, so we signed you out.'); } }, 30000);

  window.AdminApp = { api, start, ready: start() };
})();
