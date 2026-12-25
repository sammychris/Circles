import { useEffect, useState } from 'react';
import { clock } from '../../rooms/phase';

// The countdown shows only when a turn is running out, so nobody feels rushed before that.
const SHOW_FROM = 30;

// "0:24" once a turn is nearly out of time, otherwise nothing. `since` is when the turn began, on this
// phone's own clock; null when no turn is running. `from`: how many seconds before the end it shows.
export function useTurnClock(since: number | null, limitSeconds: number, from = SHOW_FROM): string | undefined {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (since === null) return undefined;
  const left = Math.max(0, Math.ceil(limitSeconds - (now - since) / 1000));
  return left <= from ? clock(left) : undefined;
}

// When a turn began, on this phone's clock, from the times of the phone running the game.
export function useTurnSince(turnAt: number | undefined, sentAt: number | undefined): number | null {
  const [since, setSince] = useState<number | null>(null);
  useEffect(() => {
    setSince(turnAt === undefined ? null : Date.now() - Math.max(0, (sentAt ?? turnAt) - turnAt));
  }, [turnAt, sentAt]);
  return since;
}
