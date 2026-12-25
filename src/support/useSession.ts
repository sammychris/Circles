import { useCallback, useEffect, useRef, useState } from 'react';
import { syncSession, type SessionClock } from '../rooms/api';
import { rules } from '../theme/tokens';

// How often each phone asks the room server for the clock, besides when someone comes or goes.
const SYNC_MS = 15_000;

export type SessionView = {
  // Seconds left; below zero during the goodbye minute.
  left: number;
  paused: boolean;
  danger: boolean;
};

// A one-on-one's clock, kept by the room server: it stops while one of the two is missing, the host can
// add time, and it never closes on someone who may be in danger. `onOver`: the time and the goodbye
// minute are used up, or someone ended it.
export function useSession(roomId: string | null, endsAt: string | null, here: number, connected: boolean, onOver: () => void) {
  const [clock, setClock] = useState<{ at: number; left: number; paused: boolean; danger: boolean } | null>(null);
  const [now, setNow] = useState(Date.now());
  const over = useRef(onOver);
  over.current = onOver;
  const lastGood = useRef(0);

  const take = useCallback((c: SessionClock) => {
    lastGood.current = Date.now();
    if (!c.open) return over.current();
    setNow(Date.now());
    setClock({ at: Date.now(), left: c.secondsLeft, paused: c.paused, danger: c.danger });
  }, []);
  const sync = useCallback(async () => {
    if (!roomId) return;
    try {
      take(await syncSession(roomId));
    } catch {
      // Asked again in a moment; meanwhile this phone counts on its own.
    }
  }, [roomId, take]);

  // Until the first answer: what the ticket said.
  useEffect(() => {
    setClock(roomId && endsAt ? { at: Date.now(), left: Math.round((Date.parse(endsAt) - Date.now()) / 1000), paused: false, danger: false } : null);
  }, [roomId, endsAt]);

  useEffect(() => {
    if (!roomId || !connected) return;
    void sync();
    const timer = setInterval(() => void sync(), SYNC_MS);
    return () => clearInterval(timer);
  }, [roomId, connected, here, sync]);

  useEffect(() => {
    if (!clock || !connected) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [clock, connected]);

  const left = clock ? (clock.paused ? clock.left : clock.left - Math.floor((now - clock.at) / 1000)) : 0;
  // The goodbye minute is used up. The server has the last word (time may have been added meanwhile);
  // only a phone that can't reach it for a while goes by its own clock.
  const spent = !!clock && !clock.paused && !clock.danger && left <= -rules.goodbyeSeconds;
  useEffect(() => {
    if (!spent || !connected) return;
    let stop = false;
    void sync().then(() => {
      if (!stop && Date.now() - lastGood.current > SYNC_MS * 2) over.current();
    });
    return () => {
      stop = true;
    };
  }, [spent, connected, sync, now]);

  const view: SessionView | null = clock ? { left, paused: clock.paused, danger: clock.danger } : null;
  return { session: view, sync };
}
