import { rules } from '../theme/tokens';

// Where a room is in its life (CIRCLES_ARCHITECTURE.md › Room rules):
// - waiting:   fewer people than the room needs, and it hasn't started yet. Mics stay off.
// - live:      enough people (and, in support rooms, a trained host). Everyone can talk.
// - finishing: a support room that had started and has no trained host now. People may finish what
//              they were saying, mics and chat stay on, and the room closes when the time runs out,
//              unless a host is back (rules.supportFinishSeconds).
// - countdown: it was live and one person is left. Mics pause; if nobody arrives before the countdown
//              ends, the room closes.
// Support rooms need a trained host and 3 people to start, so someone who is down is never alone with
// one stranger. Once started, nobody is cut off in the middle of a sentence because someone else went:
// two people and the host carry on. Every other room goes live at 2 (Sammy's decision, 2026-10-08).
export type RoomPhase = 'waiting' | 'live' | 'finishing' | 'countdown';

export type PhaseInput = {
  count: number;
  everLive: boolean;
  isSupport: boolean;
  hostPresent: boolean;
  // A one-on-one with a vetted host: the host and one person (CIRCLES_INTENT.md › Support).
  oneOnOne?: boolean;
  // The nightly hour is on: people are still coming, so someone left alone waits instead of the room closing.
  moreComing?: boolean;
};

export function minPeopleFor(isSupport: boolean, oneOnOne = false): number {
  if (oneOnOne) return 2;
  return isSupport ? rules.supportMinPeople : rules.roomMinPeople;
}

export function roomPhase({ count, everLive, isSupport, hostPresent, oneOnOne = false, moreComing = false }: PhaseInput): RoomPhase {
  const enoughPeople = count >= minPeopleFor(isSupport, oneOnOne);
  const hosted = !isSupport || hostPresent;
  if (enoughPeople && hosted) return 'live';
  if (!everLive || moreComing) return 'waiting';
  // A support room that has started carries on with two.
  if (isSupport && !oneOnOne && count >= 2) return hosted ? 'live' : 'finishing';
  return 'countdown';
}

// People can talk, chat and use the table.
export function canTalk(phase: RoomPhase | null | undefined): boolean {
  return phase === 'live' || phase === 'finishing';
}

// Seconds left in a countdown that started at `startedAt` (ms). Never below zero.
export function secondsLeft(startedAt: number, now: number, total: number = rules.roomDropWaitSeconds): number {
  return Math.min(total, Math.max(0, total - Math.floor((now - startedAt) / 1000)));
}

// "1:42"
export function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}
