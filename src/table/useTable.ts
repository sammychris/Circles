import { useCallback, useEffect, useRef, useState } from 'react';
import { utf8Decode, utf8Encode } from '../rooms/chat';
import type { DataListener } from '../voice/useVoiceRoom';
import { GAMES } from '../games/registry';
import { addWin, type SetScore } from '../games/score';
import type { Side } from '../games/tableGame';
import { gameMode } from '../theme/tokens';
import type { GameId } from '../games/tableGame';
import { HEIR_WAIT_MS, SEAT_KEPT_MS, leadOf, pickHeir, playersOf, takesOver } from './handover';
import {
  TABLE_TOPIC,
  acceptItem,
  cleanState,
  itemToWire,
  keepsTable,
  nextTurn,
  tally,
  type Door,
  type TableItem,
  type TableMessage,
  type TableState,
} from './model';

// Both must be stable functions (useCallback in useVoiceRoom), or the table would reconnect every render.
type Publish = (topic: string, payload: Uint8Array<ArrayBuffer>, to?: string[]) => Promise<boolean>;
type Subscribe = (topic: string, listener: DataListener) => () => void;

export type NewTableItem = TableItem extends infer T ? (T extends TableItem ? Omit<T, 'id' | 'by' | 'byName' | 'at'> : never) : never;

// A phone sending more table messages than this is ignored for a while (a changed app flooding the room).
// The person whose item is on the table sends one update per move to everyone, so they get more room.
const MESSAGES_PER_10S = 20;
const PRESENTER_MESSAGES_PER_10S = 120;
// Someone arriving asks what's on the table, and asks again in case the presenter didn't know them yet.
const HELLO_RETRY_MS = [3000, 8000];
// The presenter answers each person's "what's on the table?" at most this often.
const ANSWER_EVERY_MS = 4000;
// A move the starter's phone hasn't confirmed by then slides back (game-mode.md › Instant moves).
const MOVE_TIMEOUT_MS = gameMode.moveTimeoutMs;
// Someone whose phone dropped keeps what they put on the table this long, for when they're back.
const ITEM_KEPT_MS = 120_000;

// What this phone expects a move to do, shown straight away while the starter's phone checks it.
export type MoveGuess = { g?: unknown; secret?: unknown };

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// The presenter's times are turned into this phone's clock: "started 40 seconds before it was sent".
function onLocalClock(st: TableState, receivedAt: number): TableState {
  if (st.startedAt === undefined || st.sentAt === undefined) return st;
  return { ...st, startedAt: receivedAt - Math.max(0, st.sentAt - st.startedAt) };
}

// What stays on the table while its owner's phone is away (a video or a shared screen needs them there,
// and a quiz's answers are only on their phone).
const KEPT = new Set<TableItem['kind']>(['note', 'photos', 'words', 'turns']);

// A game that's over: it can stay on a phone for a look, but anyone can put something new on.
export function finished(item: TableItem | null, state: TableState): boolean {
  if (!item || item.kind !== 'game') return false;
  const g = (state.g ?? {}) as { winner?: unknown; phase?: unknown };
  return !!g.winner || g.phase === 'over';
}

function putMessage(current: TableItem, st: TableState): TableMessage {
  return { k: 'put', item: itemToWire(current), state: st };
}

// A moment for the last messages to reach the others before this phone hangs up.
const ARRIVE_MS = 250;
const arrive = () => new Promise<void>((done) => setTimeout(done, ARRIVE_MS));

// One thing on the table at a time. The person who put it there keeps it on their phone and tells
// everyone, including people who arrive later; when they leave the room, it leaves with them. A game
// stays: the next person's phone carries it on (handover.ts).
export function useTable(
  publishData: Publish,
  onData: Subscribe,
  me: { id: string; nickname: string },
  door: Door | null,
  connected: boolean,
  people: { id: string; isHost: boolean; nickname?: string }[],
  photoUrlStart: string,
  // Bumped after a full reconnect: ask again what's on the table.
  reconnects = 0,
  // False during a reconnect, when `people` can't be trusted: nobody is taken for gone then.
  steady = true,
  // False while the room waits for people: a game's clocks stop.
  live = true,
) {
  const [item, setItemState] = useState<TableItem | null>(null);
  const [state, setStateState] = useState<TableState>({ seq: 0 });
  // Set when someone else's item took the table while you were putting yours on.
  const [bumped, setBumped] = useState<TableItem | null>(null);
  // Refs change together with state, so a message arriving in the same moment sees the latest.
  const itemRef = useRef<TableItem | null>(null);
  const stateRef = useRef<TableState>({ seq: 0 });
  const setItem = useCallback((next: TableItem | null) => {
    itemRef.current = next;
    setItemState(next);
  }, []);
  const setState = useCallback((next: TableState) => {
    stateRef.current = next;
    setStateState(next);
  }, []);
  const peopleRef = useRef<string[]>([]);
  peopleRef.current = people.map((p) => p.id);
  const namesRef = useRef(new Map<string, string>());
  namesRef.current = new Map(people.map((p) => [p.id, p.nickname ?? 'Someone']));
  const hostsRef = useRef(new Set<string>());
  hostsRef.current = new Set(people.filter((p) => p.isHost).map((p) => p.id));
  const iAmHost = people.some((p) => p.id === me.id && p.isHost);
  const iAmHostRef = useRef(iAmHost);
  iAmHostRef.current = iAmHost;
  const heard = useRef(new Map<string, number[]>());
  // The presenter's quiz answers, by person (never shown to anyone, only counted).
  const quizAnswers = useRef(new Map<string, number>());
  const [answeredCount, setAnsweredCount] = useState(0);
  // This person's own quiz answer.
  const [myAnswer, setMyAnswer] = useState<number | null>(null);
  // Games: the whole game, on the starter's phone only; and this person's own hand or role.
  const fullGame = useRef<unknown>(null);
  // Kept with the id of the game it belongs to, so it can arrive in the same moment as the game itself.
  const [secretFor, setMySecretState] = useState<{ id: string; data: unknown } | null>(null);
  const secretRef = useRef<{ id: string; data: unknown } | null>(null);
  const setMySecret = useCallback((next: { id: string; data: unknown } | null) => {
    secretRef.current = next;
    setMySecretState(next);
  }, []);
  // Items this phone closed for itself (left the game, or done with a finished one).
  const [hiddenId, setHiddenIdState] = useState<string | null>(null);
  const hiddenIdRef = useRef<string | null>(null);
  const setHiddenId = useCallback((id: string | null) => {
    hiddenIdRef.current = id;
    setHiddenIdState(id);
  }, []);
  const answered = useRef(new Map<string, number>());
  const lastBy = useRef<{ id: string; at: number } | null>(null);
  const askedAt = useRef(0);
  // The whole game as last heard, in case this phone has to carry it on, and how far the other phone's
  // clock is from ours.
  const backup = useRef<{ id: string; full: unknown; offset: number } | null>(null);
  // On the phone running a game: who would carry it on.
  const heir = useRef<string | undefined>(undefined);
  // The person who ran the game said who runs it next.
  const named = useRef<{ id: string; to: string } | null>(null);
  const backOnlineAt = useRef(0);
  const steadyRef = useRef(steady);
  steadyRef.current = steady;
  const liveRef = useRef(live);
  liveRef.current = live;
  const takeOverRef = useRef<() => boolean>(() => false);
  // Your own move, shown before the starter's phone confirms it. Cleared by the next update.
  const [guess, setGuessState] = useState<({ id: string; seq: number } & MoveGuess) | null>(null);
  const guessRef = useRef<typeof guess>(null);
  const setGuess = useCallback((next: ({ id: string; seq: number } & MoveGuess) | null) => {
    guessRef.current = next;
    setGuessState(next);
  }, []);
  // When a move last didn't go through, for "That move didn't go through. Try again."
  const [moveFailedAt, setMoveFailedAt] = useState(0);
  // ... because someone on your team had already moved.
  const [beatenAt, setBeatenAt] = useState(0);
  // The game on the table ended because the person who started it left the room.
  const [endedBy, setEndedBy] = useState<{ name: string; game: GameId } | null>(null);

  const send = useCallback(
    (msg: TableMessage, to?: string[]) => publishData(TABLE_TOPIC, utf8Encode(JSON.stringify(msg)), to),
    [publishData],
  );

  useEffect(() => {
    if (!connected || !door) return;
    const stop = onData(TABLE_TOPIC, (payload, from) => {
      const now = Date.now();
      const times = (heard.current.get(from.id) ?? []).filter((t) => now - t < 10_000);
      // Whoever ran the last thing on the table was allowed to say a lot, so what they put on next still
      // gets through in the seconds after it.
      if (itemRef.current) lastBy.current = { id: itemRef.current.by, at: now };
      const presenter = lastBy.current?.id === from.id && now - lastBy.current.at < 10_000;
      if (times.length >= (presenter ? PRESENTER_MESSAGES_PER_10S : MESSAGES_PER_10S)) return;
      heard.current.set(from.id, [...times, now]);
      let msg: TableMessage;
      try {
        msg = JSON.parse(utf8Decode(payload)) as TableMessage;
      } catch {
        return;
      }
      const current = itemRef.current;
      if (msg.k === 'hello') {
        const last = answered.current.get(from.id) ?? 0;
        // Someone is back with a fresh app and no longer has what they put on the table: one of us gives it back.
        if (current && current.by === from.id && KEPT.has(current.kind) && leadOf(peopleRef.current.filter((id) => id !== from.id)) === me.id)
          void send({ k: 'yours', item: itemToWire(current), state: stateRef.current }, [from.id]);
        if (current && current.by === me.id && now - last > ANSWER_EVERY_MS) {
          answered.current.set(from.id, now);
          void send(putMessage(current, stateRef.current), [from.id]);
          // A player coming back gets their hand or role again.
          if (current.kind === 'game') {
            const engine = GAMES[current.game];
            const secret = engine?.secretFor && fullGame.current ? engine.secretFor(fullGame.current, from.id) : null;
            if (secret !== null && secret !== undefined) void send({ k: 'secret', id: current.id, data: secret }, [from.id]);
            if (engine && !engine.open && heir.current === from.id && fullGame.current)
              void send({ k: 'backup', id: current.id, full: fullGame.current, sentAt: now }, [from.id]);
          }
        }
      } else if (msg.k === 'yours') {
        // Your own note, back from someone who still had it. Only when your table is empty.
        if (current) return;
        const back = acceptItem(msg.item, { id: me.id, nickname: me.nickname }, door, photoUrlStart, now);
        if (!back || !KEPT.has(back.kind)) return;
        const st = onLocalClock(cleanState(msg.state, back.kind, back.kind === 'photos' ? back.photos.length : 0) ?? { seq: 0 }, now);
        setItem(back);
        setState({ ...st, seq: st.seq + 1 });
        void send(putMessage(back, stateRef.current));
      } else if (msg.k === 'put') {
        const incoming = acceptItem(msg.item, from, door, photoUrlStart, now);
        if (!incoming) return;
        if (current && current.kind === 'game' && incoming.kind === 'game' && current.id === incoming.id && current.by !== incoming.by) {
          // The same game, now run by another phone.
          const at = { me: me.id, here: peopleRef.current, named: named.current?.id === current.id ? named.current.to : null, backOnlineAt: backOnlineAt.current, now };
          if (!takesOver(current, incoming, at)) {
            // An old phone that was cut off still thinks it runs the game: tell it where the game is.
            if (current.by === me.id && (incoming.term ?? 0) < (current.term ?? 0)) void send(putMessage(current, stateRef.current), [from.id]);
            return;
          }
          if (current.by === me.id) {
            fullGame.current = null;
            heir.current = undefined;
            void send({ k: 'handover', id: current.id, to: from.id });
          }
          // Settled: if this phone goes too, the one it names as next takes over.
          named.current = null;
        } else if (!finished(current, stateRef.current) && !keepsTable(current, incoming)) return;
        // Yours lost the table by a moment: kept, so it can go on next.
        if (current && current.by === me.id && current.id !== incoming.id && current.kind !== 'game' && now - current.at < 10_000) setBumped(current);
        // Something new is on the table: an old "the game ended" note no longer applies.
        setEndedBy(null);
        const photoCount = incoming.kind === 'photos' ? incoming.photos.length : 0;
        setItem(incoming);
        const game = incoming.kind === 'game' ? incoming.game : undefined;
        const first = onLocalClock(cleanState(msg.state, incoming.kind, photoCount, game) ?? { seq: 0 }, now);
        setState(first);
        keepCopy(incoming, first, now);
      } else if (msg.k === 'state') {
        // Something this phone never heard was put on: ask for it, rather than sit at an empty table.
        if ((!current || finished(current, stateRef.current)) && current?.id !== msg.id && msg.id !== hiddenIdRef.current && now - askedAt.current > 2000) {
          askedAt.current = now;
          void send({ k: 'hello' }, [from.id]);
        }
        if (!current || current.id !== msg.id || current.by !== from.id) return;
        const next = cleanState(msg.state, current.kind, current.kind === 'photos' ? current.photos.length : 0, current.kind === 'game' ? current.game : undefined);
        if (next && next.seq > stateRef.current.seq) {
          setState(onLocalClock(next, now));
          keepCopy(current, next, now);
        }
      } else if (msg.k === 'backup') {
        if (!current || current.kind !== 'game' || current.id !== msg.id || current.by !== from.id || typeof msg.sentAt !== 'number') return;
        backup.current = { id: msg.id, full: msg.full, offset: now - msg.sentAt };
      } else if (msg.k === 'handover') {
        if (!current || current.kind !== 'game' || current.id !== msg.id || current.by !== from.id || typeof msg.to !== 'string') return;
        named.current = { id: msg.id, to: msg.to };
        if (msg.to === me.id) takeOverRef.current();
        else void send({ k: 'hello' }, [msg.to]);
      } else if (msg.k === 'answer') {
        // Only the presenter counts answers, one per person, until the reveal.
        if (!current || current.by !== me.id || current.kind !== 'quiz' || current.id !== msg.id) return;
        if (stateRef.current.revealed || typeof msg.choice !== 'number') return;
        if (!Number.isInteger(msg.choice) || msg.choice < 0 || msg.choice >= current.answers.length) return;
        quizAnswers.current.set(from.id, msg.choice);
        setAnsweredCount(quizAnswers.current.size);
      } else if (msg.k === 'pass') {
        // The speaker hands on their turn.
        if (!current || current.by !== me.id || current.kind !== 'turns' || current.id !== msg.id) return;
        const st = stateRef.current;
        if (!st.order || st.order[st.index ?? 0] !== from.id) return;
        const index = nextTurn(st.order, st.index ?? 0, peopleRef.current);
        const next = { ...st, index, startedAt: Date.now(), sentAt: Date.now(), seq: st.seq + 1 };
        setState(next);
        void send({ k: 'state', id: current.id, state: next });
      } else if (msg.k === 'move') {
        // The starter checks every move with the game's rules.
        if (!current || current.by !== me.id || current.kind !== 'game' || current.id !== msg.id) return;
        const ok = playMove(current.game, msg.move, from.id);
        // Tell the player whether it was played (after the new game, so it's already on their phone).
        if ((msg.move as { type?: unknown } | null)?.type !== 'leave') void send({ k: 'done', id: current.id, ok }, [from.id]);
      } else if (msg.k === 'done') {
        // The starter's answer to your move: played, or not (it slides back).
        if (!current || current.kind !== 'game' || current.id !== msg.id || current.by !== from.id || !guessRef.current) return;
        if (guessTimer.current) clearTimeout(guessTimer.current);
        if (msg.ok !== true) (stateRef.current.seq > guessRef.current.seq ? setBeatenAt : setMoveFailedAt)(now);
        setGuess(null);
      } else if (msg.k === 'secret') {
        // Only ever believed from the starter of the game on the table.
        if (current && current.kind === 'game' && current.id === msg.id && current.by === from.id) setMySecret({ id: msg.id, data: msg.data });
      } else if (msg.k === 'off') {
        // Only the presenter, or a trained host, can take something off the table.
        if (current && current.id === msg.id && (current.by === from.id || hostsRef.current.has(from.id))) {
          setItem(null);
          setState({ seq: 0 });
        }
      }
    });
    // After a reconnect the presenter tells everyone again what's on the table.
    if (itemRef.current && itemRef.current.by === me.id) void send(putMessage(itemRef.current, stateRef.current));
    // Ask whoever has something on the table to tell us, and once or twice more in case they didn't
    // know about us yet.
    void send({ k: 'hello' });
    const retries = HELLO_RETRY_MS.map((ms) =>
      setTimeout(() => {
        if (!itemRef.current) void send({ k: 'hello' });
      }, ms),
    );
    return () => {
      stop();
      retries.forEach(clearTimeout);
      // Your own item survives a reconnect; anyone else's is asked for again.
      if (itemRef.current?.by !== me.id) {
        setItem(null);
        setState({ seq: 0 });
      }
    };
  }, [connected, door, onData, me.id, send, photoUrlStart, reconnects, setItem, setState]);

  // Games where everyone sees everything: what we see is the whole game.
  function keepCopy(current: TableItem, st: TableState, now: number) {
    if (current.kind !== 'game' || !GAMES[current.game]?.open || !st.g) return;
    const sentAt = (st.g as { sentAt?: unknown }).sentAt;
    backup.current = { id: current.id, full: st.g, offset: typeof sentAt === 'number' ? now - sentAt : 0 };
  }

  // This phone carries the game on from here. False when it doesn't have the whole game.
  takeOverRef.current = () => {
    const current = itemRef.current;
    if (!current || current.kind !== 'game' || current.by === me.id) return false;
    const engine = GAMES[current.game];
    const copy = backup.current;
    if (!engine || !copy || copy.id !== current.id) return false;
    const full = engine.shift ? engine.shift(copy.full, copy.offset) : copy.full;
    const next = { ...current, by: me.id, byName: me.nickname, term: (current.term ?? 0) + 1 };
    named.current = null;
    heir.current = undefined;
    fullGame.current = full;
    setGuess(null);
    setItem(next);
    setState({ ...stateRef.current, seq: stateRef.current.seq + 1 });
    void send(putMessage(next, stateRef.current));
    commitRef.current(current.game, full);
    return true;
  };

  // The presenter left the room: their item goes with them, but a game passes to the next phone.
  const peopleKey = people.map((p) => p.id).join(',');
  const holder = item?.by;
  const heldId = item?.id;
  useEffect(() => {
    const current = itemRef.current;
    if (!current || !steady || people.length === 0) return;
    const here = peopleRef.current;
    if (current.by === me.id) {
      // Running a game: someone else should always have what it takes to carry it on.
      const engine = current.kind === 'game' ? GAMES[current.game] : undefined;
      if (current.kind === 'game' && engine && fullGame.current) {
        const next = pickHeir(engine, fullGame.current, here.filter((id) => id !== me.id), heir.current);
        if (next !== heir.current) commitRef.current(current.game, fullGame.current);
      }
      return;
    }
    if (here.includes(current.by)) return;
    const close = () => {
      if (current.kind === 'game' && current.id !== hiddenIdRef.current) setEndedBy({ name: current.byName, game: current.game });
      setGuess(null);
      setItem(null);
      setState({ seq: 0 });
    };
    if (current.kind !== 'game') {
      if (!KEPT.has(current.kind)) return close();
      const kept = setTimeout(close, ITEM_KEPT_MS);
      return () => clearTimeout(kept);
    }
    const wanted = named.current?.id === current.id ? named.current.to : stateRef.current.heir;
    // Whoever was next has gone too: where everyone has the whole game, anyone can carry it on.
    const next = wanted && here.includes(wanted) ? wanted : GAMES[current.game]?.open ? leadOf(here) : null;
    if (next === me.id && takeOverRef.current()) return;
    const ask = setInterval(() => void send({ k: 'hello' }), HEIR_WAIT_MS / 4);
    const stop = setTimeout(close, HEIR_WAIT_MS);
    return () => {
      clearInterval(ask);
      clearTimeout(stop);
    };
    // peopleKey stands in for people; holder and heldId for the item.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peopleKey, steady, holder, heldId]);

  useEffect(() => {
    if (reconnects > 0) backOnlineAt.current = Date.now();
  }, [reconnects]);

  // Puts something on the table. Someone else's item can only be replaced by a trained host, who
  // takes it off for everyone first. Returns false when the table was taken in the meantime.
  const put = useCallback(
    async (fresh: NewTableItem, firstState: Omit<TableState, 'seq'> = {}) => {
      const current = itemRef.current;
      // A finished game still showing on some phones doesn't hold the table.
      if (current && current.by !== me.id && !finished(current, stateRef.current)) {
        if (!iAmHostRef.current) {
          if (fresh.kind !== 'game') setBumped({ ...fresh, id: newId(), by: me.id, byName: me.nickname, at: Date.now() } as TableItem);
          return false;
        }
        await send({ k: 'off', id: current.id });
      }
      const next = { ...fresh, id: newId(), by: me.id, byName: me.nickname, at: Date.now() } as TableItem;
      const nextState = { ...firstState, seq: 1 };
      quizAnswers.current = new Map();
      setAnsweredCount(0);
      setEndedBy(null);
      setMyAnswer(null);
      setBumped(null);
      heir.current = undefined;
      fullGame.current = null;
      setItem(next);
      setState(nextState);
      return send(putMessage(next, nextState));
    },
    [me.id, me.nickname, send, setItem, setState],
  );

  // The presenter moves on (next photo, play, pause): everyone follows.
  const present = useCallback(
    (change: Omit<TableState, 'seq'>) => {
      const current = itemRef.current;
      if (!current || current.by !== me.id) return;
      const next = { ...stateRef.current, ...change, seq: stateRef.current.seq + 1 };
      setState(next);
      void send({ k: 'state', id: current.id, state: next });
    },
    [me.id, send, setState],
  );

  const takeOff = useCallback(() => {
    const current = itemRef.current;
    if (!current) return;
    setItem(null);
    setState({ seq: 0 });
    void send({ k: 'off', id: current.id });
  }, [send, setItem, setState]);

  // Just for this phone: you blocked the presenter, so their item goes away for you.
  const dismissFrom = useCallback(
    (personId: string) => {
      if (itemRef.current?.by !== personId) return;
      setItem(null);
      setState({ seq: 0 });
    },
    [setItem, setState],
  );

  // --- games ---
  // The starter's phone: a new game state goes to everyone, and each player's own part only to them.
  const commitGame = useCallback(
    (gameId: GameId, full: unknown) => {
      const current = itemRef.current;
      const engine = GAMES[gameId];
      if (!current || current.kind !== 'game' || !engine) return;
      fullGame.current = full;
      // Hands and roles go first, so a player's own card never flickers back into their hand when the
      // new game arrives a moment before their new hand.
      if (engine.secretFor) {
        setMySecret({ id: current.id, data: engine.secretFor(full, me.id) });
        for (const person of peopleRef.current) {
          if (person === me.id) continue;
          const secret = engine.secretFor(full, person);
          if (secret !== null && secret !== undefined) void send({ k: 'secret', id: current.id, data: secret }, [person]);
        }
      }
      // A finished game counts once towards the score for the sitting.
      const winner = engine.winnerKey?.(full) ?? null;
      const prev = stateRef.current.set;
      const set = prev && winner !== null ? addWin(prev, current.id, winner) : prev;
      // The next phone in line gets the whole game, in case this one goes.
      heir.current = pickHeir(engine, full, peopleRef.current.filter((id) => id !== me.id), heir.current);
      if (heir.current && !engine.open) void send({ k: 'backup', id: current.id, full, sentAt: Date.now() }, [heir.current]);
      const next = { ...stateRef.current, g: engine.publicView(full), ...(set ? { set } : {}), heir: heir.current, seq: stateRef.current.seq + 1 };
      setState(next);
      void send({ k: 'state', id: current.id, state: next });
    },
    [me.id, send, setState],
  );
  const commitRef = useRef(commitGame);
  commitRef.current = commitGame;

  // Checked with the game's own rules on the starter's phone.
  // Returns whether the move was played.
  function playMove(gameId: GameId, move: unknown, by: string): boolean {
    const engine = GAMES[gameId];
    if (!engine || fullGame.current === null) return false;
    // Anyone can leave a game without leaving the room (activities.md rule 4).
    if ((move as { type?: unknown } | null)?.type === 'leave') {
      if (engine.leave && by !== me.id) commitRef.current(gameId, engine.leave(fullGame.current, by));
      return true;
    }
    // Someone who came late, or left the game, takes a seat again.
    if ((move as { type?: unknown } | null)?.type === 'join') {
      const seated = engine.join?.(fullGame.current, by) ?? null;
      if (seated) commitRef.current(gameId, seated);
      return !!seated;
    }
    const next = engine.apply(fullGame.current, move, by, Date.now());
    if (next) commitRef.current(gameId, next);
    return !!next;
  }

  // Starts a game with everyone in the room. Play again can keep the teams and carry the score on.
  const startGame = useCallback(
    async (gameId: GameId, opts: { set?: SetScore; teams?: Record<Side, string[]> | null; first?: Side } = {}) => {
      const engine = GAMES[gameId];
      if (!engine) return false;
      const names = Object.fromEntries(namesRef.current);
      let full = engine.setup(peopleRef.current.slice(0, engine.max), me.id, Math.random, names);
      if (opts.teams && full && typeof full === 'object' && 'teams' in full) full = { ...full, teams: opts.teams };
      // Through a set, the teams take turns to go first.
      if (opts.first && engine.firstMover) full = engine.firstMover(full, opts.first);
      const ok = await put({ kind: 'game', game: gameId }, { g: engine.publicView(full), ...(opts.set ? { set: opts.set } : {}) });
      if (ok === false) return false;
      fullGame.current = full;
      commitRef.current(gameId, full);
      return true;
    },
    [me.id, put],
  );

  // A move: played straight away on the starter's phone, otherwise sent to it. Elsewhere, `guess` says
  // what the move should do, so it shows at once; if the starter's phone says no, or doesn't answer in
  // 3 seconds, it slides back. Anything random (dice, dealing) is never guessed: it waits for the starter.
  const guessTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sendMove = useCallback(
    (move: unknown, predict?: (g: unknown, secret: unknown) => MoveGuess | null) => {
      const current = itemRef.current;
      if (!current || current.kind !== 'game') return;
      if (current.by === me.id) {
        playMove(current.game, move, me.id);
        return;
      }
      const secret = secretRef.current && secretRef.current.id === current.id ? secretRef.current.data : null;
      const guessed = predict ? predict(stateRef.current.g, secret) : null;
      const mine = { id: current.id, seq: stateRef.current.seq, ...(guessed ?? {}) };
      setGuess(mine);
      if (guessTimer.current) clearTimeout(guessTimer.current);
      guessTimer.current = setTimeout(() => {
        if (guessRef.current !== mine) return;
        setGuess(null);
        // No answer at all. If the game moved on meanwhile, the starter's phone is there and the
        // board now shows what really happened; if nothing came, say the move didn't go through.
        if (stateRef.current.seq === mine.seq) setMoveFailedAt(Date.now());
      }, MOVE_TIMEOUT_MS);
      void send({ k: 'move', id: current.id, move }, [current.by]);
    },
    // playMove only uses refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [me.id, send, setGuess],
  );
  useEffect(
    () => () => {
      if (guessTimer.current) clearTimeout(guessTimer.current);
    },
    [],
  );

  // Leaves the game on the table, staying in the room. The card closes on this phone.
  const leaveGame = useCallback(() => {
    const current = itemRef.current;
    if (!current || current.kind !== 'game' || current.by === me.id) return;
    void send({ k: 'move', id: current.id, move: { type: 'leave' } }, [current.by]);
    setHiddenId(current.id);
  }, [me.id, send]);
  // Leaving the room on purpose: your seat isn't kept, and a game this phone runs goes to the next one.
  const sayGoodbye = useCallback(async () => {
    const current = itemRef.current;
    // Leaving on purpose takes your note with you; only a dropped phone keeps its place.
    if (current && current.kind !== 'game' && current.by === me.id) {
      await send({ k: 'off', id: current.id });
      await arrive();
    }
    if (!current || current.kind !== 'game') return;
    const engine = GAMES[current.game];
    if (current.by !== me.id) {
      if (!playersOf(stateRef.current.g).includes(me.id)) return;
      await send({ k: 'move', id: current.id, move: { type: 'leave' } }, [current.by]);
      await arrive();
      return;
    }
    if (!engine || !fullGame.current || !heir.current) return;
    const full = engine.leave ? engine.leave(fullGame.current, me.id) : fullGame.current;
    await send({ k: 'backup', id: current.id, full, sentAt: Date.now() }, [heir.current]);
    await send({ k: 'handover', id: current.id, to: heir.current });
    await arrive();
  }, [me.id, send]);
  // Closes the card on this phone only (a finished game someone else started).
  const hideItem = useCallback(() => {
    if (itemRef.current) setHiddenId(itemRef.current.id);
  }, []);

  // The phone running the game, every second: timers (a turn, a chess vote, a Mafia night), and players
  // who left the room and whose seat's time has run out leave the game.
  const gameItem = item && item.kind === 'game' && item.by === me.id ? item : null;
  const gameItemId = gameItem?.id;
  const gameId = gameItem?.kind === 'game' ? gameItem.game : null;
  useEffect(() => {
    if (!gameItemId || !gameId) return;
    const engine = GAMES[gameId];
    if (!engine) return;
    const goneSince = new Map<string, number>();
    let last = Date.now();
    // The clocks were stopped while the room waited for people: tell everyone once it's live again.
    let stopped = false;
    const timer = setInterval(() => {
      const now = Date.now();
      const passed = now - last;
      last = now;
      if (fullGame.current === null || !steadyRef.current) return;
      const here = peopleRef.current;
      for (const id of here) goneSince.delete(id);
      for (const id of playersOf(fullGame.current)) if (!here.includes(id) && !goneSince.has(id)) goneSince.set(id, now);
      let full: unknown = fullGame.current;
      let changed = false;
      for (const [id, since] of goneSince) {
        if (now - since < SEAT_KEPT_MS || !engine.leave) continue;
        goneSince.delete(id);
        const without = engine.leave(full, id);
        if (without !== full) changed = true;
        full = without;
      }
      if (!liveRef.current) {
        if (engine.shift) full = fullGame.current = engine.shift(full, passed);
        stopped = true;
      } else if (stopped) {
        stopped = false;
        changed = true;
      }
      const ticked = liveRef.current ? engine.tick?.(full, now, here) : null;
      if (ticked) {
        full = ticked;
        changed = true;
      }
      if (changed) commitRef.current(gameId, full);
    }, 1000);
    return () => clearInterval(timer);
  }, [gameItemId, gameId]);

  // A new item: forget the last quiz answer. (A hand or role is kept with its own game's id.)
  const itemId = item?.id;
  useEffect(() => {
    setMyAnswer(null);
  }, [itemId]);

  // Quiz: send your answer to the presenter only. You can change it until the reveal.
  const answer = useCallback(
    (choice: number) => {
      const current = itemRef.current;
      if (!current || current.kind !== 'quiz' || stateRef.current.revealed) return;
      setMyAnswer(choice);
      if (current.by === me.id) {
        quizAnswers.current.set(me.id, choice);
        setAnsweredCount(quizAnswers.current.size);
      } else void send({ k: 'answer', id: current.id, choice }, [current.by]);
    },
    [me.id, send],
  );

  // Quiz: the presenter shows how many chose each answer. Never who.
  const reveal = useCallback(() => {
    const current = itemRef.current;
    if (!current || current.by !== me.id || current.kind !== 'quiz') return;
    // Only people still in the room count.
    const here = new Map([...quizAnswers.current].filter(([id]) => peopleRef.current.includes(id)));
    const counts = tally(here, current.answers.length);
    const next = { ...stateRef.current, revealed: true, counts, seq: stateRef.current.seq + 1 };
    setState(next);
    void send({ k: 'state', id: current.id, state: next });
  }, [me.id, send, setState]);

  // Take turns: the speaker (or the presenter) moves on to the next person.
  const passTurn = useCallback(() => {
    const current = itemRef.current;
    if (!current || current.kind !== 'turns') return;
    if (current.by !== me.id) {
      void send({ k: 'pass', id: current.id }, [current.by]);
      return;
    }
    const st = stateRef.current;
    if (!st.order || st.order.length === 0) return;
    const next = { ...st, index: nextTurn(st.order, st.index ?? 0, peopleRef.current), startedAt: Date.now(), sentAt: Date.now(), seq: st.seq + 1 };
    setState(next);
    void send({ k: 'state', id: current.id, state: next });
  }, [me.id, send, setState]);

  // Take turns, on the presenter's phone: people who arrive join the end of the order, and when time
  // is up the turn moves on by itself.
  useEffect(() => {
    if (!item || item.kind !== 'turns' || item.by !== me.id) return;
    const timer = setInterval(() => {
      const st = stateRef.current;
      const order = st.order ?? [];
      const here = peopleRef.current;
      const speaker = order[st.index ?? 0];
      const timeUp = Date.now() - (st.startedAt ?? 0) > item.minutes * 60_000;
      const speakerLeft = speaker !== undefined && !here.includes(speaker);
      const changed = order.some((id) => !here.includes(id)) || here.some((id) => !order.includes(id));
      if (!timeUp && !speakerLeft && !changed) return;
      // Whose turn is next, worked out on the old order, then people who left are dropped and people who
      // arrived join the end (at most 12, the same on every phone).
      const nextSpeaker = timeUp || speakerLeft ? order[nextTurn(order, st.index ?? 0, here)] : speaker;
      const nextOrder = [...order.filter((id) => here.includes(id)), ...here.filter((id) => !order.includes(id))].slice(0, 12);
      const index = Math.max(0, nextOrder.indexOf(nextSpeaker ?? ''));
      const restart = timeUp || speakerLeft;
      const next = { ...st, order: nextOrder, index, startedAt: restart ? Date.now() : st.startedAt, sentAt: Date.now(), seq: st.seq + 1 };
      setState(next);
      void send({ k: 'state', id: item.id, state: next });
    }, 1000);
    return () => clearInterval(timer);
  }, [item, me.id, send, setState]);

  const shown = item && item.id !== hiddenId ? item : null;
  const mine = !!shown && shown.by === me.id;
  const clearBumped = useCallback(() => setBumped(null), []);
  const clearEnded = useCallback(() => setEndedBy(null), []);
  // Back to a game you stepped out of (Stop watching, or a game that's over).
  const unhide = useCallback(() => setHiddenId(null), [setHiddenId]);
  const myGuess = guess && item && guess.id === item.id ? guess : null;
  const realSecret = secretFor && item && secretFor.id === item.id ? secretFor.data : null;
  return {
    item: shown,
    // A guessed move shows on top of the last confirmed game.
    state: myGuess && myGuess.g !== undefined ? { ...state, g: myGuess.g } : state,
    // Your move is on its way to the starter's phone: nothing else can be played until it answers.
    movePending: !!myGuess,
    moveFailedAt,
    beatenAt,
    endedBy,
    clearEnded,
    // A game still on the table that this phone stepped out of.
    hiddenGame: item && item.id === hiddenId && item.kind === 'game' ? item : null,
    unhide,
    mine,
    canTakeOff: mine || iAmHost,
    bumped,
    clearBumped,
    put,
    present,
    takeOff,
    dismissFrom,
    myAnswer,
    answeredCount,
    answer,
    reveal,
    passTurn,
    mySecret: myGuess && myGuess.secret !== undefined ? myGuess.secret : realSecret,
    startGame,
    sendMove,
    leaveGame,
    sayGoodbye,
    hideItem,
  };
}
