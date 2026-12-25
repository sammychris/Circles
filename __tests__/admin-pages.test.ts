// Opens the admin with its sample data, the way someone would, and presses its buttons.
import { readFileSync } from 'fs';
import { join } from 'path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { JSDOM } = require('jsdom');

const dir = join(__dirname, '..', 'admin');
const file = (name: string) => readFileSync(join(dir, name), 'utf8');
const SCRIPTS = ['config.js', 'words.js', 'live.js', 'sample.js', 'app.js'];
const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));

type Page = {
  text: () => string;
  go: (to: string) => Promise<void>;
  press: (words: string, within?: Element) => Promise<void>;
  fill: (label: string, value: string, within?: Element) => void;
  card: (words: string) => Element;
  as: (id: string) => Promise<void>;
  errors: string[];
  document: Document;
  window: any;
};
const open_: any[] = [];

async function open(before?: (window: any) => void): Promise<Page> {
  const dom = new JSDOM(file('index.html').replace(/<script src=.*<\/script>/g, ''), { url: 'https://admin.example/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  open_.push(window);
  window.scrollTo = () => {};
  const errors: string[] = [];
  window.addEventListener('error', (e: any) => errors.push(e.message));
  window.addEventListener('unhandledrejection', (e: any) => errors.push(String(e.reason)));
  for (const s of SCRIPTS) {
    window.eval(file(s));
    if (s === 'config.js') before?.(window);
  }
  await window.AdminApp.ready;
  await wait();
  const document = window.document as Document;
  const find = (sel: string, words: string, within: ParentNode = document) =>
    [...within.querySelectorAll(sel)].find((b) => b.textContent!.trim().replace(/\s+/g, ' ') === words || b.textContent!.trim().startsWith(words)) as HTMLElement | undefined;
  return {
    window, document, errors,
    text: () => document.body.textContent!.replace(/\s+/g, ' '),
    go: async (to) => { window.location.hash = `#/${to}`; await wait(5); await wait(5); },
    press: async (words, within) => {
      const b = find('button, a', words, within);
      if (!b) throw new Error(`No button "${words}" on: ${document.body.textContent!.slice(0, 800)}`);
      b.click();
      await wait(5);
      await wait(5);
    },
    fill: (label, value, within = document as unknown as Element) => {
      const l = find('label', label, within) as HTMLLabelElement | undefined;
      if (!l) throw new Error(`No field "${label}"`);
      const input = (l.htmlFor ? document.getElementById(l.htmlFor) : l.querySelector('input')) as any;
      if (input.type === 'checkbox') input.checked = value === 'yes';
      else input.value = value;
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
      input.dispatchEvent(new window.Event('change', { bubbles: true }));
    },
    card: (words) => [...document.querySelectorAll('.card')].find((c) => c.textContent!.includes(words))!,
    as: async (id) => { const s = document.querySelector('.sample select') as HTMLSelectElement; s.value = id; s.dispatchEvent(new window.Event('change')); await wait(10); await wait(5); },
  };
}
afterEach(() => open_.splice(0).forEach((w) => w.close()));

describe('the admin with sample data', () => {
  it('opens on Safety, danger first, and says it is sample data', async () => {
    const p = await open();
    expect(p.text()).toContain('Sample data.');
    const rows = [...p.document.querySelectorAll('.row')].map((r) => r.textContent!);
    expect(rows[0]).toContain('Danger pressed');
    expect(rows.length).toBeGreaterThan(8);
    expect(p.document.title).toContain('DANGER');
    expect(p.errors).toEqual([]);
  });

  it('every page opens', async () => {
    const p = await open();
    for (const to of ['safety', 'safety/done', 'people', 'hosts', 'hosts/done', 'hosts/all', 'messages', 'messages/appeals-done', 'messages/help', 'messages/help-done', 'rooms', 'groups', 'groups/times', 'settings', 'team', 'record']) {
      await p.go(to);
      const main = p.document.querySelector('main')!.textContent!;
      expect({ to, main: main.slice(0, 200) }).not.toEqual({ to, main: expect.stringMatching(/That didn’t open|Not here|undefined|\[object|NaN/) });
      expect(p.document.querySelectorAll('h1')).toHaveLength(1);
    }
    expect(p.errors).toEqual([]);
  });

  it('every report opens, and every person', async () => {
    const p = await open();
    for (const show of ['safety', 'safety/done', 'people']) {
      await p.go(show);
      const links = [...p.document.querySelectorAll('a.row')].map((a) => a.getAttribute('href')!.slice(2));
      expect(links.length).toBeGreaterThan(1);
      for (const l of links) {
        await p.go(l);
        expect({ l, t: p.document.querySelector('main')!.textContent }).not.toEqual({ l, t: expect.stringMatching(/That didn’t open|undefined|\[object|NaN/) });
      }
    }
    expect(p.errors).toEqual([]);
  });

  it('pausing someone from a report: needs a rule and a note, empties their room, and can be undone', async () => {
    const p = await open();
    await p.press('Hate or harassment');
    expect(p.text()).toContain('Kept insulting people');
    await p.press("I'm on it");
    expect(p.text()).toContain("You're on it");
    await p.press('Pause');
    p.fill('Which rule?', '');
    p.fill('Note for the team', 'Three people said the same.');
    await p.press('Pause loudmouth');
    expect(p.text()).toContain('Choose the rule');
    p.fill('Which rule?', 'hate');
    await p.press('Pause loudmouth');
    expect(p.document.getElementById('toast')!.textContent).toContain('loudmouth is paused');
    expect(p.window.location.hash).toBe('#/safety');
    await p.go('people');
    p.fill('Find someone', 'loud');
    await wait(350);
    expect(p.document.querySelector('.row')!.textContent).toContain('Paused');
    await p.go('record');
    await p.press('Undo this');
    p.fill('Why?', 'Wrong person');
    await p.press('Undo it');
    expect(p.text()).toContain('Undone by Owner');
    expect(p.errors).toEqual([]);
  });

  it('someone in need is never offered as the one to punish', async () => {
    const p = await open();
    await p.go('safety');
    const needy = [...p.document.querySelectorAll('a.row')].find((r) => r.textContent!.includes('Worried about'))!;
    await p.go(needy.getAttribute('href')!.slice(2));
    const buttons = [...p.document.querySelectorAll('main button')].map((b) => b.textContent);
    expect(buttons).not.toContain('Pause');
    expect(buttons).not.toContain('Warn');
  });

  it('approving a professional asks for the licence check first', async () => {
    const p = await open();
    await p.go('hosts');
    const juno = p.card('June Kade');
    await p.press('Approve', juno);
    await p.press('Approve', juno);
    expect(juno.textContent).toContain('Look up their licence first');
    p.fill('I looked up this licence', 'yes', juno);
    p.fill('Where did you check?', 'the public register', juno);
    await p.press('Approve', juno);
    expect(p.card('June Kade')).toBeUndefined();
  });

  it('agreeing with an appeal opens the account again', async () => {
    const p = await open();
    await p.go('messages');
    const c = p.card('My little brother');
    await p.press("They're right", c);
    await p.press('Take it back and tell them', c);
    await p.go('people');
    p.fill('Find someone', 'indigo');
    await wait(350);
    expect(p.document.querySelector('.row')!.textContent).not.toContain('Paused');
  });

  it('live rooms never say who is in a support room, unless there is a report from it', async () => {
    const p = await open();
    await p.go('rooms');
    const quiet = p.card('Feeling low');
    expect(quiet.textContent).toContain('Who is in this room is private');
    expect([...quiet.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['End room']);
    const loud = p.card('Late night talk');
    await p.press('Who is here', loud);
    expect(loud.textContent).toContain('mint_tea');
    await p.press('End room', loud);
    p.fill('Note for the team', 'Too much shouting', loud);
    await p.press('End it for', loud);
    expect(p.card('Late night talk')).toBeUndefined();
  });

  it('adding an admin, and each admin only sees their own pages', async () => {
    const p = await open();
    await p.go('team');
    await p.press('Add an admin');
    p.fill('Name', 'Ada');
    p.fill('Email', 'ada@example.com');
    await p.press('Add them');
    expect(p.text()).toContain('Tick at least one thing');
    p.fill('Messages', 'yes');
    await p.press('Add them');
    expect(p.text()).toMatch(/A sign-in code for Ada ?\d{6}/);
    await p.as('femi');
    expect([...p.document.querySelectorAll('#menu a')].map((a) => a.textContent!.replace(/\d+$/, ''))).toEqual(['Hosts', 'Messages', 'Record']);
    await p.go('team');
    expect(p.text()).toContain("don't have permission");
    await p.go('safety');
    expect(p.document.querySelector('.row')).toBeNull();
    expect(p.errors).toEqual([]);
  });

  it('an admin never handles a report about themselves, and is told there is one', async () => {
    const p = await open();
    await p.as('rosa');
    expect(p.text()).toContain('1 report is about you');
    expect(p.document.querySelector('main')!.textContent).not.toContain('Talked over everyone');
  });

  it('a long list comes a page at a time', async () => {
    const p = await open();
    await p.go('people');
    expect(p.document.querySelectorAll('.row')).toHaveLength(30);
    await p.press('Show more');
    expect(p.document.querySelectorAll('.row')).toHaveLength(60);
    await p.press('Show more');
    const names = [...p.document.querySelectorAll('.row strong')].map((s) => s.textContent);
    expect(new Set(names).size).toBe(78);
  });

  it('what people write is shown as words, never run', async () => {
    const p = await open((w) => { w.CIRCLES_ADMIN = { url: '', key: '' }; });
    p.window.AdminApp.api.rpc = async (fn: string) => (fn === 'admin_messages' ? [{ id: 1, key: 1, kind: 'idea', member: '<b>x</b>', member_id: null, body: '<img src=x onerror="window.bad=1">', at: new Date().toISOString() }] : null);
    await p.go('messages/help');
    expect(p.document.querySelector('main img')).toBeNull();
    expect(p.text()).toContain('<img src=x');
    for (const f of SCRIPTS) expect(file(f)).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  });
});

describe('signing in to the real one', () => {
  // A stand-in for Supabase: enough to walk through the two steps.
  function server(window: any, over: Record<string, (body: any, headers: any) => [number, any]> = {}) {
    const calls: string[] = [];
    const token = { access_token: 'one', refresh_token: 'r', expires_in: 3600 };
    const answers: Record<string, (body: any, headers: any) => [number, any]> = {
      '/auth/v1/token?grant_type=password': (b) => (b.password === 'right password' ? [200, token] : [400, { error: 'invalid_grant' }]),
      '/auth/v1/user': () => [200, { factors: [] }],
      '/auth/v1/factors': () => [200, { id: 'f1', totp: { qr_code: '<svg></svg>', secret: 'SECRET' } }],
      '/auth/v1/factors/f1/challenge': () => [200, { id: 'c1' }],
      '/auth/v1/factors/f1/verify': (b) => (b.code === '123456' ? [200, { ...token, access_token: 'two' }] : [422, { error: 'bad' }]),
      '/auth/v1/logout?scope=local': () => [204, null],
      '/rest/v1/rpc/admin_me': (_b, h) => [200, { id: 'x', name: 'Owner', role: 'owner', can: ['safety', 'owner'], code: h.Authorization === 'Bearer two' }],
      '/rest/v1/rpc/admin_counts': () => [200, { safety: 0, danger: 0 }],
      '/rest/v1/rpc/admin_inbox': () => [200, { items: [], about_you: 0 }],
      ...over,
    };
    window.CIRCLES_ADMIN = { url: 'https://db.example/', key: 'public' };
    window.fetch = async (url: string, o: any) => {
      const path = url.replace('https://db.example', '');
      calls.push(path);
      const [status, data] = answers[path](o.body ? JSON.parse(o.body) : null, o.headers);
      return { status, ok: status < 300, json: async () => data };
    };
    window.AbortSignal.timeout = () => undefined;
    return calls;
  }

  it('password, then the 6-digit code, then the pages', async () => {
    let calls: string[] = [];
    const p = await open((w) => { calls = server(w); });
    expect(p.text()).not.toContain('Sample data');
    p.fill('Email', 'a@b.c');
    p.fill('Password', 'wrong');
    const send = async () => { (p.document.querySelector('form') as any).dispatchEvent(new p.window.Event('submit', { cancelable: true })); await wait(20); };
    await send();
    expect(p.text()).toContain("don't match");
    p.fill('Password', 'right password');
    await send();
    expect(p.text()).toContain('Set up your second step');
    p.fill('6-digit code', '000000');
    await send();
    expect(p.text()).toContain("isn't right");
    p.fill('6-digit code', '123 456');
    await send();
    expect(p.text()).toContain('Nothing waiting. All clear.');
    expect(calls).toContain('/rest/v1/rpc/admin_inbox');
    expect(p.window.localStorage.length).toBe(0);
  });

  it("someone who isn't an admin gets nowhere", async () => {
    const p = await open((w) => { server(w, { '/rest/v1/rpc/admin_me': () => [200, null] }); });
    p.fill('Email', 'a@b.c');
    p.fill('Password', 'right password');
    (p.document.querySelector('form') as any).dispatchEvent(new p.window.Event('submit', { cancelable: true }));
    await wait(20);
    expect(p.text()).toContain("isn't on the Circles team");
    expect(p.document.querySelector('#menu')).toBeNull();
  });
});
