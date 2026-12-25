// Made-up people and reports, so the whole admin can be tried without an account. It answers the same questions
// as the real thing (live.js) and follows the same rules, but only in this tab: refresh, and it starts again.
(function () {
  'use strict';
  const W = window.AdminWords;
  const fail = (code) => { throw Object.assign(new Error(code), { code }); };

  window.AdminSample = function () {
    const now = Date.now();
    const at = (hoursAgo) => new Date(now - hoursAgo * 3600000).toISOString();
    let last = 1000;
    const next = () => (last += 1);
    const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

    // People ---------------------------------------------------------------------------------------------------------------
    const named = ['Nova_9', 'quietriver', 'Kestrel', 'mint_tea', 'Bramble', 'Juno_K', 'saltandsky', 'Orbit', 'Tamsin', 'paperboat', 'Halcyon', 'driftwood', 'Marlow', 'sunny_side', 'Pixelpine', 'Wren22', 'loudmouth', 'cashking', 'Vesper', 'Indigo_J', 'harbour', 'Calla'];
    const more = ['amber', 'birch', 'cedar', 'delta', 'ember', 'fable', 'grove', 'hazel', 'islet', 'jolly', 'koala', 'lunar', 'maple', 'north'];
    const members = [...named, ...more.flatMap((w) => [1, 2, 3, 4].map((n) => `${w}_${n}`))].map((nickname, i) => ({
      id: uid(i + 1), nickname, joined_at: at(6 + i * 19), old: [], adult: true, ban: null, host: null, sent: 0, dismissed: 0,
    }));
    const who = (nickname) => members.find((m) => m.nickname.toLowerCase() === String(nickname).toLowerCase());
    const by = (id) => members.find((m) => m.id === id);
    const nick = (id) => (by(id) ? by(id).nickname : null);
    who('Vesper').old = [{ nickname: 'nightowl', until: at(300) }];
    who('Calla').adult = null;
    const makeHost = (n, kind, rooms, days, extra) => { who(n).host = { since: at(days * 24), kind, rooms, last_day: rooms ? at(30) : null, one_on_one_blocked: false, ...extra }; };
    makeHost('Halcyon', 'listener', 14, 60, { rating: 4.8 });
    makeHost('Tamsin', 'professional', 22, 90, { full_name: 'Tamsin Reed', credential: 'Counselling psychologist', rating: 4.9 });
    makeHost('Marlow', 'listener', 3, 40, { last_day: at(35 * 24) });

    // The team ------------------------------------------------------------------------------------------------------------------
    const team = [
      { id: 'owner', name: 'Owner', email: 'owner@example.com', role: 'owner', can: [], member: null, added_at: at(500) },
      { id: 'rosa', name: 'Rosa', email: 'rosa@example.com', role: 'admin', can: ['safety', 'rooms'], member: 'Orbit', added_at: at(200) },
      { id: 'femi', name: 'Femi', email: 'femi@example.com', role: 'admin', can: ['hosts', 'messages'], member: null, added_at: at(100) },
    ];
    let me = team[0];
    const cans = () => (me.role === 'owner' ? [...Object.keys(W.can), 'owner'] : me.can);
    const need = (...any) => { if (me.removed_at) fail('not_admin'); if (any.length && !any.some((n) => cans().includes(n))) fail('not_allowed'); };
    const own = (...ids) => !!me.member && ids.some((id) => id && nick(id) === me.member);

    const log = [];
    const write = (kind, x) => { const row = { id: next(), admin: me.name, admin_id: me.id, kind, at: new Date().toISOString(), rule: null, note: null, report_id: null, member_id: null, about: null, undone_at: null, ...x }; row.member = nick(row.member_id); log.unshift(row); return row; };
    const notes = [];
    const tell = (id, kind, body) => notes.unshift({ user: id, kind, body, at: new Date().toISOString(), seen_at: null });

    // Reports and danger alerts ---------------------------------------------------------------------------------------------------
    const rooms = [
      { id: 'r1', title: 'Late night talk', door: 'talk', kind: 'peer', here: ['Kestrel', 'mint_tea', 'loudmouth', 'harbour'], capacity: 6, at: at(1.2) },
      { id: 'r2', title: 'Ludo, anyone?', door: 'play', kind: 'peer', here: ['Bramble', 'Pixelpine'], capacity: 4, at: at(0.4) },
      { id: 'r3', title: 'Feeling low', door: 'support', kind: 'hosted', here: ['Halcyon', 'driftwood', 'saltandsky', 'Wren22'], capacity: 10, at: at(0.7) },
      { id: 'r4', title: 'Stress at work', door: 'support', kind: 'hosted', here: ['paperboat', 'Indigo_J'], capacity: 10, at: at(0.9), noHost: true },
      { id: 'r5', title: null, door: 'support', kind: 'one_on_one', here: ['Tamsin', 'sunny_side'], capacity: 2, at: at(0.3) },
      { id: 'r6', title: null, door: 'talk', kind: 'peer', private: true, here: ['amber_1', 'amber_2', 'birch_3'], capacity: 6, at: at(0.6) },
      { id: 'r7', title: 'The nightly hour', door: 'talk', kind: 'peer', nightly: true, here: ['cedar_1', 'delta_2', 'fable_3', 'grove_4', 'hazel_1'], capacity: 8, at: at(0.2) },
    ];
    const room = (id) => { const r = rooms.find((x) => x.id === id); return r ? { id: r.id, title: r.title, door: r.door, open: true } : id ? { id, title: 'An older room', door: 'talk', open: false } : null; };
    const reports = [];
    const report = (x) => reports.push({ id: next(), reason: 'other', also_reasons: [], details: '', evidence: null, here: null, room: null, status: 'open', claimed: null, messages: [], danger: null, handled_at: null, alert_id: null, ...x, member_id: x.about ? who(x.about).id : null, reporter_id: who(x.from).id });
    report({ from: 'mint_tea', about: 'loudmouth', reason: 'danger', details: 'Pressed danger: this person is the danger. He says he knows where I live.', room: 'r1', at: at(0.15), alert_id: 'alert-1', here: ['Kestrel', 'harbour'], danger: { alerted_at: at(0.14), seen_at: null, mistake_at: null, blocked: true } });
    report({ from: 'Kestrel', about: 'loudmouth', reason: 'hate', details: 'Kept insulting people about where they are from.', room: 'r1', at: at(0.5), here: ['mint_tea', 'harbour'] });
    report({ from: 'harbour', about: 'loudmouth', reason: 'threats', details: 'Told someone he would find them.', room: 'r1', at: at(0.4) });
    report({ from: 'Wren22', about: 'Calla', reason: 'under18', details: 'Said she has school tomorrow and is 15.', room: 'old', at: at(3.5) });
    report({ from: 'Juno_K', about: 'cashking', reason: 'scam', also_reasons: ['private_info'], details: 'Asks everyone for their number to "double their money".', evidence: `On the table, 2 photos by cashking: ${who('cashking').id}/old/a-1.jpg, ${who('cashking').id}/old/a-2.jpg`, room: 'old', at: at(9) });
    report({ from: 'Bramble', about: 'cashking', reason: 'scam', details: 'Selling something in the chat.', room: 'old', at: at(20) });
    report({ from: 'sunny_side', about: 'Vesper', reason: 'sexual', details: 'Would not stop after I said no.', at: at(1.1), messages: [
      { by_reporter: false, body: 'come on, just one picture', at: at(1.6) }, { by_reporter: true, body: 'I said no. Please stop.', at: at(1.5) }, { by_reporter: false, body: 'nobody will know', at: at(1.4), reported: true }] });
    report({ from: 'Pixelpine', about: null, reason: 'room', details: 'Music so loud nobody could talk.', room: 'old', at: at(28) });
    report({ from: 'paperboat', about: 'Orbit', reason: 'other', details: 'Talked over everyone.', room: 'old', at: at(30) });
    report({ from: 'driftwood', about: 'Marlow', reason: 'other', details: 'Left the room halfway without saying anything.', at: at(50) });
    // Said to be in need, not to blame.
    report({ from: 'Indigo_J', about: null, reason: 'danger', details: 'Pressed danger: this person may be in danger.', room: 'r4', at: at(0.05), alert_id: 'alert-2', danger: { alerted_at: at(0.05), seen_at: null, mistake_at: null, worried: who('paperboat').id } });
    for (const r of reports) by(r.reporter_id).sent += 1;
    // What was done before today.
    const rosa = team[1];
    me = rosa;
    report({ from: 'Tamsin', about: 'cashking', reason: 'scam', details: 'Advert in a play room.', at: at(400), status: 'actioned', claimed: 'Rosa', handled_at: at(398) });
    Object.assign(write('warn', { member_id: who('cashking').id, rule: 'scam', note: 'First time. Asked nicely to stop selling.', report_id: reports[reports.length - 1].id }), { at: at(398) });
    report({ from: 'loudmouth', about: 'Kestrel', reason: 'other', details: 'Rude.', at: at(300), status: 'dismissed', claimed: 'Rosa', handled_at: at(290) });
    who('loudmouth').dismissed = 1;
    Object.assign(write('dismiss', { member_id: who('Kestrel').id, note: 'Sounded like a report out of anger.', report_id: reports[reports.length - 1].id }), { at: at(290) });
    const pausedOne = Object.assign(write('pause_168', { member_id: who('Indigo_J').id, rule: 'unkind', note: 'Third complaint this month.' }), { at: at(20) });
    who('Indigo_J').ban = { until: new Date(now + 148 * 3600000).toISOString(), reason: W.rules.unkind, action: pausedOne.id };
    const warned = Object.assign(write('warn', { member_id: who('Wren22').id, rule: 'private_info', note: 'Read out someone’s phone number.' }), { at: at(40) });
    me = team[0];

    const appeals = [
      { id: next(), kind: 'account', member_id: who('Indigo_J').id, body: 'My little brother had my phone that night. I was not even in the room.', at: at(12), action: pausedOne },
      { id: next(), kind: 'warning', member_id: who('Wren22').id, body: 'It was my own number, not somebody else’s.', at: at(26), action: warned },
      { id: next(), kind: 'removal', member_id: who('saltandsky').id, body: 'I coughed and he thought I was laughing at her.', at: at(5), removal: { reason: 'unkind', room: null, host: 'Halcyon' } },
    ];
    const letters = [
      { id: next(), kind: 'problem', member_id: who('Nova_9').id, body: 'The sound stops when I lock my phone.', at: at(31) },
      { id: next(), kind: 'question', member_id: who('quietriver').id, body: 'How do I change my nickname?', at: at(14) },
      { id: next(), kind: 'idea', member_id: who('Orbit').id, body: 'Could there be a room for people who like to cook?', at: at(6) },
      { id: next(), kind: 'question', member_id: who('Bramble').id, body: 'Is it free?', at: at(80), answered_at: at(75), answered_by: 'Femi', reply: 'Yes, all rooms are free.' },
    ];
    const applications = [
      { id: next(), user: 'saltandsky', kind: 'listener', intro: 'I listen without judging, and I like quiet talks.', topics: ['Stress', 'Loneliness'], languages: ['English', 'Yoruba'], why: 'People helped me here when I was new. I want to give it back.', at: at(52), status: 'pending' },
      { id: next(), user: 'Juno_K', kind: 'professional', intro: 'Counsellor for eight years, mostly with young adults.', topics: ['Anxiety', 'Relationships'], languages: ['English'], why: 'I have two free evenings a week and would like to offer them here.', full_name: 'June Kade', credential: 'Registered counsellor', issuing_body: 'Sample Counselling Council', licence_number: 'SAMPLE-1042', at: at(20), status: 'pending' },
      { id: next(), user: 'cashking', kind: 'listener', intro: 'I know how to help people get rich.', topics: ['Money'], languages: ['English'], why: 'I want to share my business with everyone here.', at: at(8), status: 'pending' },
    ];
    const groups = [
      { id: next(), kind: 'groups', name: 'Sunday book club', door: 'talk', by: 'quietriver', days: [0], time: '17:00', time_zone: 'Africa/Lagos', regulars: 5, capacity: 8 },
      { id: next(), kind: 'groups', name: 'French for beginners', door: 'learn', by: 'Tamsin', days: [2, 4], time: '19:30', time_zone: 'Africa/Lagos', regulars: 7, capacity: 8 },
      { id: next(), kind: 'groups', name: 'Double your money', door: 'talk', by: 'cashking', days: [1, 2, 3, 4, 5], time: '20:00', time_zone: 'Africa/Lagos', regulars: 1, capacity: 10 },
      { id: next(), kind: 'times', name: 'Chess night', door: 'play', by: 'Pixelpine', starts_at: new Date(now + 5 * 3600000).toISOString(), capacity: 4 },
      { id: next(), kind: 'times', name: 'New here? Come and say hello', door: 'talk', by: 'Nova_9', starts_at: new Date(now + 27 * 3600000).toISOString(), capacity: 8 },
    ];
    let nightly = { time: '21:00', time_zone: 'Africa/Lagos', on: true, reminders: 34 };
    const phones = [{ nickname: 'Halcyon', ready: true }, { nickname: 'Marlow', ready: false }];

    // Rules -----------------------------------------------------------------------------------------------------------------------------
    const isOpen = (r) => r.status === 'open' || r.status === 'reviewing';
    const mine = (r) => own(r.member_id, r.reporter_id);
    const rank = (r) => (r.danger || r.reason === 'danger' ? 0 : ['under18', 'sexual'].some((x) => x === r.reason || r.also_reasons.includes(x)) ? 1 : 2);
    const reporters = (id) => new Set(reports.filter((r) => id && r.member_id === id).map((r) => r.reporter_id)).size;
    const page = (rows, key, limit, keyOf = (x) => x.key) => { const from = key == null ? 0 : rows.findIndex((x) => String(keyOf(x)) === String(key)) + 1; return rows.slice(from, from + limit); };
    const noted = (note) => { if (String(note || '').trim().length < 3) fail('need_note'); };
    const past = (id, not) => ({
      reports: reports.filter((r) => r.member_id === id && r.id !== not).map((r) => ({ id: r.id, reason: r.reason, status: r.status, at: r.at })),
      actions: log.filter((l) => l.member_id === id), removals: id === who('saltandsky').id ? [{ reason: 'unkind', room: null, at: at(6) }] : [],
    });
    const caseOpen = (id) => reports.some((r) => r.room === id && isOpen(r));

    const acts = {
      admin_act(x) {
        if (x.p_act === 'close') need('close'); else if (x.p_act === 'stop_hosting') need('hosts', 'safety'); else need('safety');
        noted(x.p_note);
        const felt = ['warn', 'pause', 'close', 'stop_hosting'].includes(x.p_act);
        if (felt && !W.rules[x.p_rule]) fail('need_rule');
        const r = x.p_report ? reports.find((y) => y.id === x.p_report) : null;
        if (r && !isOpen(r) && x.p_act !== 'note') fail('already_done');
        const id = (r && r.member_id) || x.p_member;
        const person = by(id);
        if (own(id) || (r && mine(r))) fail('about_you');
        if (felt && !person) fail('person_gone');
        if (felt && me.role !== 'owner' && team.some((t) => t.member === person.nickname && !t.removed_at)) fail('on_the_team');
        if (r && r.danger && r.danger.worried === id && felt) fail('at_risk');
        const before = person ? { ban: person.ban, host: person.host } : {};
        if (x.p_act === 'pause' || x.p_act === 'close') {
          if (person.ban && !person.ban.until) fail('closed_already');
          const until = new Date(Date.now() + x.p_hours * 3600000).toISOString();
          person.ban = { until: x.p_act === 'close' ? null : person.ban && person.ban.until > until ? person.ban.until : until, reason: W.rules[x.p_rule] };
          for (const live of rooms) live.here = live.here.filter((n) => n !== person.nickname);
        } else if (x.p_act === 'stop_hosting') { if (!person.host) fail('not_host'); person.host = null; }
        const line = write(x.p_act === 'pause' ? `pause_${x.p_hours}` : x.p_act, { member_id: id || null, rule: felt ? x.p_rule : null, note: x.p_note.trim(), report_id: r ? r.id : null });
        line.before = before;
        if (x.p_act === 'pause' || x.p_act === 'close') person.ban.action = line.id;
        if (x.p_act === 'warn' || x.p_act === 'stop_hosting') tell(id, 'warning', x.p_message);
        if (r && x.p_act !== 'note') {
          Object.assign(r, { status: x.p_act === 'dismiss' ? 'dismissed' : 'actioned', claimed: me.name, handled_at: line.at });
          if (r.danger) r.danger.seen_at = r.danger.seen_at || line.at;
          if (x.p_act === 'dismiss') by(r.reporter_id).dismissed += 1;
        }
      },
      admin_undo(x) {
        const l = log.find((y) => y.id === x.p_action) || fail('not_found');
        if (me.role !== 'owner' && l.admin_id !== me.id) fail('not_allowed');
        if (l.undone_at) fail('undone_already');
        if (!W.undoable(l.kind)) fail('cannot_undo');
        noted(x.p_note);
        const person = by(l.member_id);
        if (person && person.ban && person.ban.action === l.id) person.ban = l.before ? l.before.ban : null;
        if (person && l.kind === 'stop_hosting') person.host = l.before.host;
        const r = reports.find((y) => y.id === l.report_id);
        if (r) Object.assign(r, { status: 'open', claimed: null, handled_at: null });
        Object.assign(l, { undone_at: new Date().toISOString(), undone_by: me.name });
        write('undo', { member_id: l.member_id, report_id: l.report_id, note: x.p_note.trim() });
      },
      admin_review(x) {
        need('hosts');
        const a = applications.find((y) => y.id === x.p_id) || fail('not_found');
        const person = who(a.user);
        if (own(person.id)) fail('about_you');
        if (a.status !== 'pending') fail('already_done');
        if (x.p_decision === 'approve') {
          if (person.ban) fail('paused');
          if (a.kind === 'professional' && (!x.p_checked || String(x.p_checked_where || '').trim().length < 3)) fail('check_licence');
          person.host = { since: new Date().toISOString(), kind: a.kind, rooms: 0, last_day: null, one_on_one_blocked: false, full_name: a.full_name, credential: a.credential };
        } else if (!String(x.p_note || '').trim()) fail('need_note');
        Object.assign(a, { status: { approve: 'approved', changes: 'needs_changes', reject: 'rejected' }[x.p_decision], review_note: x.p_note, reviewed_at: new Date().toISOString() });
        tell(person.id, 'reply', x.p_note || "You're a Circles host now.");
        write(`host_${x.p_decision}`, { member_id: person.id, note: x.p_note || (x.p_checked_where ? `(Licence checked: ${x.p_checked_where})` : null) });
      },
      admin_host_one_on_one(x) { need('hosts'); noted(x.p_note); by(x.p_user).host.one_on_one_blocked = x.p_blocked; write(x.p_blocked ? 'one_on_one_off' : 'one_on_one_on', { member_id: x.p_user, note: x.p_note.trim() }); },
      admin_answer_appeal(x) {
        need('safety');
        const a = appeals.find((y) => y.id === x.p_id) || fail('not_found');
        if (a.answered_at) fail('already_done');
        if (!String(x.p_reply || '').trim()) fail('need_note');
        if (x.p_changed && a.action && a.action.kind === 'close') need('close');
        if (x.p_changed) { if (a.kind === 'account') by(a.member_id).ban = null; if (a.action) Object.assign(a.action, { undone_at: new Date().toISOString(), undone_by: me.name }); }
        Object.assign(a, { answered_at: new Date().toISOString(), answered_by: me.name, changed: x.p_changed, reply: x.p_reply });
        tell(a.member_id, 'appeal', x.p_reply);
        write(x.p_changed ? 'appeal_yes' : 'appeal_no', { member_id: a.member_id, note: x.p_reply });
      },
      admin_answer_message(x) {
        need('messages');
        const m = letters.find((y) => y.id === x.p_id) || fail('not_found');
        if (m.answered_at) fail('already_done');
        Object.assign(m, { answered_at: new Date().toISOString(), answered_by: me.name, reply: x.p_reply });
        if (x.p_reply) tell(m.member_id, 'reply', x.p_reply);
        write(x.p_reply ? 'message_reply' : 'message_done', { member_id: m.member_id, note: x.p_reply });
      },
      admin_room_act(x) {
        need('rooms', 'safety'); noted(x.p_note);
        const i = rooms.findIndex((r) => r.id === x.p_room);
        if (i < 0) fail('already_done');
        if (x.p_act === 'end') { rooms.splice(i, 1); write('room_end', { note: x.p_note }); return; }
        if (!W.rules[x.p_rule]) fail('need_rule');
        rooms[i].here = rooms[i].here.filter((n) => n !== nick(x.p_member));
        write('room_remove', { member_id: x.p_member, rule: x.p_rule, note: x.p_note });
      },
      admin_take_down(x) {
        need('rooms', 'safety'); noted(x.p_note);
        if (!W.rules[x.p_rule]) fail('need_rule');
        const i = groups.findIndex((g) => g.id === x.p_id);
        if (i < 0) fail('already_done');
        const [g] = groups.splice(i, 1);
        tell(who(g.by).id, 'warning', `We took down "${g.name}".`);
        write('take_down', { about: g.name, member_id: who(g.by).id, rule: x.p_rule, note: x.p_note });
      },
    };

    const asks = {
      admin_me: () => ({ id: me.id, name: me.name, role: me.role, can: cans(), code: true, member: me.member }),
      admin_counts: () => ({
        safety: cans().includes('safety') ? reports.filter((r) => isOpen(r) && !mine(r)).length : null, danger: cans().includes('safety') ? reports.filter((r) => isOpen(r) && r.danger && !r.danger.seen_at && !mine(r)).length : null,
        appeals: cans().includes('safety') ? appeals.filter((a) => !a.answered_at).length : null, applications: cans().includes('hosts') ? applications.filter((a) => a.status === 'pending').length : null, messages: cans().includes('messages') ? letters.filter((m) => !m.answered_at).length : null,
      }),
      admin_inbox(x) {
        need('safety');
        const done = x.p_show === 'done';
        const rows = reports.filter((r) => isOpen(r) !== done && !mine(r) && (!x.p_reason || r.reason === x.p_reason || r.also_reasons.includes(x.p_reason)))
          .sort((a, b) => (done ? b.handled_at.localeCompare(a.handled_at) : rank(a) - rank(b) || reporters(b.member_id) - reporters(a.member_id) || a.at.localeCompare(b.at)));
        return { about_you: reports.filter((r) => isOpen(r) && own(r.member_id)).length, items: rows.slice(x.p_offset, x.p_offset + x.p_limit).map((r) => ({
          report_id: r.id, reason: r.reason, danger: !!r.danger, urgent: rank(r) < 2, mistake: false, member: nick(r.member_id), worried_about: r.danger && nick(r.danger.worried), reporters: reporters(r.member_id), at: r.at, done_at: r.handled_at, status: r.status,
          claimed_name: r.claimed, claimed_by_me: r.claimed === me.name, has_messages: r.messages.length > 0, late: !done && rank(r) < 2 && now - new Date(r.at) > 2 * 3600000 })) };
      },
      admin_report(x) {
        need('safety');
        const r = reports.find((y) => y.id === x.p_report) || fail('not_found');
        if (mine(r)) fail('about_you');
        const person = by(r.member_id); const from = by(r.reporter_id);
        return { report_id: r.id, alert_id: r.alert_id, at: r.at, reason: r.reason, also_reasons: r.also_reasons, urgent: rank(r) < 2, details: r.details, evidence: r.evidence, here: r.here && r.here.map((n) => ({ id: who(n).id, name: n })), status: r.status,
          claimed_name: r.claimed, claimed_by_me: r.claimed === me.name, handled_at: r.handled_at, member_id: r.member_id, member: nick(r.member_id), member_ban: person && person.ban, member_host: !!(person && person.host), reporter_id: r.reporter_id, reporter: from.nickname,
          reporter_sent: from.sent, reporter_dismissed: from.dismissed, room: room(r.room), messages: r.messages.length, past: past(r.member_id, r.id), actions: log.filter((l) => l.report_id === r.id && l.kind !== 'read_messages'),
          danger: r.danger && { presser: from.nickname, worried_about: nick(r.danger.worried), worried_about_id: r.danger.worried || null, threat: nick(r.member_id), ...r.danger } };
      },
      admin_report_messages(x) { need('safety'); const r = reports.find((y) => y.id === x.p_report); write('read_messages', { member_id: r.member_id, report_id: r.id }); return r.messages; },
      admin_claim(x) { need('safety'); const r = reports.find((y) => y.id === x.p_report) || fail('not_found'); if (!isOpen(r)) fail('already_done'); if (r.claimed && r.claimed !== me.name && me.role !== 'owner') fail('taken'); r.claimed = x.p_on ? me.name : null; r.status = x.p_on ? 'reviewing' : 'open'; if (x.p_on && r.danger) r.danger.seen_at = new Date().toISOString(); },
      admin_people(x) {
        need('safety');
        const words = String(x.p_search || '').toLowerCase();
        const row = (m, was) => ({ id: m.id, key: m.id, nickname: m.nickname, was, joined_at: m.joined_at, host: !!m.host, ban: m.ban, reports: reports.filter((r) => r.member_id === m.id).length });
        if (words) {
          const hit = members.filter((m) => m.nickname.toLowerCase().startsWith(words)).sort((a, b) => a.nickname.toLowerCase().localeCompare(b.nickname.toLowerCase())).map((m) => row(m));
          const old = members.flatMap((m) => m.old.filter((o) => o.nickname.startsWith(words)).map((o) => row(m, o.nickname)));
          return page([...hit, ...old], x.p_key, x.p_limit);
        }
        const keep = { all: () => true, reported: (m) => reports.some((r) => r.member_id === m.id && isOpen(r)), paused: (m) => m.ban && m.ban.until, closed: (m) => m.ban && !m.ban.until, hosts: (m) => m.host }[x.p_filter];
        return page(members.filter(keep).map((m) => row(m)), x.p_key, x.p_limit);
      },
      admin_person(x) {
        need('safety', 'hosts');
        const m = by(x.p_user) || fail('not_found');
        if (own(m.id)) fail('about_you');
        return { id: m.id, nickname: m.nickname, joined_at: m.joined_at, old_nicknames: m.old, adult: m.adult, ban: m.ban, host: m.host, team: team.some((t) => t.member === m.nickname && !t.removed_at), reports_sent: m.sent, reports_sent_dismissed: m.dismissed, notes: notes.filter((n) => n.user === m.id), past: past(m.id) };
      },
      admin_fix_birth_date(x) { need('owner'); noted(x.p_note); if (!x.p_date || new Date(x.p_date) > new Date()) fail('bad_date'); by(x.p_user).adult = now - new Date(x.p_date) >= 18 * 365.25 * 86400000; write('birth_date', { member_id: x.p_user, note: x.p_note }); },
      admin_applications(x) {
        need('hosts');
        const done = x.p_show === 'done';
        return page(applications.filter((a) => (a.status !== 'pending') === done).map((a) => { const m = who(a.user); return { ...a, key: a.id, member_id: m.id, member: m.nickname, reports: reports.filter((r) => r.member_id === m.id).length, actions: log.filter((l) => l.member_id === m.id && !l.undone_at && /^(warn|pause|close|stop)/.test(l.kind)).length, times_before: 0, paused: !!m.ban, own: own(m.id) }; }), x.p_key, x.p_limit);
      },
      admin_hosts(x) {
        need('hosts');
        const words = String(x.p_search || '').toLowerCase();
        const on = (m, s) => reports.filter((r) => r.member_id === m.id && (s === 'open' ? isOpen(r) : r.status === s)).length;
        const keep = { all: () => true, listener: (h) => h.kind === 'listener', professional: (h) => h.kind === 'professional', reported: (h) => h.reports_open > 0, quiet: (h) => !h.last_day || now - new Date(h.last_day) > 30 * 86400000 }[x.p_filter];
        return page(members.filter((m) => m.host && m.nickname.toLowerCase().startsWith(words)).map((m) => ({ id: m.id, key: m.id, nickname: m.nickname, ...m.host, reports_open: on(m, 'open'), reports_upheld: on(m, 'actioned'), trusted: !m.host.one_on_one_blocked && !m.ban && !on(m, 'actioned') && (m.host.kind === 'professional' || m.host.rooms >= 5), paused: !!m.ban, own: own(m.id) })).filter(keep), x.p_key, x.p_limit);
      },
      admin_appeals(x) { need('safety'); return page(appeals.filter((a) => !!a.answered_at === (x.p_show === 'done')).sort((a, b) => a.at.localeCompare(b.at)).map((a) => ({ ...a, key: a.id, member: nick(a.member_id), ban: a.kind === 'account' ? by(a.member_id).ban : null, action: a.action && { ...a.action, by_me: a.action.admin_id === me.id } })), x.p_key, x.p_limit); },
      admin_messages(x) { need('messages'); return page(letters.filter((m) => !!m.answered_at === (x.p_show === 'done') && (!x.p_kind || m.kind === x.p_kind)).map((m) => ({ ...m, key: m.id, member: nick(m.member_id) })), x.p_after, x.p_limit); },
      admin_groups(x) { need('rooms', 'safety'); return page(groups.filter((g) => g.kind === x.p_kind && g.name.toLowerCase().includes(String(x.p_search || '').toLowerCase())).map((g) => ({ ...g, key: g.id, by_id: who(g.by).id })), x.p_key, x.p_limit); },
      admin_settings: () => { need('settings'); return { nightly, phones: phones.map((x) => ({ ...x })), people: members.length, hosts: members.filter((m) => m.host).length, waiting_support: 6 }; },
      admin_set_nightly(x) { need('settings'); if (x.p_time_zone && !/^[A-Za-z_]+\/[A-Za-z_/]+$/.test(x.p_time_zone)) fail('bad_zone'); nightly = { ...nightly, on: !!x.p_time, time: x.p_time || nightly.time, time_zone: x.p_time_zone || nightly.time_zone }; write('nightly', { about: x.p_time || 'off' }); },
      admin_danger_phone(x) { need('owner'); const m = who(x.p_nickname) || fail('no_such_nickname'); const i = phones.findIndex((f) => f.nickname === m.nickname); if (x.p_on && i < 0) phones.push({ nickname: m.nickname, ready: false }); if (!x.p_on && i >= 0) phones.splice(i, 1); write(x.p_on ? 'phone_on' : 'phone_off', { member_id: m.id }); },
      admin_team: () => { need('owner'); return team.map((t) => ({ ...t, last_at: (log.find((l) => l.admin_id === t.id) || {}).at || null })); },
      admin_team_save(x) {
        need('owner');
        if (!String(x.p_name || '').trim()) fail('bad_name');
        if (x.p_member_nickname && !who(x.p_member_nickname)) fail('no_such_nickname');
        let t = team.find((y) => y.id === x.p_user);
        if (t && t.role === 'owner') fail('is_owner');
        const kind = !t ? 'team_add' : x.p_removed && !t.removed_at ? 'team_remove' : 'team_change';
        if (!t) team.push((t = { id: x.p_user, role: 'admin', email: x.p_email, added_at: new Date().toISOString() }));
        Object.assign(t, { name: x.p_name.trim(), can: x.p_can, member: x.p_member_nickname ? who(x.p_member_nickname).nickname : null, removed_at: x.p_removed ? new Date().toISOString() : null });
        write(kind, { about: t.name });
      },
      admin_history(x) { need(); return page(log.slice().sort((a, b) => b.at.localeCompare(a.at)).filter((l) => (me.role === 'owner' || l.admin_id === me.id) && (!x.p_admin || l.admin_id === x.p_admin)), x.p_before, x.p_limit, (l) => l.id); },
    };

    // Copies in and out, like a real server: the page can't change the data by accident.
    const copy = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
    const sampleCode = () => String(Math.floor(100000 + Math.random() * 900000));
    const photo = (c) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="220"><rect width="320" height="220" fill="${c}"/><text x="160" y="116" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#261D17">Sample photo</text></svg>`)}`;
    return {
      sample: true,
      get people() { return team.filter((t) => !t.removed_at).map((t) => ({ id: t.id, label: t.role === 'owner' ? 'the owner' : `${t.name} (${t.can.map((c) => W.can[c][0].toLowerCase()).join(', ')})` })); },
      become(id) { me = team.find((t) => t.id === id); },
      signedIn: () => true,
      signOut: async () => {},
      async rpc(fn, args = {}) { return copy(asks[fn](copy(args))); },
      async server(body) {
        if (body.action === 'do') { acts[body.fn](copy(body.args)); return { ok: true, missed: [] }; }
        if (body.action === 'rooms') {
          need('rooms', 'safety');
          return copy({ rooms: rooms.filter((r) => r.here.length).map((r) => ({ ...r, here: r.here.length, private: !!r.private, case: caseOpen(r.id), danger: reports.some((x) => x.room === r.id && x.danger && isOpen(x)), noHost: !!r.noHost })).sort((a, b) => b.danger - a.danger || b.case - a.case || b.noHost - a.noHost || b.here - a.here) });
        }
        if (body.action === 'room') {
          const r = rooms.find((x) => x.id === body.roomId) || fail('not_found');
          if (r.door === 'support' || r.private) { if (!caseOpen(r.id)) fail('room_is_private'); need('safety'); write('room_look', {}); }
          return { people: r.here.map((n) => ({ id: who(n).id, nickname: n })) };
        }
        if (body.action === 'photos') return { photos: [photo('#FBE7D0'), photo('#DAF1E8')], gone: 0 };
        need('owner');
        if (body.action === 'team_add') {
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email || '')) fail('bad_email');
          asks.admin_team_save({ p_user: `t${next()}`, p_name: body.name, p_email: body.email, p_can: body.can, p_member_nickname: body.member, p_removed: false });
          return { code: sampleCode() };
        }
        write(body.action, { about: team.find((t) => t.id === body.id).name });
        return body.action === 'team_code' ? { code: sampleCode() } : { ok: true };
      },
    };
  };
})();
