// Holds three browsers as test users. Listens on this machine only.
// Start: node helper.js <web folder>     Use: ./do <tobi|zee|kemi> <look|tap|type|say|chat|send|shot|open> [text]
const http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const { chromium } = require('playwright');
const web = path.resolve(process.argv[2]), here = __dirname;
const PEOPLE = {
  tobi: { voice: 'en-us+m3', rate: 180, pitch: 45 },
  zee: { voice: 'en-us+f2', rate: 215, pitch: 70 },
  kemi: { voice: 'en-gb-scotland+f4', rate: 160, pitch: 35 },
};
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.ico': 'image/x-icon', '.png': 'image/png', '.svg': 'image/svg+xml', '.css': 'text/css' };
http.createServer((q, r) => {
  let f = path.join(web, decodeURIComponent(q.url.split('?')[0]));
  if (!f.startsWith(web) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(web, 'index.html');
  r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(8090, '127.0.0.1');

const tts = spawn('python3', [path.join(here, 'tts.py')], { stdio: ['pipe', 'pipe', 'inherit'] });
const waiting = []; require('readline').createInterface({ input: tts.stdout }).on('line', (l) => waiting.shift()(JSON.parse(l)));
const speech = (o) => new Promise((ok) => { waiting.push(ok); tts.stdin.write(JSON.stringify(o) + '\n'); });

// Runs in the page: the microphone is a silent line that spoken text is played into.
const fakeMic = () => {
  let ctx, dest;
  const start = () => { if (!ctx) { ctx = new AudioContext(); dest = ctx.createMediaStreamDestination(); } ctx.resume(); };
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c) => { if (!c || !c.audio) return real(c); start(); return dest.stream.clone(); };
  window.__say = async (b64) => {
    start(); const a = await ctx.decodeAudioData(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer);
    const s = ctx.createBufferSource(); s.buffer = a; s.connect(dest); s.start();
  };
};
const pages = {};
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { tts.kill(); setTimeout(() => process.exit(0), 1500); });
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
  open: async (p, t) => { await p.goto('http://127.0.0.1:8090/' + (t || '')); return 'opened'; },
  type: async (p, t) => { const [label, ...rest] = t.split('='); await p.getByLabel(label).or(p.getByPlaceholder(label)).last().fill(rest.join('='), { timeout: 4000 }); return 'typed'; },
  shot: async (p, _, who) => { const f = path.join(here, who + '.png'); await p.screenshot({ path: f }); return f; },
  say: async (p, t, who) => { const s = await speech({ ...PEOPLE[who], text: t }); await p.evaluate((b) => window.__say(b), s.wav); return { speaking_seconds: s.seconds, bad_voice: s.bad_voice }; },
  send: async (p, t) => { await openChat(p); await p.locator(box).last().fill(t, { timeout: 4000 }); await p.getByRole('button', { name: 'Send', exact: true }).last().click({ timeout: 4000 }); return 'sent'; },
  chat: async (p) => { await openChat(p); return p.evaluate(() => [...document.querySelectorAll('[aria-label$="Opens save, block and report"]')].filter((e) => e.parentElement.children.length === 2 && e.nextElementSibling)
    .map((e) => ({ from: e.innerText.trim(), text: e.nextElementSibling.innerText.trim() }))); },
};
// The fast path. "turn <reply>": post it, speak it, then wait (up to 20s) for the next new message, Sammy's first.
// "turn" with no text only waits.
const read = {};
acts.turn = async (p, t, who) => {
  if (t) { await openChat(p); await Promise.all([acts.send(p, t), acts.say(p, t, who)]); }
  for (const end = Date.now() + 20000; Date.now() < end; await new Promise((r) => setTimeout(r, 150))) {
    const all = await acts.chat(p), fresh = all.slice(read[who] || 0);
    if (fresh.length) { read[who] = all.length; return fresh.sort((a, b) => /sammy/i.test(b.from) - /sammy/i.test(a.from)); }
  }
  return [];
};
(async () => {
  await Promise.all(Object.keys(PEOPLE).map(async (who) => {
    const c = await chromium.launchPersistentContext(path.join(here, 'profiles', who), { headless: true, viewport: { width: 400, height: 850 }, permissions: ['microphone'], args: ['--autoplay-policy=no-user-gesture-required'] });
    await c.addInitScript(fakeMic);
    const p = (pages[who] = c.pages()[0] || (await c.newPage())); await p.bringToFront(); await p.goto('http://127.0.0.1:8090/');
  }));
  http.createServer((q, r) => {
    let b = ''; q.on('data', (d) => (b += d)).on('end', async () => {
      try { const { who, act, text = '' } = JSON.parse(b); const p = pages[who]; r.end(JSON.stringify(await acts[act](p, text, who), null, 1) + '\n'); }
      catch (e) { r.end('ERROR ' + e.message.split('\n')[0] + '\n'); }
    });
  }).listen(8091, '127.0.0.1', () => console.log('ready'));
})();
