import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import { gameMode } from '../../theme/tokens';
import { cleanScore } from '../score';
import { apply, newGame, type LudoAction, type LudoState } from './engine';
import { SEAT_KEPT_MS, leadOf } from '../../table/handover';
import { TURN_SECONDS, absentPlayers, agreeWith, preferGame, receiveAction } from './sync';

type Message =
  | { kind: 'start'; state: LudoState }
  | { kind: 'action'; gameId: string; action: LudoAction }
  | { kind: 'hello' }
  // lead: sent by the phone that keeps everyone in step (sync.ts › agreeWith).
  | { kind: 'state'; state: LudoState; lead?: string }
  | { kind: 'end'; gameId: string };

// How long a newly arrived phone listens for a running game before offering "Play Ludo".
const SETTLE_MS = 2500;
// Quiet for this long: the lead phone sends the game, so a phone that missed a message catches up. Then
// less often while it stays quiet.
const CHECK_AFTER_MS = 4000;
const CHECK_AGAIN_MS = 10_000;
// When a turn is being played for a team: a moment between the roll and the move, so people can follow.
const AUTO_STEP_MS = 2000;

// One Ludo game per play room, shared through a Supabase Realtime channel. Every phone runs the same
// reducer on the same messages, and the rules in sync.ts make phones agree on one game. Nothing is
// saved: when the room ends, the game is gone (CLAUDE.md: never keep scores after a room ends).
// `steady` is false during a reconnect, when `inRoom` can't be trusted; `live` is false while the room
// waits for people, when the turn's clock stops.
export function useLudo(roomId: string | null, me: string, enabled: boolean, inRoom: string[], steady = true, live = true) {
  const [game, showGame] = useState<LudoState | null>(null);
  const [ready, setReady] = useState(false);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const gameRef = useRef<LudoState | null>(null);
  // The ref first, so two messages that arrive before the screen redraws build on each other.
  const setGame = useCallback((g: LudoState | null) => {
    gameRef.current = g;
    showGame(g);
  }, []);
  const inRoomRef = useRef(inRoom);
  inRoomRef.current = inRoom;
  const steadyRef = useRef(steady);
  steadyRef.current = steady;
  const liveRef = useRef(live);
  liveRef.current = live;
  // Games that ended on this phone: a late message never brings one back.
  const ended = useRef(new Set<string>());
  // When this turn began, on this phone's clock, for the countdown.
  const [turnSince, setTurnSince] = useState(0);
  const turnSinceRef = useRef(0);
  const heardAt = useRef(0);
  // Your own move, shown straight away (game-mode.md › Instant moves). Every phone applies the same
  // moves in the order the room's channel delivers them, so this is only a guess on top: the next real
  // update replaces it, and if none comes in 3 seconds the token slides back.
  const [guess, setGuess] = useState<LudoState | null>(null);
  const guessTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [failedAt, setFailedAt] = useState(0);
  // Rolling: from the tap until the room's answer arrives. Dice are never guessed, so nobody can cheat.
  const [rollingSince, setRollingSince] = useState<number | null>(null);
  useEffect(
    () => () => {
      if (guessTimer.current) clearTimeout(guessTimer.current);
    },
    [],
  );
  const waitForAnswer = useCallback(() => {
    if (guessTimer.current) clearTimeout(guessTimer.current);
    guessTimer.current = setTimeout(() => {
      setGuess(null);
      setRollingSince(null);
      setFailedAt(Date.now());
      // Perhaps the others have it and only the answer got lost: ask where the game is.
      void channelRef.current?.send({ type: 'broadcast', event: 'ludo', payload: { kind: 'hello' } });
    }, gameMode.moveTimeoutMs);
  }, []);

  const send = useCallback((msg: Message) => {
    void channelRef.current?.send({ type: 'broadcast', event: 'ludo', payload: msg });
  }, []);

  useEffect(() => {
    if (!enabled || !roomId) return;
    const channel = supabase.channel(`ludo:${roomId}`, { config: { broadcast: { self: true } } });
    channelRef.current = channel;
    const hello = () => void channel.send({ type: 'broadcast', event: 'ludo', payload: { kind: 'hello' } });

    channel.on('broadcast', { event: 'ludo' }, ({ payload }) => {
      const msg = payload as Message;
      if (msg.kind !== 'hello') heardAt.current = Date.now();
      if (msg.kind === 'start' || msg.kind === 'state') {
        if (ended.current.has(msg.state.id)) {
          // This phone knows it's over: tell the one that missed that.
          if (msg.kind === 'state' && msg.lead && msg.lead !== me)
            void channel.send({ type: 'broadcast', event: 'ludo', payload: { kind: 'end', gameId: msg.state.id } });
          return;
        }
        // A score from another phone is only believed if it's well-formed.
        const incoming = { ...msg.state, set: cleanScore(msg.state.set, 'ludo') };
        const mine = gameRef.current;
        const lead = msg.kind === 'state' && !!msg.lead && msg.lead === leadOf(inRoomRef.current);
        // The lead phone is the one that missed something: tell it.
        if (msg.kind === 'state' && msg.lead && msg.lead !== me && mine && mine.id === incoming.id && mine.seq > incoming.seq)
          void channel.send({ type: 'broadcast', event: 'ludo', payload: { kind: 'state', state: mine } });
        setGame(msg.kind === 'state' ? agreeWith(mine, incoming, lead) : preferGame(mine, incoming));
      } else if (msg.kind === 'action') {
        const before = gameRef.current;
        const result = receiveAction(before, msg.gameId, msg.action);
        if (result.resync) hello();
        setGame(result.state);
        // Your own move or roll coming back from the room: it was played, or someone on your team got
        // there first (then it slides back and says so).
        if (msg.action.by === me && (msg.action.type === 'roll' || msg.action.type === 'move')) {
          if (guessTimer.current) clearTimeout(guessTimer.current);
          setGuess(null);
          if (!result.resync && result.state === before) {
            setRollingSince(null);
            setFailedAt(Date.now());
          }
        }
      } else if (msg.kind === 'end') {
        ended.current.add(msg.gameId);
        if (gameRef.current?.id === msg.gameId) setGame(null);
      } else if (msg.kind === 'hello' && gameRef.current) {
        // Someone just arrived, or missed a move: tell them where the game is.
        void channel.send({ type: 'broadcast', event: 'ludo', payload: { kind: 'state', state: gameRef.current } });
      }
    });

    let settle: ReturnType<typeof setTimeout> | undefined;
    channel.subscribe((status) => {
      if (status !== 'SUBSCRIBED') return;
      hello();
      settle = setTimeout(() => setReady(true), SETTLE_MS);
    });

    return () => {
      if (settle) clearTimeout(settle);
      channelRef.current = null;
      void supabase.removeChannel(channel);
      setGame(null);
      setReady(false);
    };
  }, [enabled, roomId, me, setGame]);

  // A new turn, roll or move: the countdown starts again.
  const gameId = game?.id;
  const seq = game?.seq;
  useEffect(() => {
    turnSinceRef.current = Date.now();
    setTurnSince(turnSinceRef.current);
  }, [gameId, seq]);

  // Every second. Everyone keeps count, and one phone (the first by id of the people here) acts, so
  // things are only sent once: it plays a turn that took too long, takes out people whose seat's time
  // has run out, and checks that all phones agree when it's quiet.
  useEffect(() => {
    if (!enabled || !gameId) return;
    const goneSince = new Map<string, number>();
    let last = Date.now();
    let checkedAt = 0;
    const timer = setInterval(() => {
      const g = gameRef.current;
      const now = Date.now();
      const passed = now - last;
      last = now;
      if (!g || !steadyRef.current) return;
      const here = inRoomRef.current;
      for (const id of here) goneSince.delete(id);
      for (const id of absentPlayers(g, here)) if (!goneSince.has(id)) goneSince.set(id, now);
      if (!liveRef.current) {
        turnSinceRef.current += passed;
        setTurnSince(turnSinceRef.current);
      }
      if (leadOf(here) !== me) return;
      if (!g.winner) {
        for (const [id, since] of goneSince) {
          if (now - since < SEAT_KEPT_MS) continue;
          goneSince.delete(id);
          send({ kind: 'action', gameId: g.id, action: { type: 'leave', by: id, seq: g.seq } });
        }
        if (liveRef.current && now - turnSinceRef.current >= (g.auto ? AUTO_STEP_MS : TURN_SECONDS * 1000)) {
          turnSinceRef.current = now;
          send({ kind: 'action', gameId: g.id, action: { type: 'auto', by: me, value: 1 + Math.floor(Math.random() * 6), seq: g.seq } });
          return;
        }
      }
      const quiet = now - heardAt.current;
      if (quiet >= (checkedAt > 0 && heardAt.current <= checkedAt + 1000 ? CHECK_AGAIN_MS : CHECK_AFTER_MS)) {
        checkedAt = now;
        send({ kind: 'state', state: g, lead: me });
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [enabled, gameId, me, send]);

  const start = useCallback(
    (players: string[], keep: Parameters<typeof newGame>[4] = {}) => {
      const g = gameRef.current;
      // Never replace a game that's still being played.
      if (g && !g.winner) return;
      send({ kind: 'start', state: newGame(players, me, Math.random, undefined, keep) });
    },
    [send, me],
  );

  const roll = useCallback(() => {
    const g = gameRef.current;
    if (!g) return;
    setRollingSince(Date.now());
    waitForAnswer();
    send({ kind: 'action', gameId: g.id, action: { type: 'roll', by: me, value: 1 + Math.floor(Math.random() * 6), seq: g.seq } });
  }, [send, me, waitForAnswer]);

  const move = useCallback(
    (token: number) => {
      const g = gameRef.current;
      if (!g) return;
      const action: LudoAction = { type: 'move', by: me, token, seq: g.seq };
      const next = apply(g, action);
      if (next !== g) setGuess(next);
      waitForAnswer();
      send({ kind: 'action', gameId: g.id, action });
    },
    [send, me, waitForAnswer],
  );
  // The roll's answer arrived (or the game moved on): the dice can settle.
  const rolled = useCallback(() => setRollingSince(null), []);

  const leaveGame = useCallback(() => {
    const g = gameRef.current;
    if (!g) return;
    send({ kind: 'action', gameId: g.id, action: { type: 'leave', by: me, seq: g.seq } });
  }, [send, me]);

  // Watching, or left earlier: a seat on the smaller team.
  const joinGame = useCallback(() => {
    const g = gameRef.current;
    if (!g) return;
    send({ kind: 'action', gameId: g.id, action: { type: 'join', by: me, seq: g.seq } });
  }, [send, me]);

  const endGame = useCallback(() => {
    const g = gameRef.current;
    if (!g) return;
    ended.current.add(g.id);
    setGame(null);
    send({ kind: 'end', gameId: g.id });
  }, [send, setGame]);

  const shown = guess && game && guess.id === game.id && guess.seq > game.seq ? guess : game;
  return { game: shown, ready, start, roll, move, leaveGame, joinGame, endGame, turnSince, pending: !!guess, rollingSince, rolled, failedAt };
}
