import { TURN_SECONDS, chessGame, describe as say, promotes, targets, turnOf, type ChessGame } from '../src/games/chess/engine';

const game = (sun: string[], sky: string[]): ChessGame => ({ ...chessGame.setup([...sun, ...sky], sun[0], () => 0.5), teams: { sun, sky } });

describe('chess in teams', () => {
  it('describes moves in words', () => {
    const g = game(['a'], ['b']);
    expect(say(g.fen, 'g1', 'f3', null)).toBe('Knight to f3');
    expect(say(g.fen, 'e2', 'e5', null)).toBeNull();
    expect(targets(g.fen, 'e2').sort()).toEqual(['e3', 'e4']);
  });

  it('plays straight away for a team of one, only on its turn', () => {
    const g = game(['a'], ['b']);
    expect(chessGame.apply(g, { type: 'suggest', from: 'e7', to: 'e5' }, 'b', 0)).toBeNull();
    const next = chessGame.apply(g, { type: 'suggest', from: 'e2', to: 'e4' }, 'a', 0)!;
    expect(turnOf(next.fen)).toBe('sky');
    expect(next.lastMove).toEqual({ from: 'e2', to: 'e4' });
  });

  it('waits for most of the team to agree, or 60 seconds', () => {
    const g = game(['a', 'c', 'd'], ['b']);
    const s = chessGame.apply(g, { type: 'suggest', from: 'e2', to: 'e4' }, 'a', 1000)!;
    expect(s.pending?.san).toBe('Pawn to e4');
    expect(turnOf(s.fen)).toBe('sun');
    expect(chessGame.apply(s, { type: 'agree' }, 'a', 1000)).toBeNull();
    const agreed = chessGame.apply(s, { type: 'agree' }, 'c', 2000)!;
    expect(turnOf(agreed.fen)).toBe('sky');
    expect(chessGame.tick!(s, 30_000, [])).toBeNull();
    expect(turnOf(chessGame.tick!(s, 61_001, [])!.fen)).toBe('sky');
  });

  it('knows checkmate', () => {
    let g = game(['a'], ['b']);
    for (const [by, from, to] of [['a', 'f2', 'f3'], ['b', 'e7', 'e5'], ['a', 'g2', 'g4'], ['b', 'd8', 'h4']]) {
      g = chessGame.apply(g, { type: 'suggest', from, to }, by, 0)!;
    }
    expect(g.winner).toBe('sky');
  });

  it('keeps the first suggestion\'s clock, so suggesting again cannot hold up the game', () => {
    const g = game(['a', 'c'], ['b']);
    const first = chessGame.apply(g, { type: 'suggest', from: 'e2', to: 'e4' }, 'a', 1000)!;
    const second = chessGame.apply(first, { type: 'suggest', from: 'd2', to: 'd4' }, 'c', 50_000)!;
    // It came near the end, so it gets a few seconds to be seen, and no more than that however often it changes.
    expect(second.pending?.at).toBe(5000);
    expect(chessGame.tick!(second, 61_000, [])).toBeNull();
    const third = chessGame.apply(second, { type: 'suggest', from: 'g1', to: 'f3' }, 'a', 64_000)!;
    const fourth = chessGame.apply(third, { type: 'suggest', from: 'd2', to: 'd4' }, 'c', 78_000)!;
    expect(chessGame.tick!(fourth, 90_999, [])).toBeNull();
    const played = chessGame.tick!(fourth, 91_000, [])!;
    expect(played.lastMove).toEqual({ from: 'd2', to: 'd4' });
  });
});

describe('swapping places through a set', () => {
  it('lets Team Sky go first while each team keeps its colour', () => {
    const g = chessGame.firstMover!(chessGame.setup(['a', 'b'], 'a', () => 0.5), 'sky');
    const skyPlayer = g.teams.sky[0];
    const sunPlayer = g.teams.sun[0];
    expect(chessGame.apply(g, { type: 'suggest', from: 'e2', to: 'e4' }, sunPlayer, 0)).toBeNull();
    const next = chessGame.apply(g, { type: 'suggest', from: 'e2', to: 'e4' }, skyPlayer, 0)!;
    expect(next.last).toBe('Team Sky played Pawn to e4');
    expect(turnOf(next.fen, next.white)).toBe('sun');
  });

  it('plays a move when a team suggests nothing for two minutes, and never while a suggestion is up', () => {
    const g = { ...game(['a', 'b'], ['c']), turnAt: 1000 };
    expect(chessGame.tick!(g, 1000 + TURN_SECONDS * 1000 - 1, [])).toBeNull();
    const next = chessGame.tick!(g, 1000 + TURN_SECONDS * 1000, [])!;
    expect(turnOf(next.fen)).toBe('sky');
    expect(next.last).toContain("Time's up");
    expect(next.turnAt).toBe(1000 + TURN_SECONDS * 1000);
    const talking = chessGame.apply(g, { type: 'suggest', from: 'e2', to: 'e4' }, 'a', 119_000)!;
    expect(chessGame.tick!(talking, 1000 + TURN_SECONDS * 1000, [])).toBeNull();
  });

  it('gives latecomers a seat, and moves its clocks to another phone', () => {
    const g = game(['a', 'b'], ['c']);
    expect(chessGame.join!(g, 'd')!.teams.sky).toEqual(['c', 'd']);
    const s = chessGame.apply({ ...g, turnAt: 500 }, { type: 'suggest', from: 'e2', to: 'e4' }, 'a', 1000)!;
    const moved = chessGame.shift!(s, 200);
    expect([moved.turnAt, moved.pending!.at]).toEqual([700, 1200]);
  });

  it('someone leaving takes their agreement with them, and an empty team gets someone from the other', () => {
    const start = { ...chessGame.setup(['a', 'b', 'c'], 'a', () => 0.5), teams: { sun: ['a', 'b'], sky: ['c'] } };
    const asked = chessGame.apply(start, { type: 'suggest', from: 'e2', to: 'e4' }, 'a', 0)!;
    const after = chessGame.leave!(asked, 'c');
    expect(after.winner).toBeNull();
    expect(after.teams).toEqual({ sun: ['a'], sky: ['b'] });
    expect(after.pending!.agrees).toEqual(['a']);
  });
});

describe('agreeing, draws and pawns', () => {
  const alone = () => ({ ...chessGame.setup(['a', 'b'], 'a', () => 0.5), teams: { sun: ['a'], sky: ['b'] } });

  it('only counts an Agree for the move that was on screen', () => {
    const g = { ...chessGame.setup(['a', 'b', 'c', 'd'], 'a', () => 0.5), teams: { sun: ['a', 'c'], sky: ['b', 'd'] } };
    const s = chessGame.apply(g, { type: 'suggest', from: 'd2', to: 'd4' }, 'a', 0)!;
    expect(chessGame.apply(s, { type: 'agree', from: 'e2', to: 'e4', promotion: 'q' }, 'c', 1)).toBeNull();
    expect(chessGame.apply(s, { type: 'agree', from: 'd2', to: 'd4', promotion: 'q' }, 'c', 1)!.lastMove).toEqual({ from: 'd2', to: 'd4' });
    // An older app doesn't say which move it means.
    expect(chessGame.apply(s, { type: 'agree' }, 'c', 1)!.lastMove).toEqual({ from: 'd2', to: 'd4' });
  });

  it('is a draw when the same position comes up three times', () => {
    let g: ReturnType<typeof alone> = alone();
    const dance = [['g1', 'f3', 'a'], ['g8', 'f6', 'b'], ['f3', 'g1', 'a'], ['f6', 'g8', 'b']];
    for (let i = 0; i < 8; i++) {
      expect(g.winner).toBeNull();
      const [from, to, by] = dance[i % 4];
      g = chessGame.apply(g, { type: 'suggest', from, to }, by, i)! as typeof g;
    }
    expect(g.winner).toBe('draw');
    expect(g.last).toContain('three times');
  });

  it('lets the team choose what a pawn becomes', () => {
    const g = { ...alone(), fen: '8/P6k/8/8/8/8/8/K7 w - - 0 1' };
    expect(promotes(g.fen, 'a7', 'a8')).toBe(true);
    expect(promotes(g.fen, 'a1', 'b1')).toBe(false);
    const next = chessGame.apply(g, { type: 'suggest', from: 'a7', to: 'a8', promotion: 'n' }, 'a', 0)!;
    expect(next.fen.startsWith('N7')).toBe(true);
  });
});
