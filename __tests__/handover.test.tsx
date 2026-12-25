// Several phones in one room, each with its own table, joined by a make-believe voice service: what
// happens to a game when the person who started it goes, drops out, or comes back.
// @ts-expect-error comes with jest-expo, without types
import { act, create } from 'react-test-renderer';
import type { DraughtsGame } from '../src/games/draughts/engine';
import { legalMoves } from '../src/games/draughts/engine';
import type { MafiaPublic, MafiaSecret } from '../src/games/mafia/engine';
import type { WhotPublic } from '../src/games/whot/engine';
import { SEAT_KEPT_MS, leadOf, takesOver } from '../src/table/handover';
import { useTable } from '../src/table/useTable';
import type { DataListener } from '../src/voice/useVoiceRoom';

type Table = ReturnType<typeof useTable>;
type Phone = {
  id: string;
  table: () => Table;
  steady: boolean;
  reconnects: number;
  hears: Map<string, Set<DataListener>>;
  view: { update(el: unknown): void; unmount(): void };
  // Stable, as useVoiceRoom's are.
  publish?: Parameters<typeof useTable>[0];
  listen?: Parameters<typeof useTable>[1];
  me?: { id: string; nickname: string };
};

class Room {
  phones = new Map<string, Phone>();
  // Who the voice service thinks is here (a cut-off phone may not know it's gone).
  here: string[] = [];

  async draw() {
    await act(async () => {
      for (const p of this.phones.values()) p.view?.update(this.element(p));
    });
  }

  element(p: Phone) {
    const others = this.here.filter((id) => id !== p.id);
    const people = [p.id, ...others].map((id) => ({ id, isHost: false, nickname: id.toUpperCase() }));
    return <Seat phone={p} people={people} room={this} live={people.length > 1} />;
  }

  async enter(id: string) {
    const p = { id, steady: true, reconnects: 0, hears: new Map() } as unknown as Phone;
    this.phones.set(id, p);
    this.here.push(id);
    await act(async () => {
      p.view = create(this.element(p));
    });
    await this.draw();
    await this.wait(300);
    return p;
  }

  // Closed, refreshed or crashed: no goodbye.
  async drop(id: string) {
    const p = this.phones.get(id)!;
    this.phones.delete(id);
    this.here = this.here.filter((x) => x !== id);
    await act(async () => p.view.unmount());
    await this.draw();
    await this.wait(300);
  }

  send(from: string, topic: string, payload: Uint8Array, to?: string[]) {
    if (!this.here.includes(from)) return;
    for (const p of this.phones.values()) {
      if (p.id === from || !this.here.includes(p.id) || (to && !to.includes(p.id))) continue;
      setTimeout(() => p.hears.get(topic)?.forEach((f) => f(payload, { id: from, nickname: from.toUpperCase() })), 20);
    }
  }

  async wait(ms: number) {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });
  }

  t(id: string) {
    return this.phones.get(id)!.table();
  }

  async do(id: string, f: (t: Table) => unknown) {
    await act(async () => {
      await f(this.t(id));
    });
    await this.wait(100);
  }
}

function Seat({ phone, people, room, live }: { phone: Phone; people: { id: string; isHost: boolean; nickname: string }[]; room: Room; live: boolean }) {
  phone.publish ??= async (topic, payload, to) => {
    room.send(phone.id, topic, payload, to);
    return true;
  };
  phone.listen ??= (topic, f) => {
    const set = phone.hears.get(topic) ?? new Set();
    phone.hears.set(topic, set.add(f));
    return () => void set.delete(f);
  };
  phone.me ??= { id: phone.id, nickname: phone.id.toUpperCase() };
  const table = useTable(phone.publish, phone.listen, phone.me, 'play', true, people, 'https://x/', phone.reconnects, phone.steady, live);
  phone.table = () => table;
  return null;
}
const draughtsOf = (r: Room, id: string) => r.t(id).state.g as DraughtsGame;
async function roomOf(...ids: string[]) {
  const r = new Room();
  for (const id of ids) await r.enter(id);
  return r;
}
// Someone on the team whose turn it is, in the room, plays.
async function playOne(r: Room) {
  const anyone = r.here[0];
  const g = draughtsOf(r, anyone);
  const by = g.teams[g.turn].find((id) => r.here.includes(id));
  const before = g.board;
  if (by) await r.do(by, (t) => t.sendMove(legalMoves(g)[0]));
  // The whole team is away (their seats are kept): the turn limit plays for them.
  else await r.wait(92_000);
  for (const id of r.here) expect(draughtsOf(r, id).board).not.toBe(before);
}
const same = (r: Room) => {
  const boards = r.here.map((id) => JSON.stringify([draughtsOf(r, id).board, draughtsOf(r, id).turn, draughtsOf(r, id).teams, r.t(id).item?.by]));
  expect(new Set(boards).size).toBe(1);
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('when the person running a game goes', () => {
  it('the board stays for everyone, and the game can still be played', async () => {
    const r = await roomOf('a', 'b', 'c', 'd', 'e');
    await r.do('a', (t) => t.startGame('draughts'));
    await playOne(r);
    const board = draughtsOf(r, 'b').board;
    await r.drop('a');
    for (const id of r.here) {
      expect(r.t(id).item?.kind).toBe('game');
      expect(draughtsOf(r, id).board).toBe(board);
    }
    expect(r.here.filter((id) => r.t(id).mine)).toHaveLength(1);
    for (let i = 0; i < 4; i++) await playOne(r);
    same(r);
    // And again, until two are left.
    await r.drop(r.t('b').item!.by);
    await playOne(r);
    await r.drop(r.t(r.here[0]).item!.by);
    same(r);
  });

  it('keeps their seat for two minutes, and gives it back when they return', async () => {
    const r = await roomOf('a', 'b', 'c');
    await r.do('a', (t) => t.startGame('draughts'));
    await playOne(r);
    await r.drop('a');
    await r.wait(20_000);
    await r.enter('a');
    await r.wait(4000);
    const g = draughtsOf(r, 'a');
    expect([...g.teams.sun, ...g.teams.sky].sort()).toEqual(['a', 'b', 'c']);
    // The game stays with the phone that took it over.
    expect(r.t('a').item!.by).not.toBe('a');
    for (let i = 0; i < 3; i++) await playOne(r);
    same(r);
    // Gone for good: the seat goes after two minutes.
    await r.drop('a');
    await r.wait(SEAT_KEPT_MS + 2000);
    const after = draughtsOf(r, 'b');
    expect([...after.teams.sun, ...after.teams.sky].sort()).toEqual(['b', 'c']);
  });

  it('someone who comes late can take a seat', async () => {
    const r = await roomOf('a', 'b');
    await r.do('a', (t) => t.startGame('draughts'));
    await r.enter('c');
    await r.wait(1000);
    await r.do('c', (t) => t.sendMove({ type: 'join' }));
    const teams = draughtsOf(r, 'a').teams;
    expect([...teams.sun, ...teams.sky]).toContain('c');
    same(r);
  });

  it('leaving on purpose hands the game on and gives up the seat at once', async () => {
    const r = await roomOf('a', 'b', 'c', 'd');
    await r.do('a', (t) => t.startGame('draughts'));
    await r.do('a', (t) => void t.sayGoodbye());
    await r.wait(300);
    expect(r.t('b').item!.by).not.toBe('a');
    await r.drop('a');
    const teams = draughtsOf(r, 'b').teams;
    expect([...teams.sun, ...teams.sky].sort()).toEqual(['b', 'c', 'd']);
    await playOne(r);
    same(r);
  });

  it("a phone that was cut off learns that its game moved on, and doesn't take it back", async () => {
    const r = await roomOf('a', 'b', 'c');
    await r.do('a', (t) => t.startGame('draughts'));
    // The voice service drops a, but a only knows it's reconnecting.
    r.phones.get('a')!.steady = false;
    r.here = ['b', 'c'];
    await r.draw();
    await r.wait(500);
    const holder = r.t('b').item!.by;
    expect(['b', 'c']).toContain(holder);
    for (let i = 0; i < 2; i++) {
      const g = draughtsOf(r, 'b');
      const by = g.teams[g.turn].find((id) => r.here.includes(id));
      if (!by) break;
      await r.do(by, (t) => t.sendMove(legalMoves(g)[0]));
    }
    r.here = ['b', 'c', 'a'];
    r.phones.get('a')!.steady = true;
    r.phones.get('a')!.reconnects = 1;
    await r.draw();
    await r.wait(5000);
    expect(r.t('a').item!.by).toBe(holder);
    expect(r.t('b').item!.by).toBe(holder);
    same(r);
  });

  it('Whot: everyone keeps their own cards, and nobody is sent anyone else\'s', async () => {
    const r = await roomOf('a', 'b', 'c', 'd');
    await r.do('a', (t) => t.startGame('whot'));
    const hands = Object.fromEntries(['b', 'c', 'd'].map((id) => [id, r.t(id).mySecret]));
    const market = (r.t('b').state.g as WhotPublic).market;
    await r.drop('a');
    for (const id of ['b', 'c', 'd']) {
      expect(r.t(id).mySecret).toEqual(hands[id]);
      expect(JSON.stringify(r.t(id).state)).not.toContain('"hands"');
      expect((r.t(id).state.g as WhotPublic).market).toBe(market);
    }
    // a's turn comes and goes, and a comes back to the same hand.
    await r.enter('a');
    await r.wait(1000);
    expect((r.t('a').mySecret as string[]).length).toBe(5);
    await r.wait(61_000);
    expect((r.t('b').state.g as WhotPublic).last).toContain('went to market');
  });

  it('Whot: goes on when the second person to run it goes too', async () => {
    const r = await roomOf('a', 'b', 'c', 'd');
    await r.do('a', (t) => t.startGame('whot'));
    await r.do('a', (t) => void t.sayGoodbye());
    await r.wait(300);
    await r.drop('a');
    const second = r.t('d').item!.by;
    const hands = Object.fromEntries(r.here.map((id) => [id, r.t(id).mySecret]));
    await r.drop(second);
    await r.wait(7000);
    for (const id of r.here) {
      expect(r.t(id).item?.kind).toBe('game');
      expect(r.t(id).item?.by).not.toBe(second);
      expect(r.t(id).mySecret).toEqual(hands[id]);
    }
  });

  it('Mafia: goes on without the narrator, with the same roles', async () => {
    const r = await roomOf('n', 'a', 'b', 'c', 'd');
    await r.do('n', (t) => t.startGame('mafia'));
    const role = (id: string) => (r.t(id).mySecret as MafiaSecret).role;
    const before = ['a', 'b', 'c', 'd'].map(role);
    await r.drop('n');
    expect(['a', 'b', 'c', 'd'].map(role)).toEqual(before);
    await r.wait(11_000);
    expect((r.t('a').state.g as MafiaPublic).phase).toBe('night');
    await r.wait(21_000);
    expect((r.t('a').state.g as MafiaPublic).phase).toBe('day');
    // Back within two minutes: the narrator narrates again.
    await r.enter('n');
    await r.wait(4000);
    expect(role('n')).toBe('narrator');
  });

  it('a note stays two minutes for someone who may be back, then goes', async () => {
    const r = await roomOf('a', 'b', 'c');
    await r.do('a', (t) => t.put({ kind: 'note', text: 'hi', link: null }));
    expect(r.t('b').item?.kind).toBe('note');
    await r.drop('a');
    expect(r.t('b').item?.kind).toBe('note');
    await r.wait(125_000);
    expect(r.t('b').item).toBeNull();
    expect(r.t('b').endedBy).toBeNull();
  });
});

describe('the next game', () => {
  it('reaches everyone, however fast the last one was played', async () => {
    const r = await roomOf('a', 'b', 'c');
    await r.do('a', (t) => t.startGame('draughts'));
    for (let i = 0; i < 30; i++) await playOne(r);
    await r.do('a', (t) => t.takeOff());
    await r.do('a', (t) => t.startGame('whot'));
    for (const id of ['b', 'c']) expect(r.t(id).item).toMatchObject({ kind: 'game', game: 'whot' });
  });
});

describe('a turn limit', () => {
  it('stops while the room waits for people', async () => {
    const r = await roomOf('a', 'b');
    await r.do('a', (t) => t.startGame('draughts'));
    const board = draughtsOf(r, 'a').board;
    await r.drop('b');
    await r.wait(100_000);
    expect(draughtsOf(r, 'a').board).toBe(board);
    await r.enter('b');
    await r.wait(80_000);
    expect(draughtsOf(r, 'b').board).toBe(board);
    await r.wait(15_000);
    expect(draughtsOf(r, 'b').board).not.toBe(board);
    same(r);
  });
});

describe('who runs the game', () => {
  const at = { me: 'c', here: ['b', 'c'], named: null, backOnlineAt: 0, now: 1_000_000 };
  it('only changes when the phone that ran it has gone, or named someone', () => {
    expect(takesOver({ by: 'a' }, { by: 'b', term: 1 }, at)).toBe(true);
    expect(takesOver({ by: 'a' }, { by: 'b', term: 1 }, { ...at, here: ['a', 'b', 'c'] })).toBe(false);
    expect(takesOver({ by: 'a' }, { by: 'b', term: 1 }, { ...at, here: ['a', 'b', 'c'], named: 'b' })).toBe(true);
    // An old phone coming back.
    expect(takesOver({ by: 'b', term: 1 }, { by: 'a' }, at)).toBe(false);
    // Nobody can take it from a phone that is fine.
    expect(takesOver({ by: 'c' }, { by: 'b', term: 9 }, at)).toBe(false);
    expect(takesOver({ by: 'c' }, { by: 'b', term: 1 }, { ...at, backOnlineAt: at.now - 5000 })).toBe(true);
    // Two at once: the first by id, on every phone.
    expect(takesOver({ by: 'b', term: 1 }, { by: 'a', term: 1 }, at)).toBe(true);
    expect(takesOver({ by: 'a', term: 1 }, { by: 'b', term: 1 }, at)).toBe(false);
    expect(leadOf(['c', 'b'])).toBe('b');
  });
});
