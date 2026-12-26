import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import {
  loadPrivateChat,
  mergeMessages,
  messageKey,
  takeBackPrivate,
  type PrivateMessage,
} from './privateChat';
import { outboxFor, post, setList, type Pending } from './outbox';

// How often an open chat asks for news: often while it's lively, less once nobody has written for a while.
const FAST_MS = 2_500;
const SLOW_MS = 8_000;
const QUIET_AFTER_MS = 2 * 60_000;

// One open chat. roomId: the room you're both in, or null. Friends are written to directly; anyone else
// through that room. Which of the two it is, the database says, not what this phone last knew.
export function usePrivateChat(me: string, personId: string, roomId: string | null, onSent?: () => void) {
  const [messages, setMessages] = useState<PrivateMessage[]>([]);
  const box = outboxFor(me, personId);
  const [pending, setPending] = useState<Pending[]>(box.list);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [friend, setFriend] = useState<boolean | null>(null);
  const [more, setMore] = useState(false);
  // The last few looks didn't get through.
  const [offline, setOffline] = useState(false);
  const rev = useRef<number | null>(null);
  const misses = useRef(0);
  const lastNews = useRef(Date.now());
  const oldest = useRef(0);
  const friendNow = useRef<boolean | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const look = useCallback(async () => {
    const after = rev.current;
    try {
      const page = await loadPrivateChat(personId, { after: after ?? undefined, open: true });
      if (!alive.current) return;
      misses.current = 0;
      setOffline(false);
      setFriend(page.friend);
      friendNow.current = page.friend;
      setState('ready');
      rev.current = Math.max(rev.current ?? 0, page.rev);
      if (after === null) {
        setMore(page.more);
        // Everything before this hasn't been asked for yet.
        oldest.current = page.more ? (page.messages[0]?.no ?? 0) : 0;
      }
      // One taken back from before what's loaded: it comes that way when they scroll up.
      const news = page.messages.filter((m) => m.no >= oldest.current);
      if (news.length > 0) {
        lastNews.current = Date.now();
        setMessages((have) => mergeMessages(have, news));
        // Here already: it had gone, and only the answer got lost.
        const keys = new Set(news.map((m) => m.key));
        if (box.list.some((p) => keys.has(p.key))) setList(box, box.list.filter((p) => !keys.has(p.key)));
      }
    } catch {
      if (!alive.current) return;
      misses.current += 1;
      if (misses.current >= 2) setOffline(true);
      if (rev.current === null) setState('failed');
    }
  }, [personId, box]);

  // One look at a time, and none while the app is in the background.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const round = async () => {
      if (AppState.currentState !== 'background' && AppState.currentState !== 'inactive') await look();
      if (!stopped) timer = setTimeout(() => void round(), Date.now() - lastNews.current > QUIET_AFTER_MS ? SLOW_MS : FAST_MS);
    };
    void round();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [look]);

  const earlier = useCallback(async (): Promise<boolean> => {
    const first = messages[0];
    if (!first) return true;
    try {
      const page = await loadPrivateChat(personId, { before: first.no });
      if (!alive.current) return true;
      setMessages((have) => mergeMessages(have, page.messages));
      oldest.current = page.more ? (page.messages[0]?.no ?? 0) : 0;
      setMore(page.more);
      return true;
    } catch {
      return false;
    }
  }, [messages, personId]);

  const room = useRef(roomId);
  room.current = roomId;
  const sent = useRef(onSent);
  sent.current = onSent;
  useEffect(() => {
    const changed = (gone: PrivateMessage | null) => {
      setPending(box.list);
      if (gone) {
        lastNews.current = Date.now();
        setMessages((have) => mergeMessages(have, [gone]));
        sent.current?.();
      } else if (box.list.some((p) => p.problem === 'closed')) void look();
    };
    changed(null);
    box.listeners.add(changed);
    return () => {
      box.listeners.delete(changed);
    };
  }, [box, look]);
  const again = useCallback((p: Pending) => post(box, personId, p, () => ({ friend: friendNow.current, room: room.current })), [box, personId]);
  const send = useCallback((text: string) => again({ key: messageKey(), text, at: new Date(), problem: null }), [again]);
  const drop = useCallback((key: string) => setList(box, box.list.filter((p) => p.key !== key)), [box]);

  const takeBack = useCallback(async (id: string): Promise<boolean> => {
    try {
      await takeBackPrivate(id);
      if (alive.current) setMessages((have) => have.map((m) => (m.id === id ? { ...m, text: null } : m)));
      return true;
    } catch {
      return false;
    }
  }, []);

  return { messages, pending, state, friend, more, offline, look, earlier, send, again, drop, takeBack };
}
