// Games on the table outlive the phone that started them. One phone runs the game (the item's `by`); if
// that person goes, the next one takes over, so nobody else loses their game. These rules are the same
// on every phone.

import type { TableGame } from '../games/tableGame';

// Someone who drops out, refreshes or closes the app keeps their seat in a game this long.
export const SEAT_KEPT_MS = 120_000;
// How long phones wait for the next one to take a game over before saying it has ended.
export const HEIR_WAIT_MS = 6000;
// A phone that was cut off learns from the others, for this long after coming back, that its game moved on.
const BACK_ONLINE_MS = 60_000;

// The first by id of the people here: the same answer on every phone, for jobs only one of them does.
export function leadOf(here: string[]): string | null {
  return here.length === 0 ? null : here.reduce((a, b) => (b < a ? b : a));
}

// Who carries the game on if the phone running it goes. `others` is everyone else here, longest first.
export function pickHeir(engine: TableGame<unknown>, full: unknown, others: string[], now?: string): string | undefined {
  if (engine.heirs) return engine.heirs(full, others)[0];
  return now && others.includes(now) ? now : others[0];
}

type Holder = { by: string; term?: number };

// Another phone says it now runs the game on the table. Believed only when the phone that ran it has
// gone, named this one, or (for that phone itself) has just been cut off. Each hand-over raises `term`,
// so an old phone coming back never takes the game from the new one.
export function takesOver(
  current: Holder,
  incoming: Holder,
  at: { me: string; here: string[]; named: string | null; backOnlineAt: number; now: number },
): boolean {
  const a = current.term ?? 0;
  const b = incoming.term ?? 0;
  // Two phones took over at the same moment: the first by id keeps it.
  if (b === a && a > 0) return incoming.by < current.by;
  if (b <= a) return false;
  if (at.named === incoming.by) return true;
  if (current.by === at.me) return at.now - at.backOnlineAt < BACK_ONLINE_MS;
  return !at.here.includes(current.by);
}

// Everyone with a part in a game, whichever game it is.
export function playersOf(full: unknown): string[] {
  const g = (full ?? {}) as { teams?: Record<string, string[]>; players?: string[]; narrator?: string };
  return [...Object.values(g.teams ?? {}).flat(), ...(g.players ?? []), ...(g.narrator ? [g.narrator] : [])];
}
