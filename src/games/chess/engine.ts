// Chess in teams (play.md › Chess in teams). The rules come from chess.js (BSD-2-Clause licence,
// proven and widely used). Each team keeps its colour and name; which one has the first move (chess's
// "white") takes turns through a set (Sammy, 2026-10-08: swap places, not colours). On your team's turn, anyone suggests a
// move; it's played when most of the team agrees, or after 60 seconds with the latest suggestion.

import { Chess } from 'chess.js';
import { SIDE_NAME, leaveTeams, movedOver, otherSide, seatOnSmaller, sideOf, splitTeams, type Side, type TableGame } from '../tableGame';

export const AGREE_SECONDS = 60;
// A team that suggests nothing for this long has a move played for it, so the game never stalls.
export const TURN_SECONDS = 120;
// Whatever is suggested last gets at least this long to be seen before it's played.
export const SEEN_SECONDS = 15;
const MAX_PLAYERS = 6;

export type Suggestion = { by: string; from: string; to: string; promotion: string | null; san: string; agrees: string[]; at: number; first?: number };

export type ChessGame = {
  teams: Record<Side, string[]>;
  fen: string;
  pending: Suggestion | null;
  winner: Side | 'draw' | null;
  last: string;
  // The last move played, to show on the board.
  lastMove: { from: string; to: string } | null;
  startedBy: string;
  // The starter's clock when this was sent, so each phone can count down on its own clock.
  sentAt: number;
  // The team with the first move (chess's white pieces). Team Sun when not set.
  white?: Side;
  // When this turn began, on the same clock as sentAt.
  turnAt?: number;
  // The positions so far that could still come back, in short form: three times the same is a draw.
  seen?: string[];
};

export type ChessMove = { type: 'suggest'; from: string; to: string; promotion?: string } | { type: 'agree'; from?: string; to?: string; promotion?: string | null };

const SQUARE = /^[a-h][1-8]$/;

// Whose turn it is: the team with white when it's white to move.
export const turnOf = (fen: string, white: Side = 'sun'): Side => (fen.split(' ')[1] === 'b' ? otherSide(white) : white);
// Which pieces a team moves ('w' or 'b'), and whose a piece is ('wq' → the team with white).
export const colourOf = (g: Pick<ChessGame, 'white'>, side: Side): 'w' | 'b' => (side === (g.white ?? 'sun') ? 'w' : 'b');
export const teamOfPiece = (g: Pick<ChessGame, 'white'>, code: string): Side => (code[0] === 'w' ? (g.white ?? 'sun') : otherSide(g.white ?? 'sun'));

const PIECE_NAME: Record<string, string> = { p: 'Pawn', n: 'Knight', b: 'Bishop', r: 'Rook', q: 'Queen', k: 'King' };

// "Knight to f3", "Pawn takes e5", "Castle".
export function describe(fen: string, from: string, to: string, promotion: string | null): string | null {
  const chess = new Chess(fen);
  try {
    const m = chess.move({ from, to, promotion: promotion ?? undefined });
    if (m.san.startsWith('O-O')) return 'Castle';
    return `${PIECE_NAME[m.piece]} ${m.captured ? 'takes' : 'to'} ${m.to}${m.promotion ? `, becomes a ${PIECE_NAME[m.promotion].toLowerCase()}` : ''}`;
  } catch {
    return null;
  }
}

// Does this move take a pawn to the far side, so the team chooses what it becomes?
export function promotes(fen: string, from: string, to: string): boolean {
  const chess = new Chess(fen);
  try {
    return chess.moves({ square: from as never, verbose: true }).some((m) => m.to === to && !!m.promotion);
  } catch {
    return false;
  }
}

// A position in a few letters: the pieces, whose turn it is, castling and en passant (what the repeat
// rule compares), folded into a short number.
function shortPosition(fen: string): string {
  const s = fen.split(' ').slice(0, 4).join(' ');
  let a = 5381;
  let b = 52711;
  for (let i = 0; i < s.length; i++) {
    a = (a * 33) ^ s.charCodeAt(i);
    b = (b * 31) ^ s.charCodeAt(i);
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

// Squares the piece on `from` can go to, for the team whose turn it is.
export function targets(fen: string, from: string): string[] {
  const chess = new Chess(fen);
  try {
    return chess.moves({ square: from as never, verbose: true }).map((m) => m.to);
  } catch {
    return [];
  }
}

function play(g: ChessGame, s: Suggestion, now: number): ChessGame {
  const chess = new Chess(g.fen);
  const side = turnOf(g.fen, g.white);
  try {
    chess.move({ from: s.from, to: s.to, promotion: s.promotion ?? undefined });
  } catch {
    return { ...g, pending: null };
  }
  const fen = chess.fen();
  // After a capture or a pawn move, nothing from before can come back.
  const key = shortPosition(fen);
  const seen = fen.split(' ')[4] === '0' ? [key] : [...(g.seen ?? [shortPosition(g.fen)]), key];
  const base = { ...g, fen, seen, pending: null, lastMove: { from: s.from, to: s.to }, last: `${SIDE_NAME[side]} played ${s.san}`, turnAt: now };
  if (chess.isCheckmate()) return { ...base, winner: side, last: `Checkmate. ${SIDE_NAME[side]} won this game` };
  if (chess.isStalemate()) return { ...base, winner: 'draw', last: `${SIDE_NAME[otherSide(side)]} has no move left and isn't in check, so it's a draw` };
  if (chess.isInsufficientMaterial()) return { ...base, winner: 'draw', last: "There aren't enough pieces left to win, so it's a draw" };
  if (seen.filter((k) => k === key).length >= 3) return { ...base, winner: 'draw', last: "The same position came up three times, so it's a draw" };
  if (chess.isDraw()) return { ...base, winner: 'draw', last: "50 moves each with nothing taken and no pawn moved, so it's a draw" };
  return chess.inCheck() ? { ...base, last: `${base.last}. Check` } : base;
}

const needed = (team: string[]) => Math.floor(team.length / 2) + 1;

export const chessGame: TableGame<ChessGame> = {
  id: 'chess',
  name: 'Chess in teams',
  line: 'Suggest a move, agree it together',
  min: 2,
  max: MAX_PLAYERS,
  open: true,
  setup(players, startedBy, random) {
    return { teams: splitTeams(players, random), fen: new Chess().fen(), pending: null, winner: null, last: 'Team Sun goes first', lastMove: null, startedBy, sentAt: 0, turnAt: Date.now() };
  },
  apply(g, raw, by, now) {
    if (g.winner) return null;
    const side = turnOf(g.fen, g.white);
    if (sideOf(g.teams, by) !== side) return null;
    const m = raw as Partial<ChessMove> & Record<string, unknown>;
    if (m?.type === 'suggest') {
      if (typeof m.from !== 'string' || typeof m.to !== 'string' || !SQUARE.test(m.from) || !SQUARE.test(m.to)) return null;
      const promotion = typeof m.promotion === 'string' && ['q', 'r', 'b', 'n'].includes(m.promotion) ? m.promotion : null;
      const san = describe(g.fen, m.from, m.to, promotion ?? 'q');
      if (!san) return null;
      // A new suggestion replaces the last one but keeps its clock, so nobody can hold up the game by
      // suggesting again and again: a minute after the first suggestion, the latest one is played. One
      // that comes at the last second still gets time to be seen, up to that much extra in all.
      const first = g.pending?.first ?? g.pending?.at ?? now;
      const at = Math.min(Math.max(g.pending?.at ?? now, now - (AGREE_SECONDS - SEEN_SECONDS) * 1000), first + SEEN_SECONDS * 2000);
      const s: Suggestion = { by, from: m.from, to: m.to, promotion: promotion ?? 'q', san, agrees: [by], at: g.pending ? at : now, first };
      // A team of one, or enough agreement already: played straight away.
      return s.agrees.length >= needed(g.teams[side]) ? play(g, s, now) : { ...g, pending: s, last: `${SIDE_NAME[side]} is talking it over` };
    }
    if (m?.type === 'agree') {
      if (!g.pending || g.pending.agrees.includes(by)) return null;
      // The suggestion changed while they were tapping: they agreed to the one they saw, not this one.
      if (m.from !== undefined && (m.from !== g.pending.from || m.to !== g.pending.to || (m.promotion ?? g.pending.promotion) !== g.pending.promotion)) return null;
      const s = { ...g.pending, agrees: [...g.pending.agrees, by] };
      return s.agrees.length >= needed(g.teams[side]) ? play(g, s, now) : { ...g, pending: s };
    }
    return null;
  },
  publicView: (g) => ({ ...g, sentAt: Date.now() }),
  winnerKey: (g) => g.winner,
  firstMover: (g, side) => ({ ...g, white: side, last: `${SIDE_NAME[side]} goes first` }),
  tick(g, now) {
    if (g.winner) return null;
    if (g.pending) return now - g.pending.at >= AGREE_SECONDS * 1000 ? play(g, g.pending, now) : null;
    if (now - (g.turnAt ?? now) < TURN_SECONDS * 1000) return null;
    const side = turnOf(g.fen, g.white);
    const moves = new Chess(g.fen).moves({ verbose: true });
    const m = moves[Math.floor(Math.random() * moves.length)];
    const san = m ? describe(g.fen, m.from, m.to, 'q') : null;
    if (!m || !san) return null;
    const next = play(g, { by: '', from: m.from, to: m.to, promotion: 'q', san, agrees: [], at: now }, now);
    return next.winner ? next : { ...next, last: `Time's up. ${SIDE_NAME[side]} played ${san}${next.last.endsWith('. Check') ? '. Check' : ''}` };
  },
  shift: (g, ms) => ({ ...g, turnAt: (g.turnAt ?? 0) + ms, pending: g.pending ? { ...g.pending, at: g.pending.at + ms, first: (g.pending.first ?? g.pending.at) + ms } : null }),
  join(g, person) {
    const teams = g.winner ? null : seatOnSmaller(g.teams, person, MAX_PLAYERS);
    return teams ? { ...g, teams } : null;
  },
  leave(g, person) {
    if (!sideOf(g.teams, person)) return g;
    const { teams, moved, short } = leaveTeams(g.teams, person, !!g.winner);
    if (short) {
      const winner = otherSide(short);
      return { ...g, teams, winner, pending: null, last: `${SIDE_NAME[winner]} won: the other team left` };
    }
    // Only people still on the team that suggested it count.
    const pending = g.pending ? { ...g.pending, agrees: g.pending.agrees.filter((p) => teams[turnOf(g.fen, g.white)].includes(p)) } : null;
    return { ...g, teams, pending, ...(moved ? { last: movedOver(SIDE_NAME[moved]) } : {}) };
  },
};

export { otherSide };
