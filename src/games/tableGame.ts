// Games on the Table (play.md, activities.md). The person who starts a game holds it on their phone:
// players send their moves there, it checks them with the game's own rules, and tells everyone the
// result. Hidden things (Whot hands, Mafia roles) are sent only to the person they belong to.
// Nothing about a game is saved: no points, streaks or rankings (CLAUDE.md, Never list).

export type GameId = 'draughts' | 'chess' | 'whot' | 'mafia';
export const GAME_IDS: GameId[] = ['draughts', 'chess', 'whot', 'mafia'];
export const GAME_NAMES: Record<GameId, string> = { draughts: 'Draughts', chess: 'Chess in teams', whot: 'Whot', mafia: 'Mafia' };

export interface TableGame<G> {
  id: GameId;
  name: string;
  line: string;
  min: number;
  max: number;
  // A fresh game for the people in the room.
  setup(players: string[], startedBy: string, random: () => number, names?: Record<string, string>): G;
  // A move from one person, checked by the rules. The new game, or null when it isn't allowed.
  apply(g: G, move: unknown, by: string, now: number): G | null;
  // What everyone may see.
  publicView(g: G): unknown;
  // What one person may see privately (their hand, their role), or null.
  secretFor?(g: G, person: string): unknown;
  // Changes that come with time (a timer running out), checked every second on the starter's phone.
  tick?(g: G, now: number, here: string[]): G | null;
  // Someone left the game, or left the room and their seat's time ran out (src/table/handover.ts).
  leave?(g: G, person: string): G;
  // Someone in the room who isn't playing takes a seat, on the smaller team. Null when there's no seat.
  // Only for team games; in the others, people who come late are in the next game.
  join?(g: G, person: string): G | null;
  // What everyone sees is the whole game (nothing private), so any phone can carry it on.
  open?: boolean;
  // The people who should carry the game on if the starter goes, best first. Anyone here when missing.
  heirs?(g: G, here: string[]): string[];
  // Moves the game's times by this much, for when another phone's clock takes over.
  shift?(g: G, ms: number): G;
  // Who won, once the game is over: a team, a person, or 'draw'. Null while it's going. Only for games
  // with a score for the sitting (src/games/score.ts).
  winnerKey?(g: G): string | null;
  // Play again in a set: the team that goes first takes turns (src/games/score.ts › firstSide).
  firstMover?(g: G, side: Side): G;
}

export function shuffle<T>(list: T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Asked by someone watching: a seat in the running game (useTable.ts › playMove).
export type JoinMove = { type: 'join' };

export type Side = 'sun' | 'sky';
export const SIDE_NAME: Record<Side, string> = { sun: 'Team Sun', sky: 'Team Sky' };
export const otherSide = (s: Side): Side => (s === 'sun' ? 'sky' : 'sun');

// Two teams at random, as for Ludo (play.md › Pick teams).
export function splitTeams(players: string[], random: () => number): Record<Side, string[]> {
  const mixed = shuffle(players, random);
  const half = Math.ceil(mixed.length / 2);
  return { sun: mixed.slice(0, half), sky: mixed.slice(half) };
}

// Someone joins a running team game: a seat on the smaller team. Null when they're playing already or
// the game is full.
export function seatOnSmaller(teams: Record<Side, string[]>, person: string, max: number): Record<Side, string[]> | null {
  if (sideOf(teams, person) || teams.sun.length + teams.sky.length >= max) return null;
  const side: Side = teams.sky.length < teams.sun.length ? 'sky' : 'sun';
  return { ...teams, [side]: [...teams[side], person] };
}

const withoutPerson = (teams: Record<Side, string[]>, person: string): Record<Side, string[]> => ({
  sun: teams.sun.filter((p) => p !== person),
  sky: teams.sky.filter((p) => p !== person),
});

// Someone leaves. If their team is empty then, one person from the other team moves over, so a game two
// or more people are still in goes on. `short` is the team that is still empty: only one person is left.
export function leaveTeams(teams: Record<Side, string[]>, person: string, over: boolean): { teams: Record<Side, string[]>; moved: Side | null; short: Side | null } {
  const left = withoutPerson(teams, person);
  if (over) return { teams: left, moved: null, short: null };
  const empty: Side | null = left.sun.length === 0 ? 'sun' : left.sky.length === 0 ? 'sky' : null;
  if (!empty) return { teams: left, moved: null, short: null };
  const full: Side = empty === 'sun' ? 'sky' : 'sun';
  if (left[full].length < 2) return { teams: left, moved: null, short: empty };
  return { teams: { ...left, [full]: left[full].slice(0, -1), [empty]: left[full].slice(-1) } as Record<Side, string[]>, moved: empty, short: null };
}

// What the board says when someone moved over.
export const movedOver = (side: string) => `${side} had nobody left, so one person moved over to it`;

export function sideOf(teams: Record<Side, string[]>, person: string): Side | null {
  if (teams.sun.includes(person)) return 'sun';
  if (teams.sky.includes(person)) return 'sky';
  return null;
}
