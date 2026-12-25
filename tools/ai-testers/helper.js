// Holds three browsers as test users. Listens on this machine only.
// Start: node helper.js <web folder>     Use: ./do <tobi|zee|kemi> <look|tap|type|say|chat|send|shot|open> [text]
const http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const { chromium } = require('playwright');
const web = path.resolve(process.argv[2]), here = __dirname;
const WEB = +(process.env.WEB || 8090), CTL = WEB + 1, DIR = process.env.PROFILES || 'profiles';
let { all: RULES, wait: WAIT, ...PEOPLE } = JSON.parse(fs.readFileSync(path.join(here, 'people.json'), 'utf8'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.ico': 'image/x-icon', '.png': 'image/png', '.svg': 'image/svg+xml', '.css': 'text/css' };
http.createServer((q, r) => {
  let f = path.join(web, decodeURIComponent(q.url.split('?')[0]));
  if (!f.startsWith(web) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(web, 'index.html');
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(WEB, '127.0.0.1');

const tts = spawn(path.join(here, '../tts2/bin/python'), ['-W', 'ignore', path.join(here, 'tts.py'), ...Object.values(PEOPLE).map((p) => p.voice)], { stdio: ['pipe', 'pipe', 'inherit'] });
const waiting = []; require('readline').createInterface({ input: tts.stdout }).on('line', (l) => { const o = JSON.parse(l); if (o.ready) console.log('voices ready'); else waiting.shift()(o); });
const speech = (o) => new Promise((ok) => { waiting.push(ok); tts.stdin.write(JSON.stringify(o) + '\n'); });

// Hearing: the sound is turned into words on this machine and thrown away.
const stt = spawn(path.join(here, '../stt/bin/python'), [path.join(here, 'stt.py')], { stdio: ['pipe', 'pipe', 'inherit'] });
const asked = []; require('readline').createInterface({ input: stt.stdout }).on('line', (l) => { const o = JSON.parse(l); if (o.ready) console.log('listening ready'); else asked.shift()(o.text); });
const words = (pcm) => new Promise((ok) => { asked.push(ok); stt.stdin.write(JSON.stringify({ pcm }) + '\n'); });
const spoken = [];
const bag = (t) => new Set(t.toLowerCase().replace(/[^a-z ]/g, '').split(/ +/).filter(Boolean));
async function onHeard(who, pcm, talkers) {
  if (who !== [...here_][0]) return; // one of them listens for all three
  const mine = Object.values(PEOPLE).map((p) => p.nick), human = talkers.find((n) => n !== 'You' && !mine.includes(n));
  if (!human) return; // only listen to real people, not to each other
  const now = Date.now(); const text = (await words(pcm)).trim(); console.log(who, 'heard a person in', Date.now() - now, 'ms:', text.length, 'letters');
  const b = bag(text); if (!b.size) return;
  // Their own words coming back through someone's speaker.
  if (spoken.some((s) => now - s.at < 25000 && [...b].filter((w) => s.bag.has(w)).length / b.size > 0.6)) return;
  person(human + ' (speaking)', text);
}
// Runs in the page: the microphone is a silent line that spoken text is played into.
const fakeMic = () => {
  let ctx, dest;
  const start = () => { if (!ctx) { ctx = new AudioContext(); dest = ctx.createMediaStreamDestination(); } ctx.resume(); };
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c) => { if (!c || !c.audio) return real(c); start(); return dest.stream.clone(); };
  // Listens to each person's voice; when they pause, hands that sentence over to be turned into words.
  // The app labels whoever is speaking, which tells us whose voice it was.
  let ear; const heardTracks = new Set(), talked = new Map();
  setInterval(() => document.querySelectorAll('[aria-label*=", speaking"]').forEach((e) => { const n = e.getAttribute('aria-label').split(',')[0]; talked.set(n, Date.now()); if (n !== 'You') window.__talking(n); }), 100);
  const hear = (track, stream) => {
    if (heardTracks.has(track)) return; heardTracks.add(track);
    ear = ear || new AudioContext({ sampleRate: 16000 }); ear.resume();
    const src = ear.createMediaStreamSource(new MediaStream([track])), node = ear.createScriptProcessor(1024, 1, 1);
    let parts = [], before = [], quiet = 0, loud = 0, from = 0;
    const done = () => { if (loud >= 4) { const all = new Int16Array(parts.length * 1024); parts.forEach((b, i) => b.forEach((v, j) => (all[i * 1024 + j] = Math.max(-1, Math.min(1, v)) * 32767)));
      const u = new Uint8Array(all.buffer); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); window.__heard(btoa(s), [...talked].filter(([, at]) => at >= from - 300).map(([n]) => n)); }
      parts = []; quiet = loud = 0; };
    node.onaudioprocess = (e) => {
      const b = e.inputBuffer.getChannelData(0).slice(), level = Math.sqrt(b.reduce((t, v) => t + v * v, 0) / b.length);
      if (level > 0.008) { if (!parts.length) { parts = before.slice(); from = Date.now(); } parts.push(b); loud++; quiet = 0; }
      else if (parts.length) { parts.push(b); if (++quiet >= 6) done(); }
      before.push(b); if (before.length > 4) before.shift();
      if (parts.length > 230) done(); // about 15 seconds
    };
    src.connect(node); node.connect(ear.destination); track.addEventListener('ended', () => { done(); src.disconnect(); node.disconnect(); });
  };
  window.__pcs = []; const PC = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends PC { constructor(...a) { super(...a); const i = { ice: [], err: [], pc: this }; window.__pcs.push(i);
    i.servers = JSON.stringify((a[0]?.iceServers || []).map((s) => s.urls));
    this.addEventListener('track', (e) => { if (e.track.kind === 'audio') hear(e.track, e.streams[0]); });
    this.addEventListener('icecandidate', (e) => e.candidate && i.ice.push(e.candidate.type + '/' + (e.candidate.relayProtocol || e.candidate.protocol)));
    this.addEventListener('icecandidateerror', (e) => i.err.push(e.errorCode + ' ' + e.errorText + ' ' + e.url)); } };
  window.__say = async (b64) => {
    start(); const a = await ctx.decodeAudioData(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer);
    const s = ctx.createBufferSource(); s.buffer = a; s.connect(dest); s.start(); window.__now = s;
  };
  window.__hush = () => { try { window.__now.stop(); } catch {} };
};
const pages = {};
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { tts.kill(); stt.kill(); Object.values(brains).forEach((b) => b.p.kill()); setTimeout(() => process.exit(0), 1500); });
const look = (p) => p.evaluate(() => {
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width && r.height; };
  const taps = [...document.querySelectorAll('button,a,input,textarea,[role=button],[role=tab],[role=checkbox],[role=radio],[role=link]')].filter(seen)
    .map((e) => (e.getAttribute('aria-label') || e.innerText || e.placeholder || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  return { text: document.body.innerText.slice(0, 2500), taps: [...new Set(taps)] };
});
async function tap(p, t) {
  for (const exact of [true, false])
    for (const l of [p.getByLabel(t, { exact }), p.getByRole('button', { name: t, exact }), p.getByText(t, { exact })]) {
      const v = l.filter({ visible: true }); if (await v.count()) { await v.last().click({ timeout: 4000 }); return 'tapped'; }
    }
  throw new Error('Nothing on screen called: ' + t);
}
const box = 'textarea[aria-label="Write a message"],input[aria-label="Write a message"]';
async function openChat(p) {
  if (!(await p.locator(box).filter({ visible: true }).count())) { await p.getByRole('button', { name: /^Chat/ }).last().click({ timeout: 4000 }); await p.locator(box).waitFor({ timeout: 4000 }); }
}
const acts = {
  look, tap,
  open: async (p, t) => { await p.goto('http://127.0.0.1:' + WEB + '/' + (t || '')); return 'opened'; },
  type: async (p, t) => { const [label, ...rest] = t.split('='); await p.getByLabel(label, { exact: true }).or(p.getByPlaceholder(label, { exact: true })).and(p.locator('input,textarea')).last().fill(rest.join('='), { timeout: 4000 }); return 'typed'; },
  shot: async (p, _, who) => { const f = path.join(here, who + '.png'); await p.screenshot({ path: f }); return f; },
  say: async (p, t, who) => { spoken.push({ at: Date.now(), bag: bag(t) }); const s = await speech({ voice: PEOPLE[who].voice, speed: PEOPLE[who].speed, text: t }); await p.evaluate((b) => window.__say(b), s.wav); return { speaking_seconds: s.seconds }; },
  send: async (p, t) => { await openChat(p); await p.locator(box).last().fill(t, { timeout: 4000 }); await p.getByRole('button', { name: 'Send', exact: true }).last().click({ timeout: 4000 }); return 'sent'; },
  net: (p) => p.evaluate(() => window.__pcs.map((i) => ({ state: i.pc.connectionState, ice: i.ice, err: [...new Set(i.err)], servers: JSON.stringify((i.pc.getConfiguration().iceServers || []).map((s) => s.urls)) }))),
  chat: async (p) => { await openChat(p); return p.evaluate(() => [...document.querySelectorAll('[aria-label$="Opens save, block and report"]')].filter((e) => e.parentElement.children.length === 2 && e.nextElementSibling)
    .map((e) => ({ from: e.innerText.trim(), text: e.nextElementSibling.innerText.trim() }))); },
};
// The conversation. Each user has one open Haiku process; it hears everything said and answers when it's their go.
// A person speaks or types -> one of them answers (whoever was named, else whoever has been quiet longest), then
// up to two others join in. A person speaking always cuts them off. They only talk; they don't write in chat.
// They leave a pause before answering (people.json: "wait", seconds from-to), and hold on while a person is talking.
let personAt = 0;
const gap = () => (WAIT[0] + Math.random() * (WAIT[1] - WAIT[0])) * 1000;
const log = [], seen = {}, last = {}, here_ = new Set(), brains = {};
let turn = 0, solo = 0, lines = 0, voiceFree = 0, busy = false, quietFrom = Date.now(), chatSeen = 0;
const MAX_LINES = +(process.env.MAX_LINES || 400); // stops the test from running (and costing) for ever
function brain(who) {
  if (brains[who]) return brains[who];
  const p = spawn('claude', ['-p', '--model', 'haiku', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--tools', '', '--strict-mcp-config',
    '--setting-sources', '', '--no-session-persistence', '--system-prompt', RULES + '\n' + PEOPLE[who].who], { stdio: ['pipe', 'pipe', 'inherit'], cwd: here });
  const asks = []; let text = '';
  require('readline').createInterface({ input: p.stdout }).on('line', (l) => { let o; try { o = JSON.parse(l); } catch { return; }
    if (o.type === 'assistant') { text = o.message.content.filter((c) => c.type === 'text').map((c) => c.text).join(' '); if (text && asks[0]) asks[0].ok(text); }
    if (o.type === 'result') { if (o.is_error) console.log(who, 'brain error', String(o.result).slice(0, 200)); const a = asks.shift(); if (a) a.ok(o.is_error ? '' : text); text = ''; } });
  p.on('exit', (c) => { console.log(who, 'brain closed', c); if (brains[who] && brains[who].p === p) delete brains[who]; asks.forEach((a) => a.ok('')); });
  return (brains[who] = { p, ask: (m) => new Promise((ok) => { asks.push({ ok }); p.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: m } }) + '\n'); }) });
}
const pick = (not) => [...here_].filter((w) => w !== not).sort((x, y) => (last[x] || 0) - (last[y] || 0))[0];
async function go(who, more, my, note) {
  const pause = gap();
  if (!who || my !== turn || lines >= MAX_LINES) return;
  const t0 = Date.now(), news = log.slice(Math.max(seen[who] || 0, log.length - 10)); seen[who] = log.length; busy = true;
  let t = (await brain(who).ask([...news, ...(note ? ['(' + note + ')'] : [])].join('\n') || '(Your go.)')).replace(/[*_"#]|\p{Extended_Pictographic}/gu, '').replace(/\s+/g, ' ').trim();
  const t1 = Date.now(); if (my !== turn) return; if (!t) { busy = false; return; }
  const s = await speech({ voice: PEOPLE[who].voice, speed: PEOPLE[who].speed, text: t }); const t2 = Date.now();
  while (my === turn && Date.now() < Math.max(voiceFree, personAt) + pause) await new Promise((r) => setTimeout(r, 50));
  if (my !== turn) return;
  spoken.push({ at: Date.now(), bag: bag(t) }); if (spoken.length > 30) spoken.shift();
  await pages[who].evaluate((b) => window.__say(b), s.wav).catch((e) => console.log(who, 'voice failed', e.message.split('\n')[0]));
  console.log(who, 'thought', t1 - t0, 'voice', t2 - t1, 'waited', personAt ? Date.now() - personAt : 0, 'said', JSON.stringify(t));
  lines++; log.push(PEOPLE[who].nick + ': ' + t); last[who] = Date.now(); voiceFree = Date.now() + s.seconds * 1000 + 150; quietFrom = voiceFree; busy = false;
  if (more > 0) go(pick(who), more - 1, my); // the next one thinks while this one is still speaking
}
function person(from, text) {
  log.push(from + ': ' + text); quietFrom = Date.now(); solo = 0; voiceFree = 0; personAt = Math.max(personAt, Date.now() - 1200); const my = ++turn;
  for (const w of here_) pages[w].evaluate(() => window.__hush()).catch(() => {});
  go([...here_].find((w) => new RegExp('\\b(' + PEOPLE[w].hear + ')\\b', 'i').test(text)) || pick(), 2, my);
}
let checking = false;
setInterval(async () => {
  const w = [...here_][0]; if (!w || checking) return; checking = true;
  try {
    const all = await acts.chat(pages[w]); if (all.length < chatSeen) chatSeen = all.length;
    const mine = Object.values(PEOPLE).map((p) => p.nick); for (const m of all.slice(chatSeen)) if (!mine.includes(m.from)) person(m.from + ' (typed)', m.text);
    chatSeen = all.length;
  } catch {}
  if (!busy && solo < 10 && Date.now() - quietFrom > 9000) { solo++; quietFrom = Date.now(); go(pick(), 1, turn, 'The room is quiet. Liven it up with something new.'); }
  checking = false;
}, 250);
// "start": they are in the room, begin. "stop": they go silent (still in the room).
acts.start = async (p, t, who) => { here_.add(who); brain(who); return 'on'; };
acts.stop = async (p, t, who) => { here_.delete(who); return 'off'; };
// "enter <room name>": from Home or Talk, join that room, turn the mic on and start talking.
acts.enter = async (p, title, who) => {
  if (!(await look(p)).text.startsWith('Talk')) await tap(p, 'Talk. Join a conversation');
  for (let i = 0; i < 8; i++) { await new Promise((r) => setTimeout(r, 1200)); try { await tap(p, title); break; } catch { await tap(p, 'Try again').catch(() => {}); } }
  await p.getByLabel("You're muted. Tap to talk").last().click({ timeout: 20000 });
  return acts.start(p, '', who);
};
// "reload": read people.json again and carry on in the room with the new characters.
acts.reload = async () => {
  ({ all: RULES, wait: WAIT, ...PEOPLE } = JSON.parse(fs.readFileSync(path.join(here, 'people.json'), 'utf8')));
  for (const w of Object.keys(brains)) { const b = brains[w]; delete brains[w]; b.p.kill(); }
  for (const w of here_) { seen[w] = 0; brain(w); }
  turn++; busy = false; return 'reloaded';
};
acts.log = async () => log.slice(-25);
(async () => {
  await Promise.all(Object.keys(PEOPLE).map(async (who) => {
    const c = await chromium.launchPersistentContext(path.join(here, DIR, who), { channel: 'chromium', headless: true, viewport: { width: 400, height: 850 }, permissions: ['microphone'], args: ['--autoplay-policy=no-user-gesture-required'] });
    await c.exposeFunction('__talking', (n) => { if (!Object.values(PEOPLE).some((p) => p.nick === n)) personAt = Date.now(); });
    await c.exposeFunction('__heard', (pcm, talkers) => onHeard(who, pcm, talkers)); await c.addInitScript(fakeMic);
    c.on('page', (g) => g); const lg = (t) => console.log(who, new Date().toISOString().slice(11, 19), t);
    c.on('response', async (r) => { if (/functions\/v1|livekit/.test(r.url())) { let t = ''; try { t = await r.text(); } catch {} lg(r.status() + ' ' + r.url().split('?')[0].slice(-50) + ' ' + (r.request().postData() || '').slice(0, 160) + ' -> ' + t.replace(/ey[\w.-]+/g, 'TOKEN').slice(0, 300)); } });
    c.on('requestfailed', (r) => lg('FAILED ' + r.url().split('?')[0] + ' ' + r.failure()?.errorText));
    c.on('console', (m) => m.type() !== 'log' && lg('console ' + m.text().replace(/ey[\w.-]+/g, 'TOKEN').slice(0, 250)));
    const p = (pages[who] = c.pages()[0] || (await c.newPage())); await p.bringToFront(); await p.goto('http://127.0.0.1:' + WEB + '/');
  }));
  http.createServer((q, r) => {
    let b = ''; q.on('data', (d) => (b += d)).on('end', async () => {
      try { const { who, act, text = '' } = JSON.parse(b); const p = pages[who]; r.end(JSON.stringify(await acts[act](p, text, who), null, 1) + '\n'); }
      catch (e) { r.end('ERROR ' + e.message.split('\n')[0] + '\n'); }
    });
  }).listen(CTL, '127.0.0.1', () => console.log('ready'));
})();
