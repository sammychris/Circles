import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import * as api from './api';
import { MAX_PLAYERS, MIN_PLAYERS, ROUNDS_PER_GAME, SPEAK_SECONDS, caught, phaseAt, preferRound, saveTime, spentMs, type ImpostorRound, type Result } from './logic';

// Rounds travel with how long ago they started (not a clock time), so phones with different clocks agree.
type Message =
  | { kind: 'round'; round: Omit<ImpostorRound, 'startedAt'>; elapsedMs: number }
  | { kind: 'hello' }
  // Turns that ended early (logic.ts › saved).
  | { kind: 'saved'; roundId: string; saved: number[] }
  | { kind: 'end'; gameId: string };

const SETTLE_MS = 2500;
const RESULT_POLL_MS = 3000;
// Someone who dropped may be back in a moment. After this long their turn is passed on, and a little later
// their vote isn't waited for.
const GONE_MS = 5000;
const VOTE_GONE_MS = 10_000;
const CARD_TRIES = 3;

export function useImpostor(roomId: string | null, me: string, enabled: boolean, here: string[] = []) {
  const [round, setRound] = useState<ImpostorRound | null>(null);
  const [card, setCard] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Result | null>(null);
  const [myVote, setMyVote] = useState<string | null>(null);
  // The secret card couldn't be fetched: "Try again".
  const [cardFailed, setCardFailed] = useState(0);
  const [cardTry, setCardTry] = useState(0);
  // When a round last failed to start.
  const [failedAt, setFailedAt] = useState(0);
  // Did the room find the impostor, round by round in this game.
  const [found, setFound] = useState<{ gameId: string; rounds: Record<number, boolean> }>({ gameId: '', rounds: {} });
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const channelRef = useRef<RealtimeChannel | null>(null);
  const roundRef = useRef<ImpostorRound | null>(null);
  roundRef.current = round;
  // Games that ended or were replaced on this phone. Their rounds are never shown again.
  const retired = useRef(new Set<string>());

  const broadcastRound = useCallback((r: ImpostorRound) => {
    const { startedAt, ...rest } = r;
    void channelRef.current?.send({
      type: 'broadcast',
      event: 'impostor',
      payload: { kind: 'round', round: rest, elapsedMs: Date.now() - startedAt } satisfies Message,
    });
  }, []);

  useEffect(() => {
    if (!enabled || !roomId) return;
    const channel = supabase.channel(`impostor:${roomId}`, { config: { broadcast: { self: false } } });
    channelRef.current = channel;
    const send = (msg: Message) => void channel.send({ type: 'broadcast', event: 'impostor', payload: msg });

    channel.on('broadcast', { event: 'impostor' }, ({ payload }) => {
      const msg = payload as Message;
      if (msg.kind === 'round') {
        const incoming = { ...msg.round, startedAt: Date.now() - msg.elapsedMs };
        if (incoming.replaces) retired.current.add(incoming.replaces);
        setRound((r) => {
          const next = preferRound(r, incoming, retired.current);
          if (r && next && r.gameId !== next.gameId) retired.current.add(r.gameId);
          return next && next.roundId === incoming.roundId && incoming.saved ? saveTime(next, incoming.saved) : next;
        });
      } else if (msg.kind === 'saved' && Array.isArray(msg.saved)) {
        setRound((r) => (r && r.roundId === msg.roundId ? saveTime(r, msg.saved) : r));
        // The next turn shows straight away, not at the next tick.
        setNow(Date.now());
      } else if (msg.kind === 'end') {
        retired.current.add(msg.gameId);
        setRound((r) => (r && r.gameId === msg.gameId ? null : r));
      } else if (msg.kind === 'hello' && roundRef.current) {
        broadcastRound(roundRef.current);
      }
    });

    let settle: ReturnType<typeof setTimeout> | undefined;
    channel.subscribe((status) => {
      if (status !== 'SUBSCRIBED') return;
      send({ kind: 'hello' });
      settle = setTimeout(() => setReady(true), SETTLE_MS);
    });

    return () => {
      if (settle) clearTimeout(settle);
      channelRef.current = null;
      void supabase.removeChannel(channel);
      setRound(null);
      setReady(false);
    };
  }, [enabled, roomId, broadcastRound]);

  // A new round: fetch my own card, forget the last result.
  const roundId = round?.roundId ?? null;
  const playing = !!round && round.order.includes(me);
  useEffect(() => {
    setCard(null);
    setCardFailed(0);
    setOutcome(null);
    setMyVote(null);
  }, [roundId]);
  useEffect(() => {
    if (!roundId || !playing) return;
    let cancelled = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    setCardFailed(0);
    const fetchCard = (tries: number) =>
      void api
        .myCard(roundId)
        .then((c) => !cancelled && setCard(c))
        .catch(() => {
          if (cancelled) return;
          if (tries < CARD_TRIES) again = setTimeout(() => fetchCard(tries + 1), 1500);
          else setCardFailed(Date.now());
        });
    fetchCard(1);
    return () => {
      cancelled = true;
      if (again) clearTimeout(again);
    };
  }, [roundId, playing, cardTry]);

  // Ticks once a second while a round is on.
  useEffect(() => {
    if (!round) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [round]);

  // A turn ends early on every phone: the speaker is done, or isn't here.
  const passOn = useCallback(
    (index: number, at: number) => {
      const r = roundRef.current;
      if (!r) return;
      const saved = r.order.map((_, i) => (i === index ? Math.max(0, SPEAK_SECONDS * 1000 - spentMs(r, i, at)) : 0));
      const next = saveTime(r, saved);
      if (next === r) return;
      setRound((x) => (x && x.roundId === r.roundId ? saveTime(x, saved) : x));
      setNow(Date.now());
      void channelRef.current?.send({
        type: 'broadcast',
        event: 'impostor',
        payload: { kind: 'saved', roundId: r.roundId, saved: next.saved ?? [] } satisfies Message,
      });
    },
    [],
  );
  const imDone = useCallback(() => {
    const r = roundRef.current;
    const at = Date.now();
    const p = r ? phaseAt(r, at) : null;
    if (p?.kind === 'speaking' && p.speaker === me) passOn(p.index, at);
  }, [me, passOn]);

  // People in the round who have left: nobody sits through their empty turn, and the vote doesn't wait
  // for them. Whoever is first of those here passes it on; the others only if that doesn't happen.
  const missing = useRef<{ roundId: string | null; since: Record<string, number>; told: Set<string> }>({ roundId: null, since: {}, told: new Set() });
  useEffect(() => {
    if (!round || outcome || here.length === 0 || !here.includes(me)) return;
    if (missing.current.roundId !== round.roundId) missing.current = { roundId: round.roundId, since: {}, told: new Set() };
    const { since, told } = missing.current;
    for (const id of round.order) {
      if (here.includes(id)) delete since[id];
      else since[id] ??= now;
    }
    if (playing) {
      for (const id of round.order) {
        if (since[id] !== undefined && now - since[id] >= VOTE_GONE_MS && !told.has(id)) {
          told.add(id);
          void api.personLeft(round.roundId, id).catch(() => told.delete(id));
        }
      }
    }
    const p = phaseAt(round, now);
    if (p.kind !== 'speaking' || since[p.speaker] === undefined) return;
    const first = round.order.filter((id) => here.includes(id)).sort()[0] === me;
    if (now - since[p.speaker] >= (first ? GONE_MS : GONE_MS * 2)) passOn(p.index, now);
  }, [round, now, here, me, playing, outcome, passOn]);

  // While voting, ask the server for the result until it's ready (people watching too).
  const voting = !!round && phaseAt(round, now).kind === 'voting';
  // Everyone finished early: the server opens the vote early too.
  const early = !!round?.saved?.some((s) => s > 0);
  const opened = useRef<{ roundId: string; done: Promise<void> } | null>(null);
  const openEarly = useCallback(async () => {
    if (!early || !roundId || !playing) return;
    if (opened.current?.roundId !== roundId) {
      opened.current = { roundId, done: api.openVote(roundId) };
      opened.current.done.catch(() => {
        opened.current = null;
      });
    }
    await opened.current?.done;
  }, [early, roundId, playing]);
  useEffect(() => {
    if (voting) void openEarly().catch(() => {});
  }, [voting, openEarly]);

  useEffect(() => {
    if (!voting || !roundId || outcome) return;
    let cancelled = false;
    const check = async () => {
      try {
        const r = await api.result(roundId);
        if (cancelled) return;
        if (r.ready) setOutcome(r);
        else setMyVote(r.myVote);
      } catch {
        // try again on the next tick
      }
    };
    void check();
    const timer = setInterval(() => void check(), RESULT_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [voting, roundId, outcome]);

  // Remember how each round of this game went, for the end.
  useEffect(() => {
    if (!outcome || !round) return;
    const { gameId, number } = round;
    setFound((f) => ({ gameId, rounds: { ...(f.gameId === gameId ? f.rounds : {}), [number]: caught(outcome) } }));
    // Once per answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outcome]);

  const begin = useCallback(
    async (players: string[], number: number, gameId: string, replaces?: string) => {
      if (!roomId) return;
      // The person starting always plays; then everyone else in the room, up to six.
      const chosen = [me, ...players.filter((p) => p !== me)].slice(0, MAX_PLAYERS);
      if (chosen.length < MIN_PLAYERS) return;
      setBusy(true);
      try {
        const { roundId: id, order } = await api.startRound(roomId, gameId, chosen);
        const r: ImpostorRound = { roundId: id, number, order, startedAt: Date.now(), gameId, startedBy: me, replaces };
        if (replaces) {
          retired.current.add(replaces);
          void api.endGame(replaces).catch(() => {});
        }
        setRound(r);
        broadcastRound(r);
      } catch {
        // Couldn't deal (offline, or the room isn't a game room): nothing changes, and the room says so.
        setFailedAt(Date.now());
      } finally {
        setBusy(false);
      }
    },
    [roomId, me, broadcastRound],
  );

  const startGame = useCallback(
    (players: string[]) => {
      const r = roundRef.current;
      // Never replace a game in play: only after the last round's answer is out.
      if (r && !(r.number >= ROUNDS_PER_GAME && outcome)) return;
      void begin(players, 1, `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`, r?.gameId);
    },
    [begin, outcome],
  );

  const nextRound = useCallback(
    (players: string[]) => {
      const r = roundRef.current;
      if (!r || r.number >= ROUNDS_PER_GAME) return;
      void begin(players, r.number + 1, r.gameId);
    },
    [begin],
  );

  const castVote = useCallback(
    async (target: string) => {
      if (!roundId) return;
      setMyVote(target);
      try {
        await openEarly().catch(() => {});
        await api.vote(roundId, target);
      } catch {
        setMyVote(null);
      }
    },
    [roundId, openEarly],
  );

  // "Leave game", or leaving the room: the others don't wait for you.
  const leaveGame = useCallback(() => {
    const r = roundRef.current;
    if (!r || !r.order.includes(me)) return;
    void api.personLeft(r.roundId, me).catch(() => {});
    const at = Date.now();
    const p = phaseAt(r, at);
    if (p.kind !== 'speaking') return;
    const i = r.order.indexOf(me);
    if (i === p.index) passOn(i, at);
    else if (i > p.index) {
      const saved = r.order.map((_, k) => (k === i ? SPEAK_SECONDS * 1000 : 0));
      setRound((x) => (x && x.roundId === r.roundId ? saveTime(x, saved) : x));
      void channelRef.current?.send({ type: 'broadcast', event: 'impostor', payload: { kind: 'saved', roundId: r.roundId, saved } satisfies Message });
    }
  }, [me, passOn]);

  const endGame = useCallback(() => {
    const r = roundRef.current;
    if (!r) return;
    retired.current.add(r.gameId);
    void channelRef.current?.send({ type: 'broadcast', event: 'impostor', payload: { kind: 'end', gameId: r.gameId } });
    void api.endGame(r.gameId).catch(() => {});
    setRound(null);
  }, []);

  return {
    round,
    card,
    cardFailed: cardFailed > 0,
    retryCard: () => setCardTry((n) => n + 1),
    outcome,
    found: round && found.gameId === round.gameId ? Object.values(found.rounds) : [],
    failedAt,
    myVote,
    ready,
    busy,
    now,
    playing,
    startGame,
    nextRound,
    castVote,
    imDone,
    leaveGame,
    endGame,
  };
}
