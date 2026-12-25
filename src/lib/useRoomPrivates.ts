import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { myPrivateChats, type PrivateChat } from './privateChat';

const LOOK_MS = 10_000;

// Your private chats with the people who are in this room with you now. Someone who writes also nudges
// your phone through the room (with no words in it), so it doesn't wait for the next look.
// ready: false while the live database doesn't have private messages, so nothing about them shows.
export function useRoomPrivates(here: string[], on: boolean) {
  const [all, setAll] = useState<PrivateChat[] | null>(null);
  const alive = useRef(true);
  const refresh = useCallback(async () => {
    try {
      const list = await myPrivateChats();
      if (alive.current) setAll(list);
    } catch {
      // The next look.
    }
  }, []);
  useEffect(() => {
    alive.current = true;
    if (!on) return;
    void refresh();
    const timer = setInterval(() => AppState.currentState !== 'background' && void refresh(), LOOK_MS);
    return () => {
      alive.current = false;
      clearInterval(timer);
    };
  }, [on, refresh]);
  const chats = (all ?? []).filter((c) => here.includes(c.person.id));
  return { ready: all !== null, chats, refresh };
}
