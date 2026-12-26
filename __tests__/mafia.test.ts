import { CARD_SECONDS, DAY_SECONDS, NIGHT_SECONDS, mafia, type MafiaGame } from '../src/games/mafia/engine';

const game = (): MafiaGame => {
  const g = mafia.setup(['n', 'a', 'b', 'c', 'd'], 'n', () => 0.3, { n: 'Narrator', a: 'Ada', b: 'Bayo', c: 'Chi', d: 'Dami' });
  // Fixed roles for the tests.
  return { ...g, phase: 'night', round: 1, roles: { a: 'mafia', b: 'doctor', c: 'detective', d: 'town' }, players: ['a', 'b', 'c', 'd'], endsAt: 1000 + NIGHT_SECONDS * 1000 };
};

describe('mafia', () => {
  it('deals roles to everyone but the narrator, and never shows them until the end', () => {
    const g = mafia.setup(['n', 'a', 'b', 'c', 'd'], 'n', () => 0.3, {});
    expect(g.players).not.toContain('n');
    expect(Object.values(g.roles).sort()).toEqual(['detective', 'doctor', 'mafia', 'town']);
    expect((mafia.publicView(g) as { roles: unknown }).roles).toBeNull();
    expect((mafia.secretFor!(g, 'n') as { role: string }).role).toBe('narrator');
  });

  it('night: the Doctor can save the Mafia target, and morning comes when all have chosen', () => {
    let g = game();
    expect(mafia.apply(g, { type: 'night', target: 'b' }, 'd', 1000)).toBeNull();
    g = mafia.apply(g, { type: 'night', target: 'd' }, 'a', 1000)!;
    g = mafia.apply(g, { type: 'night', target: 'd' }, 'b', 1000)!;
    g = mafia.apply(g, { type: 'night', target: 'a' }, 'c', 1000)!;
    expect(g.phase).toBe('day');
    expect(g.out).toEqual([]);
    expect(g.checks).toEqual([{ target: 'a', mafia: true }]);
    expect((mafia.secretFor!(g, 'c') as { checks: unknown[] }).checks).toHaveLength(1);
    expect((mafia.secretFor!(g, 'b') as { checks: unknown[] }).checks).toHaveLength(0);
  });

  it('day: votes are counted, never shown by name, and voting the Mafia out wins for the town', () => {
    let g: MafiaGame = { ...game(), phase: 'day', endsAt: 1000 + DAY_SECONDS * 1000 };
    g = mafia.apply(g, { type: 'vote', target: 'a' }, 'b', 1000)!;
    const pub = mafia.publicView(g) as { voted: number };
    // Only how many have voted, never the running counts or who.
    expect(pub.voted).toBe(1);
    expect(pub).not.toHaveProperty('tally');
    expect(JSON.stringify(pub)).not.toContain('"b":"a"');
    g = mafia.apply(g, { type: 'vote', target: 'a' }, 'c', 1000)!;
    g = mafia.apply(g, { type: 'vote', target: 'skip' }, 'd', 1000)!;
    g = mafia.apply(g, { type: 'vote', target: 'b' }, 'a', 1000)!;
    expect(g.out).toEqual(['a']);
    expect(g.winner).toBe('town');
    expect((mafia.publicView(g) as { roles: unknown }).roles).not.toBeNull();
  });

  it('out players can no longer vote, and the night ends by itself after 20 seconds', () => {
    let g: MafiaGame = { ...game(), out: ['d'] };
    expect(mafia.apply(g, { type: 'night', target: 'b' }, 'd', 1000)).toBeNull();
    expect(mafia.tick!(g, 2000, [])).toBeNull();
    g = mafia.tick!(g, 1000 + NIGHT_SECONDS * 1000, [])!;
    expect(g.phase).toBe('day');
  });

  it('the Mafia wins when it matches the town', () => {
    let g: MafiaGame = { ...game(), out: ['b', 'c'] };
    g = mafia.apply(g, { type: 'night', target: 'd' }, 'a', 1000)!;
    expect(g.winner).toBe('mafia');
  });

  it('everyone reads their role before the first night', () => {
    const g = mafia.setup(['n', 'a', 'b', 'c', 'd'], 'n', () => 0.3, {});
    expect(g.phase).toBe('cards');
    expect((mafia.secretFor!(g, 'a') as { role: string }).role).toBe(g.roles.a);
    expect(mafia.apply(g, { type: 'night', target: 'b' }, 'a', g.endsAt - 1)).toBeNull();
    expect(mafia.tick!(g, g.endsAt - 1, [])).toBeNull();
    const night = mafia.tick!(g, g.endsAt, [])!;
    expect([night.phase, night.round, night.endsAt]).toEqual(['night', 1, g.endsAt + NIGHT_SECONDS * 1000]);
    expect(g.endsAt - Date.now()).toBeLessThanOrEqual(CARD_SECONDS * 1000);
  });

  it('"Nobody today" counts like any other choice', () => {
    const day: MafiaGame = { ...game(), phase: 'day', endsAt: 1000 + DAY_SECONDS * 1000 };
    const end = (votes: Record<string, string>) => mafia.tick!({ ...day, votes }, day.endsAt, [])!;
    expect(end({ a: 'd', b: 'skip', c: 'skip', d: 'skip' }).out).toEqual([]);
    expect(end({ a: 'd', b: 'skip', c: 'skip', d: 'skip' }).last).toContain('chose nobody');
    // A tie with "Nobody today" sends nobody out either.
    expect(end({ a: 'd', b: 'd', c: 'skip', d: 'skip' }).out).toEqual([]);
    expect(end({ a: 'd', b: 'd', c: 'd', d: 'skip' }).out).toEqual(['d']);
  });

  it('someone who leaves takes their votes and night choices with them, and is only out once', () => {
    const base = { ...game(), players: ['a', 'b', 'c', 'd', 'e'], roles: { a: 'mafia', b: 'doctor', c: 'detective', d: 'town', e: 'town' } } as MafiaGame;
    const day: MafiaGame = { ...base, phase: 'day', votes: { d: 'b', a: 'd', b: 'skip', c: 'skip' } };
    const after = mafia.leave!(day, 'd');
    // The other three who had voted, and e hasn't yet: the day goes on.
    expect(after.phase).toBe('day');
    expect(after.votes).toEqual({ b: 'skip', c: 'skip' });
    expect(after.out).toEqual(['d']);
    expect(mafia.leave!(after, 'd')).toBe(after);
    // The last person everyone was waiting for leaves: the vote is counted.
    const waiting: MafiaGame = { ...base, phase: 'day', votes: { a: 'b', b: 'a', c: 'a', d: 'a' } };
    expect(mafia.leave!(waiting, 'e').winner).toBe('town');
    // The Mafia had chosen someone, then that person left: they choose again.
    const night = mafia.apply(base, { type: 'night', target: 'e' }, 'a', 1000)!;
    expect(mafia.leave!(night, 'e').night.mafia).toBeNull();
  });

  it('carries on without a narrator, and says so when the Mafia leaves', () => {
    const g = mafia.leave!(game(), 'n');
    expect(g.phase).toBe('night');
    expect(g.last).toContain('carries on');
    const gone = mafia.leave!(g, 'a');
    expect(gone.winner).toBe('town');
    expect(gone.last).toContain('left the game');
  });

  it('is best carried on by someone who is no longer playing', () => {
    const g: MafiaGame = { ...game(), out: ['c'] };
    expect(mafia.heirs!(g, ['a', 'b', 'c', 'd'])[0]).toBe('c');
    expect(mafia.heirs!(g, ['a', 'c', 'n'])[0]).toBe('n');
    expect(mafia.heirs!(game(), ['b', 'd'])[0]).toBe('b');
  });

  it('tells each Mafia who their partner is, and nobody else', () => {
    const g: MafiaGame = { ...game(), roles: { a: 'mafia', b: 'mafia', c: 'detective', d: 'town' } };
    expect((mafia.secretFor!(g, 'a') as { partners: string[] }).partners).toEqual(['b']);
    expect((mafia.secretFor!(g, 'd') as { partners: string[] }).partners).toEqual([]);
  });
});
