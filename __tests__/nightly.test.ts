import { readFileSync } from 'fs';
import { join } from 'path';
import ts from 'typescript';
import { markNightly, nightlyLine, nightlyNext, nightlyOn } from '../src/rooms/nightly';
import { roomPhase } from '../src/rooms/phase';
import type { ScheduledRoom } from '../src/rooms/schedule';

jest.mock('../src/lib/supabase', () => ({ supabase: {} }));

// Home's lit doors exactly as they are in the Supabase function.
const source = readFileSync(join(__dirname, '..', 'supabase', 'functions', 'livekit-token', 'index.ts'), 'utf8');
const block = source.slice(source.indexOf('// BEGIN MATCHING'), source.indexOf('// END MATCHING'));
const js = ts.transpileModule(`${block}\nmodule.exports = { doorLights };`, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021 },
}).outputText;
const mod: { exports: Record<string, unknown> } = { exports: {} };
new Function('module', 'exports', js)(mod, mod.exports);
type Room = { door: string; capacity: number; private?: boolean; nightly_id?: string; people: string[] };
type Light = { here: number; seat: boolean };
const doorLights = mod.exports.doorLights as (
  rooms: Room[],
  me: string,
  avoid: Set<string>,
) => { open: number; doors: Record<'talk' | 'play' | 'learn', Light>; nightly: Light };
const OFF = { here: 0, seat: false };
const nobody = new Set<string>();

describe('lit doors', () => {
  it('counts the people behind each door, and says when there is a seat', () => {
    const got = doorLights(
      [
        { door: 'talk', capacity: 6, people: ['a', 'b'] },
        { door: 'talk', capacity: 6, people: ['c'] },
        { door: 'play', capacity: 2, people: ['d', 'e'] },
        { door: 'learn', capacity: 6, people: [] },
      ],
      'me',
      nobody,
    );
    expect(got.doors).toEqual({ talk: { here: 3, seat: true }, play: { here: 2, seat: false }, learn: OFF });
    expect(got.open).toBe(5);
  });

  it('never says anything about support rooms or invite-only rooms', () => {
    const got = doorLights(
      [
        { door: 'support', capacity: 10, people: ['a', 'b', 'c'] },
        { door: 'talk', capacity: 6, private: true, people: ['d', 'e'] },
      ],
      'me',
      nobody,
    );
    expect(got).toEqual({ open: 0, doors: { talk: OFF, play: OFF, learn: OFF }, nightly: OFF });
    expect(Object.keys(got.doors)).not.toContain('support');
  });

  it('leaves out rooms with somebody blocked, the same as the door’s own list', () => {
    const got = doorLights([{ door: 'talk', capacity: 6, people: ['a', 'blocked'] }], 'me', new Set(['blocked']));
    expect(got.doors.talk).toEqual(OFF);
    expect(got.open).toBe(0);
  });

  it('does not light a door for the person looking at it', () => {
    const got = doorLights([{ door: 'talk', capacity: 6, people: ['me'] }], 'me', nobody);
    expect(got.doors.talk).toEqual(OFF);
    expect(got.open).toBe(1);
  });

  it('counts the nightly hour behind Talk and by itself', () => {
    const got = doorLights(
      [
        { door: 'talk', capacity: 8, nightly_id: 'n', people: ['a', 'b'] },
        { door: 'talk', capacity: 6, people: ['c'] },
      ],
      'me',
      nobody,
    );
    expect(got.doors.talk.here).toBe(3);
    expect(got.nightly).toEqual({ here: 2, seat: true });
  });
});

const MIN = 60_000;
const AT = new Date(2026, 11, 25, 21, 0);
const at = (minutes: number) => AT.getTime() + minutes * MIN;
const night = (startsAt: Date, extra: Partial<ScheduledRoom> = {}): ScheduledRoom => ({
  id: startsAt.toISOString(),
  groupId: 'g',
  door: 'talk',
  title: 'The nightly hour',
  topic: null,
  language: null,
  level: null,
  capacity: 8,
  startsAt,
  private: false,
  hostNickname: null,
  going: 0,
  reminded: false,
  regular: false,
  mine: false,
  ...extra,
});

describe('the nightly hour', () => {
  const tomorrow = new Date(at(24 * 60));
  const marked = markNightly([night(tomorrow), night(AT), night(AT, { id: 'other', groupId: null })], { groupId: 'g', time: '21:00', timeZone: 'Africa/Lagos' });

  it('marks only its own meetings', () => {
    expect(marked.map((r) => !!r.nightly)).toEqual([true, true, false]);
    expect(markNightly([night(AT)], null)[0].nightly).toBeUndefined();
  });

  it('shows tonight until the hour is over, then tomorrow, unless people are still there', () => {
    expect(nightlyNext(marked, 0, at(-60))?.startsAt).toEqual(AT);
    expect(nightlyNext(marked, 0, at(59))?.startsAt).toEqual(AT);
    expect(nightlyNext(marked, 0, at(60))?.startsAt).toEqual(tomorrow);
    expect(nightlyNext(marked, 3, at(60))?.startsAt).toEqual(AT);
    expect(nightlyNext(marked, 3, at(120))?.startsAt).toEqual(tomorrow);
  });

  it('keeps everybody in one place when the time was moved tonight', () => {
    const moved = { ...night(new Date(at(30)), { id: 'moved' }), nightly: true };
    expect(nightlyNext([...marked, moved], 2, at(40))?.id).toBe('moved');
  });

  it('says its time at home only when this phone’s clock differs', () => {
    expect(nightlyLine(marked[1], false)).toBe('When everyone comes in');
    const [abroad] = markNightly([night(new Date(2026, 11, 25, 15, 0))], { groupId: 'g', time: '21:00', timeZone: 'Africa/Lagos' });
    expect(nightlyLine(abroad, false)).toBe('When everyone comes in, 9 pm in Lagos');
  });

  it('says how many are in it, and never pretends', () => {
    expect(nightlyLine(marked[1], true, { here: 0, seat: true })).toBe('Open now. Be the first in');
    expect(nightlyLine(marked[1], true, { here: 1, seat: true })).toBe('1 person here now');
    expect(nightlyLine(marked[1], true, { here: 5, seat: true })).toBe('5 people here now');
    expect(nightlyLine(marked[1], true, { here: 8, seat: false })).toBe('8 here now. The next room opens for you');
  });

  it('lets someone left alone wait while the hour is on, and counts down after it', () => {
    const alone = { count: 1, everLive: true, isSupport: false, hostPresent: false };
    expect(roomPhase({ ...alone, moreComing: nightlyOn(AT, at(30)) })).toBe('waiting');
    expect(roomPhase({ ...alone, moreComing: nightlyOn(AT, at(61)) })).toBe('countdown');
    expect(roomPhase({ ...alone, count: 2, moreComing: true })).toBe('live');
  });
});
