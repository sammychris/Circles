import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, AppState, Linking, Platform, Pressable, ScrollView, Share, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AlertTriangle, ChevronDown, ChevronUp, Dice5, MoreHorizontal, Flag, Hand, Hash, Heart, Mic, MicOff, SquarePlus, LogOut, MessageCircle, Shield, X } from 'lucide-react-native';
import { Avatar } from '../components/Avatar';
import { BlockSheet } from '../components/BlockSheet';
import { InviteSheet } from '../components/InviteSheet';
import { setInRoom } from '../lib/reminders';
import { Button } from '../components/Button';
import { ChatSheet } from '../components/ChatSheet';
import { PrivateChatSheet } from '../components/PrivateChatSheet';
import { Chip } from '../components/Chip';
import { CountdownRing } from '../components/CountdownRing';
import { HelpModal } from '../components/HelpModal';
import { MicControl, type MicState } from '../components/MicControl';
import { MicAskSheet, MicBlockedSheet } from '../components/MicSheets';
import { MiniProfileSheet, type SheetPerson } from '../components/MiniProfileSheet';
import { ReportSheet } from '../components/ReportSheet';
import { RoomCircle } from '../components/RoomCircle';
import { Sheet } from '../components/Sheet';
import { RoomRulesSheet } from '../components/RoomRulesSheet';
import { Text } from '../components/Text';
import { Notice, type NoticeAction } from '../components/Notice';
import { LeaveSheet, type LeaveAsk } from '../components/support/LeaveSheets';
import { Toast } from '../components/Toast';
import { BASE, MIN_PLAYERS as LUDO_MIN, teamOf } from '../games/ludo/engine';
import { BackFromGame, GameModeProvider, GameStage, type GameModeEnv } from '../games/mode/GameMode';
import { GAME_TITLE } from '../games/mode/howToPlay';
import { TableAction } from '../components/TableAction';
import { LudoTable } from '../games/ludo/LudoTable';
import { useLudo } from '../games/ludo/useLudo';
import { ImpostorTable } from '../games/impostor/ImpostorTable';
import { MIN_PLAYERS as IMPOSTOR_MIN, ROUNDS_PER_GAME } from '../games/impostor/logic';
import { useImpostor } from '../games/impostor/useImpostor';
import { NoteSheet, QuizSheet, TurnsSheet, VideoSheet, WordsSheet } from '../components/table/ComposeSheets';
import { WordsBody } from '../components/table/WordsBody';
import { DraughtsBody } from '../games/draughts/DraughtsBody';
import { ChessBody } from '../games/chess/ChessBody';
import { WhotBody } from '../games/whot/WhotBody';
import { MafiaBody } from '../games/mafia/MafiaBody';
import { NIGHT_SECONDS, type MafiaPublic, type MafiaSecret } from '../games/mafia/engine';
import type { WhotPublic } from '../games/whot/engine';
import type { ChessGame } from '../games/chess/engine';
import type { DraughtsGame } from '../games/draughts/engine';
import { GAME_IDS, type GameId, type Side } from '../games/tableGame';
import { SCORED_GAMES, firstSide, newScore, replayPlan, type ScoreGame } from '../games/score';
import { ScoreSheet } from '../games/mode/ScoreSheet';
import { GAMES } from '../games/registry';
import { AppealSheet, HandsSheet, HostActionsSheet, REMOVAL_REASONS, RemoveSheet } from '../components/host/HostSheets';
import { utf8Decode, utf8Encode } from '../rooms/chat';
import type { PrivatePerson } from '../lib/privateChat';
import { useRoomPrivates } from '../lib/useRoomPrivates';
import { appealRemoval, endSession, endSupportRoom, hostAction, listSupportRooms, sendInvitations, syncSession, tellLeft, type RemovalReason } from '../rooms/api';
import { submitReport } from '../lib/safety';
import { within, type Danger, type DangerPerson } from '../lib/danger';
import { QuizBody } from '../components/table/QuizBody';
import { TurnsBody } from '../components/table/TurnsBody';
import { PutOnTableSheet, type TableChoice } from '../components/table/PutOnTableSheet';
import { NoteBody, SeatRow, TableCard, TableOptionsSheet } from '../components/table/TableCard';
import { PhotosBody } from '../components/table/PhotosBody';
import { ScreenBody } from '../components/table/ScreenBody';
import { WatchBody } from '../components/table/WatchBody';
import { pickAndUploadPhotos } from '../table/photos';
import { describeItem, findLink } from '../table/model';
import { finished, useTable, type NewTableItem } from '../table/useTable';
import { PHOTO_URL_START, WEB_URL } from '../config';
import { roomLink } from '../lib/links';
import { myConnections, mySavedIds, savePerson, unsavePerson } from '../lib/people';
import { listBlocked, type Blocked } from '../lib/safety';
import type { RoomInfo, RoomRequest } from '../rooms/api';
import { askFirst } from '../lib/ask';
import { leadOf } from '../table/handover';
import type { Person } from '../voice/useVoiceRoom';
import { MOOD_STYLE } from '../rooms/moods';
import { levelLabel } from '../rooms/learn';
import { topicLabel } from '../rooms/start';
import { clockWords } from '../lib/when';
import { nightlyOn } from '../rooms/nightly';
import { canTalk, clock, roomPhase, secondsLeft } from '../rooms/phase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { HostCardSheet, RequestSheet } from '../components/support/HostCardSheet';
import { addSessionTime, askWords, hostCard, hostName, myRequest, requestOneOnOne, type HostCard } from '../support/api';
import { useSession } from '../support/useSession';
import { micPermissionGranted, requestMicPermission } from '../voice/foregroundService';
import { useVoiceRoom, type RoomSummary } from '../voice/useVoiceRoom';
import { border, gameMode, motion, opacity, radius, rules, size, space, useColors } from '../theme';

export type Me = { id: string; nickname: string };

// The longest that leaving a room waits to hand a game on.
const GOODBYE_MS = 800;
const SENT_MS = 200;

// The web "keep this tab open" note has been shown in this visit.
let tabNoteShown = false;

type Props = {
  me: Me;
  request: RoomRequest;
  // Called after leaving. No summary means the person never got into a room.
  onLeft: (summary: RoomSummary | null, straightHome?: boolean) => void;
  // Danger was pressed: the app opens the danger page over everything, and it stays when you leave.
  onDanger: (danger: Danger) => void;
  onMove: (request: RoomRequest) => void;
  // Minimised: a small bar above the tabs while you browse; voice stays on.
  minimised: boolean;
  onMinimise: () => void;
  onExpand: () => void;
  // Whether ⌄ and Android's back can minimise right now (only while connected).
  onCanMinimise: (can: boolean) => void;
  // In a room right now: told once in, and every minute while there.
  onHere: (room: RoomInfo) => void;
};

export function RoomScreen({ me, request, onLeft, onDanger, onMove, minimised, onMinimise, onExpand, onCanMinimise, onHere }: Props) {
  const colors = useColors();
  const voice = useVoiceRoom();
  const { status, room, people } = voice;
  // Invitation alerts stay quiet while you're here.
  useEffect(() => {
    setInRoom(true);
    return () => setInRoom(false);
  }, []);
  const [micAllowed, setMicAllowed] = useState(false);
  const [micDenied, setMicDenied] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  // What the person has to know or act on stays on the page until they close it (or it's no longer true).
  const [notices, setNotices] = useState<{ id: string; text: string; line?: string; actions?: NoticeAction[] }[]>([]);
  const tell = useCallback((id: string, text: string, line?: string, actions?: NoticeAction[]) => {
    setNotices((list) => [...list.filter((n) => n.id !== id), { id, text, line, actions }].slice(-3));
  }, []);
  const untell = useCallback((id: string) => setNotices((list) => (list.some((n) => n.id === id) ? list.filter((n) => n.id !== id) : list)), []);
  const [profile, setProfile] = useState<SheetPerson | null>(null);
  const [toBlock, setToBlock] = useState<Blocked | null>(null);
  const [afterBlock, setAfterBlock] = useState<Blocked | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpByHost, setHelpByHost] = useState(false);
  const onOpenHelp = useCallback(() => {
    setHelpByHost(false);
    setHelpOpen(true);
  }, []);
  const clearToast = useCallback(() => setToast(null), []);
  // Web only, shown once: browsers may cut the sound when the screen locks (link-first.md › The room).
  const [tabNoteOpen, setTabNoteOpen] = useState(Platform.OS === 'web' && !tabNoteShown);
  const [reportPerson, setReportPerson] = useState<SheetPerson | null>(null);
  // The report is about a private chat: its messages go along instead of what's on the table.
  const [reportPrivateOf, setReportPrivateOf] = useState<{ messageId: string | null } | null>(null);
  // Closed, however it was closed: the next report starts as an ordinary one.
  useEffect(() => {
    if (!reportOpen) setReportPrivateOf(null);
  }, [reportOpen]);
  // People who saved you back: friends, not a secret any more.
  const [friends, setFriends] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [blockedIds, setBlockedIds] = useState<Set<string>>(new Set());
  const [chatOpen, setChatOpen] = useState(false);
  const [chatReadAt, setChatReadAt] = useState(0);
  const [everLive, setEverLive] = useState(false);
  const [countdownFrom, setCountdownFrom] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const started = useRef(false);
  const left = useRef(false);
  const lastPhase = useRef<ReturnType<typeof roomPhase> | null>(null);

  const connected = status === 'connected' || status === 'reconnecting';
  const isSupport = room?.door === 'support';
  const others = people.filter((p) => !p.isMe);
  const hostPresent = people.some((p) => p.isHost);
  // While reconnecting, keep the room as it was: a short blip shouldn't start a countdown or mute anyone.
  const oneOnOne = !!room?.oneOnOne;
  // In the nightly hour people keep coming in, so someone left alone waits: the room isn't closed on them.
  const nightlyAt = useMemo(() => (room?.nightlyAt ? new Date(room.nightlyAt) : null), [room?.nightlyAt]);
  const [, hourOver] = useState(0);
  const moreComing = !!nightlyAt && nightlyOn(nightlyAt);
  useEffect(() => {
    if (!nightlyAt || !moreComing) return;
    const timer = setInterval(() => hourOver((n) => n + 1), 15_000);
    return () => clearInterval(timer);
  }, [nightlyAt, moreComing]);
  const freshPhase = status === 'connected' ? roomPhase({ count: people.length, everLive, isSupport, hostPresent, oneOnOne, moreComing }) : null;
  if (freshPhase) lastPhase.current = freshPhase;
  const phase = status === 'reconnecting' ? lastPhase.current : freshPhase;
  // Talking, chat and the table are on: the room is live, or a support room finishing without its host.
  const open = canTalk(phase);
  // The room had already started when this person came in (a support room, or coming back into one).
  const startedBefore = !!room?.started;
  useEffect(() => {
    if (startedBefore) setEverLive(true);
  }, [startedBefore]);
  const micLive = connected && people.some((p) => p.isMe && !p.isMuted);
  const handUpNow = connected && people.some((p) => p.isMe && p.handUp);
  // What the person just asked for, shown straight away while the server catches up.
  const [handWanted, setHandWanted] = useState<boolean | null>(null);
  const handBusy = useRef(false);
  const handUp = handWanted ?? handUpNow;
  useEffect(() => {
    if (handWanted !== null && handWanted === handUpNow) setHandWanted(null);
  }, [handWanted, handUpNow]);
  // Games only ever in play rooms, never in support rooms (CLAUDE.md, Never list).
  const isPlay = room?.door === 'play';
  const ludo = useLudo(room?.id ?? null, me.id, connected && isPlay, people.map((p) => p.id), status === 'connected', open);
  const impostor = useImpostor(room?.id ?? null, me.id, connected && isPlay, status === 'connected' ? people.map((p) => p.id) : []);
  // The Table: one shared thing in the middle of the room (activities.md).
  const tableItem = useTable(
    voice.publishData,
    voice.onData,
    me,
    room?.door ?? null,
    connected,
    people,
    PHOTO_URL_START,
    voice.reconnects,
    status === 'connected',
    open,
  );
  useEffect(() => {
    if (!connected || !room) return;
    onHere(room);
    const timer = setInterval(() => onHere(room), 60_000);
    return () => clearInterval(timer);
  }, [connected, room, onHere]);
  const [putOpen, setPutOpen] = useState(false);
  const [compose, setCompose] = useState<'note' | 'video' | 'turns' | 'quiz' | 'words' | null>(null);
  const [tableOptionsOpen, setTableOptionsOpen] = useState(false);
  const [photosBusy, setPhotosBusy] = useState(false);
  // What was on the table when the report was opened, kept even if it comes off while they write.
  const [reportEvidence, setReportEvidence] = useState<string | null>(null);
  useEffect(() => {
    if (reportOpen) setReportEvidence(tableItem.item ? describeItem(tableItem.item) : null);
    // Only at the moment the report opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportOpen]);
  const [wordHidden, setWordHidden] = useState(false);
  // A new round starts with the word showing.
  const impostorRoundId = impostor.round?.roundId;
  useEffect(() => setWordHidden(false), [impostorRoundId]);
  useEffect(() => {
    if (impostor.failedAt) setToast("The round didn't start. Check that you're online and try again.");
  }, [impostor.failedAt]);

  // --- joining: explain the microphone first, then join ---
  const startJoin = useCallback(() => {
    void voice.join(request);
  }, [voice, request]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void micPermissionGranted().then((granted) => {
      setMicAllowed(granted);
      if (granted) startJoin();
      else setAskOpen(true);
    });
  }, [startJoin]);

  // Blocked people are silenced; saved people show as saved.
  useEffect(() => {
    void listBlocked()
      .then((list) => {
        voice.setSilencedList(list.map((b) => b.id));
        setBlockedIds(new Set(list.map((b) => b.id)));
      })
      .catch(() => {});
    void myConnections()
      .then((list) => setFriends(new Set(list.map((f) => f.id))))
      .catch(() => {});
    void mySavedIds()
      .then(setSaved)
      .catch(() => {});
    // Once per room.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Coming back from the phone's settings: pick up a newly allowed microphone.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active') return;
      void micPermissionGranted().then((granted) => {
        if (granted && !micAllowed) {
          setMicAllowed(true);
          setMicDenied(false);
          setToast('Microphone ready');
          if (connected) void voice.startBackground();
        }
      });
    });
    return () => sub.remove();
  }, [micAllowed, connected, voice]);

  // --- room rules: 2 people to talk (3 in support rooms); a countdown when a live room drops below ---
  useEffect(() => {
    if (phase === 'live') setEverLive(true);
    // Mics are paused whenever the room isn't live.
    if (phase && !canTalk(phase) && micLive) void voice.setMic(false);
  }, [phase, micLive, voice.setMic]);
  // Counting down to the room closing: one person left, or a support room finishing without its host. A
  // one-on-one never closes this way: its clock stops, and the other person can come back.
  const waitingFor = phase === 'finishing' || (phase === 'countdown' && !oneOnOne) ? phase : null;
  useEffect(() => {
    setNow(Date.now());
    setCountdownFrom(waitingFor ? Date.now() : null);
  }, [waitingFor]);

  useEffect(() => {
    if (countdownFrom === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [countdownFrom]);

  // Only ever leaves once, however many things ask at the same moment (Leave, the countdown ending).
  // Hands on a game this phone runs, without ever holding you in the room.
  const { sayGoodbye } = tableItem;
  const { publishData } = voice;
  const goodbye = useCallback(
    () =>
      Promise.race([
        // "bye" tells the others this person chose to go, so nobody thinks their call dropped.
        Promise.all([sayGoodbye().catch(() => {}), publishData('presence', utf8Encode(JSON.stringify({ k: 'bye' })))]).then(
          // A moment for it to go out before the line closes.
          () => new Promise<void>((done) => setTimeout(done, SENT_MS)),
        ),
        new Promise<void>((done) => setTimeout(done, GOODBYE_MS)),
      ]),
    [sayGoodbye, publishData],
  );
  const leaveRoom = useCallback(async () => {
    if (left.current) return;
    left.current = true;
    setCountdownFrom(null);
    ludo.leaveGame();
    impostor.leaveGame();
    await goodbye();
    const summary = (await voice.leave()) ?? voice.lastSummary;
    // The server counts who is still there: an empty room's invitations come down, and a one-on-one's
    // clock stops for whoever steps out.
    if (summary && summary.room.oneOnOne) void syncSession(summary.room.id).catch(() => {});
    else if (summary && summary.room.door !== 'support') void tellLeft(summary.room.id).catch(() => {});
    onLeft(summary);
  }, [voice, onLeft, ludo, goodbye]);
  // Closed for everyone (a host ended it, or a one-on-one is over): on to the page after the room.
  useEffect(() => {
    if (status !== 'closed' || left.current) return;
    left.current = true;
    onLeft(voice.lastSummary);
  }, [status, voice.lastSummary, onLeft]);
  // A one-on-one's clock, kept by the room server (src/support/useSession.ts).
  const { session, sync: syncClock } = useSession(
    oneOnOne && room ? room.id : null,
    room?.endsAt ?? null,
    people.length,
    status === 'connected',
    () => void leaveRoom(),
  );

  const countdown =
    countdownFrom === null ? null : secondsLeft(countdownFrom, now, phase === 'finishing' ? rules.supportFinishSeconds : rules.roomDropWaitSeconds);
  useEffect(() => {
    if (countdown === 0) void leaveRoom();
  }, [countdown, leaveRoom]);

  const moveToAnotherRoom = useCallback(async (game?: Extract<RoomRequest, { kind: 'match' }>['game']) => {
    if (!room || left.current) return;
    // Support rooms: only when there is another one to go to, so nobody ends up outside, alone.
    if (room.door === 'support') {
      const elsewhere = await listSupportRooms().catch(() => []);
      if (!elsewhere.some((r) => r.id !== room.id && r.here < r.capacity)) {
        tell('nowhere', 'No other support room is open right now', "You're still here, and you can stay as long as you like.");
        return;
      }
    }
    if (left.current) return;
    left.current = true;
    setCountdownFrom(null);
    ludo.leaveGame();
    impostor.leaveGame();
    await goodbye();
    await voice.leave();
    onMove({
      kind: 'match',
      door: room.door,
      mood: room.mood,
      excludeRoomId: room.id,
      ...(game ? { game } : {}),
      ...(room.door === 'learn' && room.language && room.level ? { language: room.language, level: room.level } : {}),
    });
  }, [room, voice, onMove, ludo, goodbye, tell]);

  // --- mic ---
  const onAllow = useCallback(async () => {
    setAskOpen(false);
    const granted = await requestMicPermission();
    setMicAllowed(granted);
    setMicDenied(!granted);
    startJoin();
  }, [startJoin]);

  const onListen = useCallback(() => {
    setAskOpen(false);
    startJoin();
  }, [startJoin]);

  const onMicPress = useCallback(async () => {
    if (!micAllowed) {
      const granted = await requestMicPermission();
      setMicAllowed(granted);
      setMicDenied(!granted);
      if (!granted) {
        setBlockedOpen(true);
        return;
      }
      await voice.startBackground();
    }
    const ok = await voice.setMic(!micLive);
    if (!ok) setBlockedOpen(true);
  }, [micAllowed, micLive, voice]);

  // Mafia's night: everyone's mic is paused, at most 20 seconds, and the screen says why (activities.md ›
  // pausesMics). It never mutes anyone outside the night. Each phone lifts the pause on its own clock
  // a moment after the night should end, even if the narrator's phone goes quiet.
  const mafiaG =
    tableItem.item?.kind === 'game' && tableItem.item.game === 'mafia' ? (tableItem.state.g as MafiaPublic | undefined) : undefined;
  const nightKey = mafiaG?.phase === 'night' && tableItem.item ? `${tableItem.item.id}-${mafiaG.round}` : null;
  const [nightOver, setNightOver] = useState<string | null>(null);
  useEffect(() => {
    if (!nightKey || !mafiaG) return;
    const ms = Math.min(Math.max(0, mafiaG.endsAt - mafiaG.sentAt), NIGHT_SECONDS * 1000) + 2000;
    const timer = setTimeout(() => setNightOver(nightKey), ms);
    return () => clearTimeout(timer);
    // Worked out once per night, from the first message about it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nightKey]);
  const mafiaNight = !!nightKey && nightOver !== nightKey;
  // Out in Mafia: your mic goes off, so you don't give the game away by accident. It's never locked: a
  // game result doesn't mute a real person (CLAUDE.md, Never list). Switching it on asks first, once a game.
  const mafiaOut =
    !!mafiaG && mafiaG.phase !== 'over' && mafiaG.out.includes(me.id) && tableItem.item ? tableItem.item.id : null;
  const [talkAnyway, setTalkAnyway] = useState<string | null>(null);
  const quietFor = useRef<string | null>(null);
  useEffect(() => {
    if (mafiaOut && quietFor.current !== mafiaOut) {
      quietFor.current = mafiaOut;
      if (micLive) void voice.setMic(false);
      tell('mic', "You're out, so your mic is off", 'Listen in until the game ends.');
    } else if (!mafiaOut && quietFor.current) {
      quietFor.current = null;
      tell('mic', 'The game is over', 'Tap the mic to talk.');
    }
  }, [mafiaOut, micLive, voice.setMic, tell]);
  const micState: MicState =
    status === 'reconnecting'
      ? 'away'
      : (phase && !open) || mafiaNight
      ? 'paused'
      : !micAllowed
        ? micDenied
          ? 'blocked'
          : 'notAllowed'
        : micLive
          ? 'live'
          : 'muted';
  const pausedReason = mafiaNight
    ? 'Night: the Mafia is choosing'
    : oneOnOne
      ? "You can talk when you're both here"
      : isSupport && !hostPresent
        ? 'Waiting for a host'
        : isSupport && phase === 'waiting'
          ? 'You can talk when three people are here'
          : 'You can talk once someone joins';
  // Paused isn't a dead button: tapping it says why.
  const micPress = () => {
    if (micState === 'away') setToast("Your connection dropped. Your mic is back as soon as you are.");
    else if (micState === 'paused') setToast(`Mic paused. ${pausedReason}.`);
    else if (mafiaOut && !micLive && talkAnyway !== mafiaOut) {
      askFirst(
        "You're out of this game",
        'Talking now could give away who the Mafia is. Talk anyway?',
        'Talk',
        () => {
          setTalkAnyway(mafiaOut);
          void onMicPress();
        },
        'Stay quiet',
      );
    } else void onMicPress();
  };
  // People whose mic the night paused are told when they can talk again.
  const pausedByNight = useRef(false);
  useEffect(() => {
    if (mafiaNight && micLive) {
      pausedByNight.current = true;
      void voice.setMic(false);
    }
    if (!mafiaNight && pausedByNight.current) {
      pausedByNight.current = false;
      if (!mafiaOut) tell('mic', 'Night is over', 'Tap the mic to talk.');
    }
  }, [mafiaNight, mafiaOut, micLive, voice.setMic, tell]);
  // The time is up after all: the note about more time is out of date.
  const timeUp = !!session && !session.danger && session.left <= 0;
  useEffect(() => {
    if (timeUp) untell('time');
  }, [timeUp, untell]);
  // Talking already: "You can talk now" has done its job.
  useEffect(() => {
    if (micLive) untell('mic');
  }, [micLive, untell]);

  const micNow = useRef(onMicPress);
  micNow.current = micLive ? async () => {} : onMicPress;

  // --- people: save, block, report ---
  const toggleSave = useCallback(
    async (person: SheetPerson) => {
      const wasSaved = saved.has(person.id);
      setSaved((s) => {
        const next = new Set(s);
        if (wasSaved) next.delete(person.id);
        else next.add(person.id);
        return next;
      });
      try {
        if (wasSaved) {
          await unsavePerson(me.id, person.id);
          setFriends((s) => new Set([...s].filter((id) => id !== person.id)));
        } else {
          await savePerson(me.id, person);
          // They had saved you already: now you both know.
          const list = await myConnections().catch(() => []);
          setFriends(new Set(list.map((f) => f.id)));
          if (list.some((f) => f.id === person.id)) {
            tell('friends', `You and ${person.nickname} are friends now`, "You'll find each other in People.");
            void publishData('presence', utf8Encode(JSON.stringify({ k: 'friends' })), [person.id]);
          } else setToast(`Saved. Only if ${person.nickname} saves you too do you both find out.`);
        }
      } catch {
        setSaved((s) => {
          const next = new Set(s);
          if (wasSaved) next.add(person.id);
          else next.delete(person.id);
          return next;
        });
        setToast("That didn't save. Check your connection.");
      }
    },
    [saved, me.id, tell, publishData],
  );

  // You stop hearing and reading them at once.
  const hush = useCallback(
    (person: Blocked) => {
      voice.silence(person.id);
      tableItem.dismissFrom(person.id);
      setBlockedIds((s) => new Set(s).add(person.id));
      setSaved((s) => {
        const next = new Set(s);
        next.delete(person.id);
        return next;
      });
    },
    [voice, tableItem.dismissFrom],
  );

  const onBlocked = useCallback(
    (person: Blocked) => {
      hush(person);
      setToBlock(null);
      setProfile(null);
      void unsavePerson(me.id, person.id).catch(() => {});
      setToast(`${person.nickname} is blocked. Undo in Me, Blocked people.`);
      if (people.some((p) => p.id === person.id)) setAfterBlock(person);
    },
    [hush, me.id, people],
  );

  useEffect(() => {
    if (connected && tabNoteOpen) tabNoteShown = true;
  }, [connected, tabNoteOpen]);

  // --- raise hand: it comes down by itself once you start talking ---
  useEffect(() => {
    if (micLive && handUpNow && !handBusy.current) {
      handBusy.current = true;
      setToast("Your hand is down, because you're talking now.");
      void voice.setHand(false).finally(() => {
        handBusy.current = false;
      });
    }
  }, [micLive, handUpNow, voice.setHand]);

  const toggleHand = useCallback(async () => {
    if (handBusy.current) return;
    handBusy.current = true;
    const want = !handUp;
    setHandWanted(want);
    const ok = await voice.setHand(want);
    handBusy.current = false;
    if (!ok) {
      setHandWanted(null);
      setToast("That didn't work. Try again in a moment.");
    } else if (want) setToast('Hand up. Everyone can see it on your seat.');
  }, [voice.setHand, handUp]);

  // Games draw their own seats without hands, so a hand comes down when a game or round starts.
  const gameKey = `${ludo.game?.id ?? ''}:${impostor.round?.roundId ?? ''}`;
  useEffect(() => {
    if (gameKey !== ':' && handUpNow && !handBusy.current) {
      handBusy.current = true;
      setToast('Hands come down while a game is on.');
      void voice.setHand(false).finally(() => {
        handBusy.current = false;
      });
    }
    // Only when a game or round starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameKey]);

  // --- chat: messages from blocked people are never shown ---
  const chat = voice.messages.filter((m) => !blockedIds.has(m.from));
  const lastChatAt = chat.length > 0 ? chat[chat.length - 1].at : 0;
  useEffect(() => {
    if (chatOpen) setChatReadAt(lastChatAt);
  }, [chatOpen, lastChatAt]);
  // --- private messages: with anyone in the room, while you're both in it (private-messages.md) ---
  const { ready: privatesReady, chats: privateChats, refresh: lookPrivates } = useRoomPrivates(others.filter((p) => !blockedIds.has(p.id)).map((p) => p.id), connected);
  const [privateWith, setPrivateWith] = useState<PrivatePerson | null>(null);
  const openPrivate = useCallback(
    (p: PrivatePerson) => {
      setPrivateWith({ id: p.id, nickname: p.nickname });
      untell(`private-${p.id}`);
    },
    [untell],
  );
  const privateUnread = privateChats.reduce((n, c) => n + (c.person.id === privateWith?.id ? 0 : c.unread), 0);
  const unread = (chatOpen ? 0 : chat.filter((m) => !m.mine && m.at > chatReadAt).length) + privateUnread;
  // Someone wrote just to you: said once for each new one, and gone again when it's read.
  const toldPrivate = useRef(new Map<string, number>());
  useEffect(() => {
    for (const c of privateChats) {
      const at = c.lastAt.getTime();
      if (c.unread === 0 || c.person.id === privateWith?.id) {
        toldPrivate.current.set(c.person.id, at);
        untell(`private-${c.person.id}`);
      } else if (!c.lastMine && (toldPrivate.current.get(c.person.id) ?? 0) < at) {
        toldPrivate.current.set(c.person.id, at);
        tell(`private-${c.person.id}`, `${c.person.nickname} wrote to you`, 'Only the two of you see it.', [{ label: 'Read it', onPress: () => openPrivate(c.person) }]);
      }
    }
  }, [privateChats, privateWith, tell, untell, openPrivate]);
  // Chat opens with the mics (two people). In a support room it opens as soon as a trained host is there
  // with you, so the wait for a third person isn't silent; talking still waits for three.
  const chatPaused =
    open || (isSupport && hostPresent && others.length > 0)
      ? null
      : oneOnOne
        ? "Chat opens when you're both here."
        : isSupport
          ? 'Chat opens when a trained host is here.'
          : 'Chat opens when someone joins.';
  // Tapping a name in chat opens their profile; closing it goes back to the chat.
  const [profileFromChat, setProfileFromChat] = useState(false);

  // --- who went, and how ---
  // "bye" (goodbye, above) means they chose to go; without it their phone or network dropped. The two are
  // told apart so nobody left alone wonders what they said wrong.
  const byes = useRef(new Set<string>());
  const [gone, setGone] = useState<{ id: string; nickname: string; isHost: boolean; how: 'left' | 'lost' }[]>([]);
  const wereHere = useRef(new Map<string, Person>());
  const { onData } = voice;
  const lookPrivatesNow = useRef(() => {});
  lookPrivatesNow.current = () => void lookPrivates();
  useEffect(
    () =>
      onData('presence', (payload, from) => {
        try {
          const msg = JSON.parse(utf8Decode(payload)) as { k?: string; game?: string };
          if (msg.k === 'bye') byes.current.add(from.id);
          // They saved you back. Believed only once your own list says so.
          else if (msg.k === 'private') lookPrivatesNow.current();
          else if (msg.k === 'friends')
            void myConnections().then((list) => {
              setFriends(new Set(list.map((f) => f.id)));
              if (list.some((f) => f.id === from.id)) tell('friends', `You and ${from.nickname} are friends now`, "You'll find each other in People.");
            }, () => {});
          // Someone ended the game for everyone, or is choosing how to play one: said, not silent.
          else if (msg.k === 'gameover' && typeof msg.game === 'string') setToast(`${from.nickname} ended the game.`);
          else if (msg.k === 'choosing') {
            wantedGame.current = undefined;
            if (typeof msg.game === 'string') setToast(`${from.nickname} is starting ${msg.game.slice(0, 40)}.`);
            setScoreAsk((mine) => (mine && me.id < from.id ? mine : null));
          }
        } catch {
          // Not ours.
        }
      }),
    [onData, tell, me.id],
  );
  useEffect(() => {
    if (status !== 'connected') return;
    const now = new Map(people.filter((p) => !p.isMe).map((p) => [p.id, p]));
    const went = [...wereHere.current.values()].filter((p) => !now.has(p.id));
    wereHere.current = now;
    if (went.length > 0 || gone.some((g) => now.has(g.id)))
      setGone((list) => [
        ...list.filter((g) => !now.has(g.id) && !went.some((p) => p.id === g.id)),
        ...went.map((p) => ({ id: p.id, nickname: p.nickname, isHost: p.isHost, how: byes.current.has(p.id) ? ('left' as const) : ('lost' as const) })),
      ]);
    // Said in passing, so nobody talks to an empty seat. In a one-on-one the page itself says it.
    if (!room?.oneOnOne) {
      const back = gone.find((g) => now.has(g.id));
      if (went.length === 1) setToast(byes.current.has(went[0].id) ? `${went[0].nickname} left.` : `${went[0].nickname} lost connection.`);
      else if (went.length > 1) setToast(`${went.length} people left.`);
      else if (back) setToast(`${back.nickname} is back.`);
    }
    now.forEach((_, id) => byes.current.delete(id));
  }, [people, status, gone, room?.oneOnOne]);
  const goneLast = gone[gone.length - 1] ?? null;
  const goneHost = [...gone].reverse().find((g) => g.isHost) ?? null;

  // --- what to show ---
  const { quality } = voice.numbers;
  const mood = room?.mood ? MOOD_STYLE[room.mood] : null;
  const topic = topicLabel(room?.topic) ?? (room?.door === 'learn' ? levelLabel(room.level) : null);
  // During Find the Impostor the header shows the game and the round (docs/screens/12).
  const impostorOn = connected && room?.door === 'play' && phase === 'live' && !ludo.game && !!impostor.round;
  // Matched game rooms are all called "Let's play" (the door's name), so say which game instead.
  const gameName =
    tableItem.item?.kind === 'game' ? GAMES[tableItem.item.game]?.name : ludo.game ? 'Ludo' : wantedGameName(request);
  const title = impostorOn
    ? 'Find the Impostor'
    : room?.door === 'play' && room.title === "Let's play"
      ? gameName
        ? `${gameName} room`
        : 'Game room'
      : room?.title ?? (status === 'connecting' ? 'Finding your room' : 'Circles');

  let message: { title: string; body: string } | null = null;
  if (status === 'noHost') {
    message = {
      title: 'No host is on right now',
      body: 'Support rooms always have a trained host, and none is online at the moment. You can get help straight away, or come back a little later.',
    };
  } else if (status === 'full') {
    // Said the same way whether it's full or someone in it is blocked, so nobody learns of a block.
    message = { title: "You can't get into that room right now", body: 'There may be no seat left. Another room is a tap away.' };
  } else if (status === 'tooMany') {
    message = { title: "You've started a few rooms already", body: 'Try again in a while, or join a room that’s open now.' };
  } else if (status === 'badTitle') {
    message = { title: 'That name can’t be used', body: 'Go back and pick another name. Room names can’t have phone numbers or links, or look like the Circles team or a support room.' };
  } else if (status === 'ended') {
    message = { title: 'This room has ended', body: 'Everyone has gone home. There are other rooms open now.' };
  } else if (status === 'notYet') {
    message = { title: "This room isn't open yet", body: 'It opens 5 minutes before it starts. Try again then.' };
  } else if (status === 'paused') {
    message = { title: 'Your account is paused', body: 'You can’t join rooms right now.' };
  } else if (status === 'error') {
    message = { title: "We couldn't get you into a room", body: "Check that you're online, then try again." };
  } else if (status === 'dropped') {
    message = oneOnOne
      ? { title: 'Your connection dropped', body: 'Your session is still open. Your time is kept while you get back.' }
      : { title: 'You were disconnected', body: 'Your connection dropped. You can join again.' };
  } else if (phase === 'waiting' && oneOnOne) {
    message = { title: 'Your one-on-one', body: "It starts when you're both here, and so does the time. Only the two of you can come in." };
  } else if (phase === 'countdown' && oneOnOne) {
    message = goneLast?.how === 'left'
      ? { title: `${goneLast.nickname} stepped out`, body: "The clock has stopped, and they can come back. If you're finished, you can end the session." }
      : {
          title: `${goneLast?.nickname ?? 'The other person'} lost connection`,
          body: "It's not you: their phone or network dropped. The clock has stopped and their seat is kept. They have a button that brings them straight back.",
        };
  } else if (phase === 'finishing') {
    message = {
      title: goneHost?.how === 'left' ? `${goneHost.nickname} has left` : `${goneHost?.nickname ?? 'Your host'} lost connection`,
      body: 'You can go on talking and finish what you were saying.',
    };
  } else if (phase === 'waiting') {
    message = isSupport
      ? hostPresent
        ? { title: 'A quiet room is opening', body: 'Talking starts when three people are here. ' + (people.some((p) => p.isMe && p.isHost) ? 'You can type to people as they come in.' : 'You can type to the host while you wait.') }
        : { title: 'Waiting for a host', body: 'Support rooms always have a trained host. Mics stay off until one is here.' }
      : nightlyAt && moreComing
        ? {
            title: Date.now() < nightlyAt.getTime() ? `It starts at ${clockWords(nightlyAt)}` : 'People are still coming',
            body: 'The next one in comes to you.',
          }
        : // Said once, in the circle ("Waiting for players · 1 of 6"); Invite friends is the thing to do.
          null;
  } else if (phase === 'countdown') {
    message = isSupport
      ? { title: 'Everyone else has gone', body: 'If they come back in the next two minutes, you can carry on.' }
      : { title: 'Waiting for someone to join', body: 'Everyone else has left. The room closes at zero unless someone comes in.' };
  }

  const game = ludo.game;
  const round = impostor.round;
  const everyone = people.map((p) => p.id);
  const openProfile = (p: { id: string; nickname: string }) => setProfile({ id: p.id, nickname: p.nickname });
  // A trained host tapping someone gets the host actions; everyone else gets save, block and report.
  const onSeat = (p: Person) => {
    if (lookAfter && !p.isHost && !p.isMe) setHostPerson(p);
    // A host in a support room: their card, where you can ask for one-on-one.
    else if (isSupport && p.isHost && !p.isMe && !oneOnOne) {
      void hostCard(p.id)
        .then((c) => (c ? setHostCardShown(c) : setProfile({ id: p.id, nickname: p.nickname, isHost: true })))
        .catch(() => setProfile({ id: p.id, nickname: p.nickname, isHost: true }));
    } else setProfile({ id: p.id, nickname: p.nickname, isHost: p.isHost });
  };
  let table = null;

  // --- looking after the room: hands, mute, remove (room-host-view.md) ---
  // A trained host in a support room; in the other rooms, whoever started it. A trained host who joins
  // someone's Talk room is a guest there like anyone else.
  const iAmHost = people.some((p) => p.isMe && p.isHost);
  const iStarted = people.some((p) => p.isMe && p.isStarter);
  const lookAfter = iAmHost || iStarted;
  const hands = others.filter((p) => p.handUp).sort((a, b) => a.handAt - b.handAt);
  const [handsOpen, setHandsOpen] = useState(false);
  const [hostPerson, setHostPerson] = useState<Person | null>(null);
  const [hostCardShown, setHostCardShown] = useState<HostCard | null>(null);
  // The ⋯ menu at the top: room info, invite, rules, help.
  const [menuOpen, setMenuOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [askingHost, setAskingHost] = useState<HostCard | null>(null);
  // A one-on-one asked for from this room: checked every few seconds until there's an answer.
  const [askedId, setAskedId] = useState<string | null>(null);
  useEffect(() => {
    if (!askedId) return;
    const timer = setInterval(() => {
      void myRequest(askedId)
        .then((r) => {
          if (!r || r.status === 'pending') return;
          setAskedId(null);
          void AsyncStorage.removeItem('circles.oneOnOne').catch(() => {});
          if (r.status === 'accepted' && r.roomId) onMove({ kind: 'join', roomId: r.roomId, oneOnOneId: askedId });
          else if (r.status === 'declined' || r.status === 'expired')
            tell('asked', `${r.hostNickname} isn't available right now`, 'You can ask someone else, or try again later. It has nothing to do with you.');
        })
        .catch(() => {});
    }, 4000);
    return () => clearInterval(timer);
  }, [askedId, onMove, tell]);
  const [removePerson, setRemovePerson] = useState<Person | null>(null);
  const [removedFor, setRemovedFor] = useState<RemovalReason | null>(null);
  const [appealOpen, setAppealOpen] = useState(false);

  // A host is closing the room: everyone sees how long is left, and the host's phone closes it at zero.
  const clockNow = useRef(syncClock);
  clockNow.current = syncClock;
  const [ending, setEnding] = useState<{ by: string; at: number; mine: boolean } | null>(null);
  // What the host's actions tell the person, sent only to them, and believed only from whoever looks
  // after the room.
  const peopleNow = useRef(people);
  peopleNow.current = people;
  useEffect(() => {
    if (!connected) return;
    return voice.onData('host', (payload, from) => {
      if (!peopleNow.current.some((p) => p.id === from.id && (p.isHost || p.isStarter))) return;
      let msg: { k?: string; reason?: string; seconds?: number };
      try {
        msg = JSON.parse(utf8Decode(payload)) as { k?: string; reason?: string; seconds?: number };
      } catch {
        return;
      }
      if (msg.k === 'letin')
        tell('mic', 'You can talk now', `${from.nickname} is ready for you. Unmute when you are.`, [
          { label: 'Unmute', primary: true, onPress: () => void micNow.current() },
        ]);
      else if (msg.k === 'lowered') tell('hand', `${from.nickname} lowered your hand`, 'You can raise it again later.');
      else if (msg.k === 'muted') tell('mic', `${from.nickname} muted you`, 'You can unmute when it’s your turn.');
      else if (msg.k === 'ending' && typeof msg.seconds === 'number' && Number.isFinite(msg.seconds))
        setEnding({ by: from.nickname, at: Date.now() + Math.min(Math.max(0, msg.seconds), 600) * 1000, mine: false });
      else if (msg.k === 'staying') setEnding(null);
      else if (msg.k === 'time') {
        void clockNow.current();
        tell('time', `${from.nickname} added 10 minutes`);
      }
      else if (msg.k === 'removed' && REMOVAL_REASONS.some((r) => r.id === msg.reason)) setRemovedFor(msg.reason as RemovalReason);
      // A host thinks you may be in danger: the help options open straight away.
      else if (msg.k === 'escalate') {
        setHelpByHost(true);
        setHelpOpen(true);
      }
    });
  }, [connected, voice.onData, tell]);

  // --- ending a support room or a one-on-one, without cutting anyone off ---
  const [leaveAsk, setLeaveAsk] = useState<LeaveAsk>(null);
  const [endBusy, setEndBusy] = useState(false);
  const askLeave = () => {
    if (oneOnOne && everLive && connected) setLeaveAsk('session');
    else if (isSupport && iAmHost && open && others.length > 0) setLeaveAsk('support');
    else void leaveRoom();
  };
  const otherHost = others.find((p) => p.isHost)?.nickname ?? null;
  const tellRoom = useCallback((msg: { k: string; seconds?: number }) => publishData('host', utf8Encode(JSON.stringify(msg))), [publishData]);
  const endNow = useCallback(async () => {
    if (!room) return;
    setEndBusy(true);
    try {
      if (room.oneOnOne) await endSession(room.id);
      else await endSupportRoom(room.id);
      // The room closes for everyone, and each phone goes on by itself (status 'closed').
    } catch {
      setToast("That didn't work. Check your connection.");
    } finally {
      setEndBusy(false);
      setLeaveAsk(null);
    }
  }, [room]);
  const endingLeft = ending ? Math.max(0, Math.ceil((ending.at - now) / 1000)) : null;
  useEffect(() => {
    if (!ending) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ending]);
  const endedOnce = useRef(false);
  useEffect(() => {
    if (endingLeft === null) endedOnce.current = false;
    else if (endingLeft === 0 && !endedOnce.current) {
      endedOnce.current = true;
      // The others go by themselves a moment later, in case the host's phone is gone by then.
      if (ending?.mine) void endNow();
      else setTimeout(() => void leaveRoom(), 3000);
    }
  }, [endingLeft, ending, endNow, leaveRoom]);

  const tellPerson = (p: Person, msg: { k: string; reason?: string }) =>
    voice.publishData('host', utf8Encode(JSON.stringify(msg)), [p.id]);

  async function doHost(p: Person, act: 'letin' | 'notnow' | 'mute' | 'remove', reason?: RemovalReason, alsoReport?: boolean) {
    if (!room) return;
    try {
      if (act === 'letin' || act === 'notnow') {
        await hostAction(room.id, p.id, 'lower');
        await tellPerson(p, { k: act === 'letin' ? 'letin' : 'lowered' });
        setToast(act === 'letin' ? `${p.nickname} can talk now.` : `${p.nickname}'s hand is down.`);
      } else if (act === 'mute') {
        await hostAction(room.id, p.id, 'mute');
        await tellPerson(p, { k: 'muted' });
        setToast(`${p.nickname} muted.`);
      } else if (reason) {
        // They hear why before they're taken out.
        await tellPerson(p, { k: 'removed', reason });
        await hostAction(room.id, p.id, 'remove', reason);
        setToast(`${p.nickname} was removed from this room.`);
        if (alsoReport) {
          const asReport = reason === 'sexual' ? 'sexual' : reason === 'unkind' ? 'hate' : reason === 'spam' ? 'scam' : 'other';
          const why = REMOVAL_REASONS.find((r) => r.id === reason)?.title ?? reason;
          await submitReport({ id: p.id, nickname: p.nickname }, room.id, asReport, `Removed from the room by a host for: ${why}`).catch(() => {});
        }
      }
    } catch {
      setToast("That didn't work. Check your connection.");
    }
  }

  // --- the danger button: the page itself is the app's (DangerSheet), so it outlives this screen ---
  // Leaves without the after-room page, which would show the person you got away from.
  async function leaveQuietly() {
    if (left.current) return;
    left.current = true;
    setCountdownFrom(null);
    // A one-on-one with someone who is the danger is over: no "Go back to your session" for either.
    if (room?.oneOnOne) void endSession(room.id).catch(() => {});
    // Hands on a game if that's instant, but never holds you in the room for it.
    ludo.leaveGame();
    impostor.leaveGame();
    await Promise.race([goodbye(), new Promise((done) => setTimeout(done, 300))]);
    await Promise.race([voice.leave().catch(() => null), new Promise((done) => setTimeout(done, 1500))]);
    onLeft(null, true);
  }

  function pressDanger(about: { threat?: DangerPerson; atRisk?: DangerPerson; details?: string; evidence?: string | null; forGuest?: boolean; helpOpened?: boolean; privateChat?: { messageId: string | null } }) {
    const canRemove = iAmHost && !oneOnOne;
    onDanger({
      room: room ? { id: room.id, oneOnOne } : null,
      atRisk: about.atRisk ?? null,
      // Only the two of you here: it can only be them.
      threat: about.threat ?? (oneOnOne && !about.atRisk && others.length === 1 ? { id: others[0].id, nickname: others[0].nickname } : null),
      others: others.map((p) => ({ id: p.id, nickname: p.nickname })),
      details: about.details,
      evidence: about.evidence,
      privateChat: about.privateChat,
      forGuest: about.forGuest,
      helpOpened: about.helpOpened,
      canRemove,
      separate:
        room && connected
          ? async (from) => {
              hush(from);
              const target = peopleNow.current.find((p) => p.id === from.id);
              if (canRemove && target) {
                try {
                  // They hear why first, but getting them out never waits on that.
                  await Promise.race([tellPerson(target, { k: 'removed', reason: 'other' }), new Promise((done) => setTimeout(done, 1000))]).catch(() => {});
                  await within(hostAction(room.id, from.id, 'remove', 'other'), 5000);
                  return 'removed';
                } catch {
                  // Another host, or no connection: the one who pressed leaves instead.
                }
              }
              await leaveQuietly();
              return 'left';
            }
          : null,
    });
  }

  // --- the table: open it, put something on it, replace your own ---
  function openTable() {
    if (!open) {
      setToast(
        isSupport && !hostPresent
          ? 'The table opens when a trained host is here.'
          : isSupport && !oneOnOne
            ? 'The table opens when three people are here.'
            : 'The table opens when someone joins.',
      );
      return;
    }
    if (tableItem.item && !tableItem.canTakeOff && !finished(tableItem.item, tableItem.state)) {
      setToast(`${tableItem.item.byName} has something on the table. It's theirs to take off.`);
      return;
    }
    setPutOpen(true);
  }

  function confirmReplace(then: () => void) {
    if (!tableItem.item || finished(tableItem.item, tableItem.state)) return then();
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm('Replace what’s on the table?')) then();
      return;
    }
    Alert.alert('Replace what’s on the table?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Replace', onPress: then },
    ]);
  }

  // Rooms go live at 2, but Find the Impostor needs 3.
  function impostorTooFew() {
    setToast(`Find the Impostor needs at least ${IMPOSTOR_MIN} people.`);
  }

  // Starts a Table game when there are enough people for it. `keep` carries the score on (and the
  // teams), for Play again.
  function playTableGame(id: GameId, keep: Parameters<typeof tableItem.startGame>[1] = {}) {
    const engine = GAMES[id];
    if (engine && people.length < engine.min) {
      setToast(id === 'mafia' ? 'Mafia needs at least 5 people: a narrator and 4 players.' : `${engine.name} needs at least ${engine.min} people.`);
      return;
    }
    void tableItem.startGame(id, keep);
  }

  // --- the score for this sitting (src/games/score.ts): asked once, then carried on by Play again ---
  const [scoreAsk, setScoreAsk] = useState<ScoreGame | null>(null);
  // A game began meanwhile: the question goes away instead of sitting over it.
  const somethingOn = !!ludo.game && !ludo.game.winner ? ludo.game.id : impostor.round ? impostor.round.gameId : tableItem.item?.kind === 'game' && !finished(tableItem.item, tableItem.state) ? tableItem.item.id : null;
  useEffect(() => {
    if (somethingOn) setScoreAsk(null);
  }, [somethingOn]);
  function startScored(game: ScoreGame, target: number | null) {
    setScoreAsk(null);
    const set = newScore(game, target);
    if (tableItem.item) tableItem.takeOff();
    if (game === 'ludo') ludo.start(everyone, { set });
    else playTableGame(game, { set });
  }
  // Play again: the same teams and the score carried on (src/games/score.ts › replayPlan). With
  // `fresh`, new teams and a new score.
  function replayTableGame(id: GameId, fresh = false) {
    const set = tableItem.state.set;
    if (!set) return playTableGame(id);
    const g = tableItem.state.g as { teams?: Record<Side, string[]> } | undefined;
    const plan = replayPlan({ score: set, teams: g?.teams, here: everyone, max: GAMES[id]?.max ?? everyone.length, fresh });
    if (plan.mixed) setToast('A team had nobody left, so the teams were mixed again and the score starts over.');
    playTableGame(id, { set: plan.score, teams: plan.teams, first: firstSide(plan.score) });
  }
  function replayLudo(fresh = false) {
    const g = ludo.game;
    if (!g?.set) return ludo.start(everyone);
    const plan = replayPlan({ score: g.set, teams: g.teams, here: everyone, max: everyone.length, fresh });
    if (plan.mixed) setToast('A team had nobody left, so the teams were mixed again and the score starts over.');
    ludo.start(everyone, { set: plan.score, teams: plan.teams, first: firstSide(plan.score) });
  }

  function onTablePick(choice: TableChoice) {
    setPutOpen(false);
    confirmReplace(() => {
      if (GAME_IDS.includes(choice as GameId)) {
        const engine = GAMES[choice as GameId];
        if (engine && people.length < engine.min) {
          playTableGame(choice as GameId);
          return;
        }
        // Games with a score ask how to keep it first.
        if (SCORED_GAMES.includes(choice as ScoreGame)) {
          setTimeout(() => setScoreAsk(choice as ScoreGame), motion.slow);
          return;
        }
        if (tableItem.item) tableItem.takeOff();
        void tableItem.startGame(choice as GameId);
      } else if (choice === 'ludo' || choice === 'impostor') {
        // Say so instead of clearing the table for nothing.
        if (choice === 'impostor' && people.length < IMPOSTOR_MIN) {
          impostorTooFew();
          return;
        }
        if (choice === 'ludo') {
          setTimeout(() => setScoreAsk('ludo'), motion.slow);
          return;
        }
        if (tableItem.item) tableItem.takeOff();
        setWordHidden(false);
        impostor.startGame(everyone);
      } else if (choice === 'note' || choice === 'video' || choice === 'turns' || choice === 'quiz' || choice === 'words') {
        setTimeout(() => setCompose(choice), motion.slow);
      } else if (choice === 'photos') {
        setTimeout(() => void putPhotos(), motion.slow);
      } else if (choice === 'screen') {
        setTimeout(confirmScreenShare, motion.slow);
      }
    });
  }

  // Came in by tapping a game on Let's play: start it once the room is live with enough people and the
  // table has stayed free long enough to hear from anyone already presenting (useTable's hello).
  // Anything already on the table wins, and the wish is dropped.
  const wantedGame = useRef(request.kind === 'match' ? request.game : undefined);
  const toldWait = useRef(false);
  useEffect(() => {
    const game = wantedGame.current;
    if (!game || !ludo.ready || !impostor.ready) return;
    // Ludo and Find the Impostor aren't table items, so they're checked as well.
    if (tableItem.item || ludo.game || impostor.round) {
      wantedGame.current = undefined;
      const on = tableItem.item ? (tableItem.item.kind === 'game' ? tableItem.item.game : null) : ludo.game ? 'ludo' : 'impostor';
      if (on !== game && request.kind === 'match')
        tell('wanted', `${wantedGameName(request)} isn't on here`, "People here are doing something else. Stay and join in, or look for another room.", [
          { label: 'Find another room', onPress: () => void moveToAnotherRoom(game) },
        ]);
      return;
    }
    if (phase !== 'live') return;
    const engine = game === 'impostor' || game === 'ludo' ? null : GAMES[game];
    const min = engine ? engine.min : game === 'impostor' ? IMPOSTOR_MIN : LUDO_MIN;
    if (people.length < min) {
      const name = engine ? engine.name : game === 'impostor' ? 'Find the Impostor' : 'Ludo';
      if (!toldWait.current) setToast(`${name} starts when ${min} people are here.`);
      toldWait.current = true;
      return;
    }
    const timer = setTimeout(() => {
      wantedGame.current = undefined;
      void publishData('presence', utf8Encode(JSON.stringify({ k: 'choosing', game: GAME_TITLE[game] })));
      onTablePick(game);
    }, 3500);
    return () => clearTimeout(timer);
    // onTablePick is rebuilt every render; these are what decide when to start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, people.length, tableItem.item, ludo.ready, ludo.game, impostor.ready, impostor.round]);

  // Games on the table take the whole screen instead (game mode, below).
  if (!table && connected && open && tableItem.item && tableItem.item.kind !== 'game') {
    const item = tableItem.item;
    table = (
      <View style={{ gap: space[4] }}>
        <SeatRow people={people} onPerson={onSeat} />
        <TableCard item={item} me={me.id} onOptions={() => setTableOptionsOpen(true)}>
          {item.kind === 'note' ? <NoteBody item={item} /> : null}
          {item.kind === 'words' ? (
            <WordsBody key={item.id} item={item} state={tableItem.state} mine={tableItem.mine} onPresent={tableItem.present} />
          ) : null}
          {item.kind === 'turns' ? (
            <TurnsBody key={item.id} item={item} state={tableItem.state} me={me.id} people={people} onPass={tableItem.passTurn} />
          ) : null}
          {item.kind === 'quiz' ? (
            <QuizBody
              key={item.id}
              item={item}
              state={tableItem.state}
              mine={tableItem.mine}
              myAnswer={tableItem.myAnswer}
              answeredCount={tableItem.answeredCount}
              peopleCount={people.length}
              onAnswer={tableItem.answer}
              onReveal={tableItem.reveal}
            />
          ) : null}
          {item.kind === 'photos' ? (
            <PhotosBody key={item.id} item={item} state={tableItem.state} mine={tableItem.mine} onPresent={tableItem.present} />
          ) : null}
          {item.kind === 'screen' ? (
            <ScreenBody
              key={item.id}
              item={item}
              mine={tableItem.mine}
              track={voice.screens[item.by]}
              onWatch={(on) => voice.watchScreen(item.by, on)}
              onStop={() => tableItem.takeOff()}
            />
          ) : null}
          {item.kind === 'video' ? (
            <WatchBody
              key={item.id}
              item={item}
              state={tableItem.state}
              mine={tableItem.mine}
              othersTalking={people.some((p) => !p.isMe && p.isSpeaking)}
              onPresent={tableItem.present}
            />
          ) : null}
        </TableCard>
      </View>
    );
  }

  // Share my screen: a clear warning first, then the phone's own permission prompt.
  function confirmScreenShare() {
    const warning = 'Everyone in this room will see your whole screen, including messages and notifications that pop up.';
    const go = () => void startScreenShare();
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`${warning} Share your screen?`)) go();
      return;
    }
    Alert.alert('Share your screen?', `${warning} Turning on Do Not Disturb first helps.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Share', onPress: go },
    ]);
  }

  async function startScreenShare() {
    startingShare.current = true;
    const ok = await voice.setScreenShare(true);
    if (ok) await tableItem.put({ kind: 'screen' });
    else setToast("Screen sharing didn't start.");
    startingShare.current = false;
  }

  async function putPhotos() {
    if (!room || photosBusy) return;
    setPhotosBusy(true);
    const result = await pickAndUploadPhotos(me.id, room.id);
    setPhotosBusy(false);
    if ('photos' in result) void tableItem.put({ kind: 'photos', photos: result.photos }, { index: 0 });
    else if ('error' in result) setToast(result.error);
  }

  // Games have their own Leave game, End game and Stop watching, in game mode's ⋯ menu.
  let tableAction = null;
  // In game rooms the table is mostly games, so it says so.
  if (!tableAction && connected)
    tableAction =
      room?.door === 'play' ? (
        <RowButton Icon={Dice5} label="Games" onPress={openTable} />
      ) : (
        <RowButton Icon={SquarePlus} label="Table" onPress={openTable} />
      );

  // Your screen is shared only while it's your item on the table. If sharing stops from the phone's own
  // notification, the item comes off too.
  const meSharing = people.some((p) => p.isMe && p.sharingScreen);
  const screenOnTable = tableItem.mine && tableItem.item?.kind === 'screen';
  const sawSharing = useRef(false);
  // Between sharing starting and the card going on the table.
  const startingShare = useRef(false);
  useEffect(() => {
    if (meSharing && screenOnTable) sawSharing.current = true;
    if (meSharing && !screenOnTable && !startingShare.current) void voice.setScreenShare(false);
    if (!meSharing && screenOnTable && sawSharing.current) {
      sawSharing.current = false;
      tableItem.takeOff();
    }
    // The room stopped being live (it dropped below its minimum): the table hides, so a shared screen stops.
    if (screenOnTable && phase && !open) tableItem.takeOff();
  }, [meSharing, screenOnTable, phase, voice.setScreenShare, tableItem.takeOff]);

  // A game took over the table: your own item comes off. Someone else's item lost the table: tell them.
  useEffect(() => {
    if ((ludo.game || impostor.round) && tableItem.mine) tableItem.takeOff();
  }, [ludo.game, impostor.round, tableItem.mine, tableItem.takeOff]);
  const { bumped, clearBumped } = tableItem;
  const putNow = useRef(tableItem);
  putNow.current = tableItem;
  useEffect(() => {
    if (!bumped) return;
    clearBumped();
    const { id: _id, by: _by, byName: _byName, at: _at, ...mine } = bumped;
    tell('bumped', `${putNow.current.item?.byName ?? 'Someone else'} put something on the table first`, "Yours is kept. Put it on when theirs is off.", [
      {
        label: 'Put mine on now',
        onPress: () => {
          const t = putNow.current;
          if (t.item && !t.canTakeOff && !finished(t.item, t.state)) {
            setToast(`${t.item.byName}'s is still on the table.`);
            return;
          }
          untell('bumped');
          void t.put(mine as NewTableItem, mine.kind === 'turns' ? { order: peopleNow.current.map((p) => p.id).slice(0, 12), index: 0, startedAt: Date.now(), sentAt: Date.now() } : { index: 0 });
        },
      },
    ]);
  }, [bumped, clearBumped, tell, untell]);

  // Raise hand, except during a game: game seats don't show hands.
  const handButton = (
    <RowButton
      Icon={Hand}
      label={handUp ? 'Lower hand' : 'Raise hand'}
      active={handUp}
      disabled={(micLive || others.length === 0) && !handUp}
      onPress={() => void toggleHand()}
    />
  );

  // Invite: your people (mutual saves) get an invitation in Groups; once the web version is online, a
  // link can be shared too. Never in support rooms (CLAUDE.md, Never list).
  const canInvite = connected && !!room && room.door !== 'support';
  const [inviteOpen, setInviteOpen] = useState(false);
  const invite = () => setInviteOpen(true);
  const shareLink = async () => {
    if (!room || !WEB_URL) return;
    const link = roomLink(WEB_URL, room.id, me.nickname);
    const message = `${room.door === 'play' ? 'Come and play' : 'Come and talk'} with me on Circles: ${link}`;
    try {
      if (Platform.OS === 'web') {
        const nav = typeof navigator !== 'undefined' ? navigator : undefined;
        if (nav?.share) await nav.share({ text: message });
        else {
          await nav?.clipboard?.writeText(link);
          setToast('Link copied. Paste it to a friend.');
        }
      } else {
        await Share.share({ message });
      }
    } catch {
      // They closed the share sheet.
    }
  };

  // You just started an invite-only room: the invite sheet opens once, so you can ask your people in.
  const autoInvited = useRef(false);
  useEffect(() => {
    if (!canInvite || !room || autoInvited.current || request.kind !== 'create' || !request.private) return;
    autoInvited.current = true;
    // Opened from a friend's name: they're invited straight away.
    if (request.invite)
      void sendInvitations(request.invite, { roomId: room.id }).then(
        () => tell('invited', 'Invitation sent', "They'll find it in People. You can wait here, or look around: the room stays open while you do."),
        () => {
          setToast("The invitation didn't send.");
          invite();
        },
      );
    else invite();
  });

  // --- game mode: a game takes the whole screen (docs/design/pages/game-mode.md) ---
  // A Ludo or Find the Impostor game this phone stepped out of (Leave game, Stop watching).
  const [steppedOut, setSteppedOut] = useState<string | null>(null);
  const ludoGame = connected && isPlay && phase === 'live' && game && steppedOut !== game.id ? game : null;
  const impostorRound = connected && isPlay && phase === 'live' && !ludoGame && round && steppedOut !== round.gameId ? round : null;
  // Games only ever in play rooms, never in support rooms (CLAUDE.md, Never list).
  const tableGame =
    connected && isPlay && phase === 'live' && !ludoGame && !impostorRound && tableItem.item?.kind === 'game' ? tableItem.item : null;
  // "That move didn't go through. Try again." under the board, for a few seconds.
  const failedAt = Math.max(tableItem.moveFailedAt, ludo.failedAt);
  const { beatenAt } = tableItem;
  const [failNote, setFailNote] = useState<string | null>(null);
  useEffect(() => {
    if (!failedAt && !beatenAt) return;
    setFailNote(beatenAt > failedAt ? 'Someone on your team already moved.' : "That move didn't go through. Try again.");
    const t = setTimeout(() => setFailNote(null), gameMode.moveTimeoutMs);
    return () => clearTimeout(t);
  }, [failedAt, beatenAt]);

  // Ludo and Find the Impostor: whoever started it looks after it (End game, Play again). When they're
  // not here, one other person does.
  const starterNow = (startedBy: string) => (people.some((p) => p.id === startedBy) ? startedBy : leadOf(everyone));
  // Ending a game that's still going ends it for everyone, so it asks first, and the others are told who did.
  const endForAll = (over: boolean, end: () => void, name: string) => () => {
    const go = () => {
      if (!over) void publishData('presence', utf8Encode(JSON.stringify({ k: 'gameover', game: name })));
      end();
    };
    if (over) return go();
    askFirst('End the game?', 'It stops for everyone in the room.', 'End it', go, 'Keep playing');
  };
  let gameView: ReactNode = null;
  let exit: GameModeEnv['exit'] = null;
  if (ludoGame) {
    const playing = !!teamOf(ludoGame, me.id);
    const starter = starterNow(ludoGame.startedBy) === me.id;
    exit =
      starter
        ? { label: 'End game', onPress: endForAll(!!ludoGame.winner, ludo.endGame, 'Ludo') }
        : playing
          ? { label: 'Leave game', onPress: () => { ludo.leaveGame(); setSteppedOut(ludoGame.id); } }
          : { label: 'Stop watching', onPress: () => setSteppedOut(ludoGame.id) };
    gameView = (
      <LudoTable
        state={ludoGame}
        me={me.id}
        pending={ludo.pending}
        rollingSince={ludo.rollingSince}
        onRolled={ludo.rolled}
        onRoll={ludo.roll}
        onMove={ludo.move}
        onBringOut={() => {
          const first = ludoGame.tokens[ludoGame.turn].findIndex((pos) => pos === BASE);
          if (first >= 0) ludo.move(first);
        }}
        canRestart={starter}
        onPlayAgain={() => replayLudo()}
        onFresh={ludoGame.set ? () => replayLudo(true) : undefined}
        onJoin={ludo.joinGame}
        turnSince={ludo.turnSince}
        onBackToTalking={starter ? ludo.endGame : () => setSteppedOut(ludoGame.id)}
      />
    );
  } else if (impostorRound) {
    const starter = starterNow(impostorRound.startedBy) === me.id;
    exit =
      starter
        ? { label: 'End game', onPress: endForAll(impostorRound.number >= ROUNDS_PER_GAME && !!impostor.outcome, impostor.endGame, 'Find the Impostor') }
        : { label: impostor.playing ? 'Leave game' : 'Stop watching',
            onPress: () => {
              impostor.leaveGame();
              setSteppedOut(impostorRound.gameId);
            },
          };
    gameView = (
      <ImpostorTable
        round={impostorRound}
        now={impostor.now}
        me={me.id}
        people={people}
        playing={impostor.playing}
        card={impostor.card}
        cardFailed={impostor.cardFailed}
        onRetryCard={impostor.retryCard}
        hidden={wordHidden}
        onShowWord={() => setWordHidden(false)}
        onHideWord={() => setWordHidden(true)}
        myVote={impostor.myVote}
        outcome={impostor.outcome}
        onVote={(id) => void impostor.castVote(id)}
        onDone={impostor.imDone}
        found={impostor.found}
        onNextRound={() => (people.length < IMPOSTOR_MIN ? impostorTooFew() : impostor.nextRound(everyone))}
        onPlayAgain={() => (people.length < IMPOSTOR_MIN ? impostorTooFew() : impostor.startGame(everyone))}
        starter={starter}
        onBackToTalking={starter ? impostor.endGame : () => setSteppedOut(impostorRound.gameId)}
        busy={impostor.busy}
      />
    );
  } else if (tableGame) {
    const where = tableGameStatus(tableGame.game, tableItem.state.g, me.id);
    exit = tableItem.canTakeOff
      ? { label: 'End game', onPress: endForAll(finished(tableGame, tableItem.state), tableItem.takeOff, GAME_TITLE[tableGame.game]) }
      : where === 'playing'
        ? { label: 'Leave game', onPress: tableItem.leaveGame }
        : { label: where === 'watching' ? 'Stop watching' : 'Close', onPress: tableItem.hideItem };
    const g = tableItem.state.g;
    const common = {
      gameKey: tableGame.id,
      me: me.id,
      people,
      starter: tableItem.mine,
      onPlayAgain: () => replayTableGame(tableGame.game),
      onBackToTalking: tableItem.mine ? tableItem.takeOff : tableItem.hideItem,
    };
    // The score for the sitting: Draughts, Chess and Whot only (src/games/score.ts).
    const scored = {
      score: tableItem.state.set,
      onFresh: tableItem.state.set ? () => replayTableGame(tableGame.game, true) : undefined,
    };
    gameView = !g ? (
      // After a reconnect, until the starter's phone sends the game again.
      <GameStage kind={tableGame.game} gameKey={tableGame.id} turn={{ text: GAME_TITLE[tableGame.game] }} board={() => null} note="Getting the game back…" />
    ) : tableGame.game === 'draughts' ? (
      <DraughtsBody g={g as DraughtsGame} pending={tableItem.movePending} onMove={tableItem.sendMove} {...common} {...scored} />
    ) : tableGame.game === 'chess' ? (
      <ChessBody g={g as ChessGame} pending={tableItem.movePending} onMove={tableItem.sendMove} {...common} {...scored} />
    ) : tableGame.game === 'whot' ? (
      <WhotBody
        g={g as WhotPublic}
        hand={Array.isArray(tableItem.mySecret) ? (tableItem.mySecret as string[]) : null}
        pending={tableItem.movePending}
        onMove={tableItem.sendMove}
        {...common}
        {...scored}
      />
    ) : (
      <MafiaBody g={g as MafiaPublic} secret={(tableItem.mySecret as MafiaSecret | null) ?? null} onMove={tableItem.sendMove} {...common} />
    );
  } else if (connected && phase === 'live' && tableItem.endedBy) {
    const ended = tableItem.endedBy;
    gameView = (
      <GameStage
        kind={ended.game}
        gameKey={`ended-${ended.game}`}
        turn={{ text: 'Game over' }}
        board={({ width }) => (
          <View style={{ width, gap: space[4] }} accessibilityLiveRegion="polite">
            <Text variant="title" center>{`The game ended because ${ended.name} left.`}</Text>
            <TableAction label="Back to the room" onPress={tableItem.clearEnded} />
          </View>
        )}
      />
    );
  }
  // --- what stays on screen above the buttons: clocks, goodbyes, and notes to act on ---
  const addTime = async () => {
    if (!room) return;
    try {
      const added = await addSessionTime(room.id);
      setToast(added ? '10 minutes added.' : "That's the most time a session can have.");
      if (added) void tellRoom({ k: 'time' });
      await syncClock();
    } catch {
      setToast("That didn't work. Check your connection.");
    }
  };
  const more: NoticeAction[] = iAmHost ? [{ label: 'Add 10 minutes', onPress: () => void addTime(), primary: true }] : [];
  const sessionBar =
    !session || !connected ? null : session.danger ? (
      session.left <= 120 ? <Notice text="This session stays open" line="Nobody will be cut off. End it only when you're both ready." strong /> : null
    ) : session.paused ? null : session.left <= 0 ? (
      <Notice
        text="The time is up"
        line={`Take a moment to say goodbye. The session closes in ${clock(Math.max(0, session.left + rules.goodbyeSeconds))}.`}
        actions={more}
        strong
      />
    ) : session.left <= 120 ? (
      <Notice
        text={`${clock(session.left)} left`}
        line={iAmHost ? 'You can add time, or start saying goodbye.' : 'Your host can add time if you need it.'}
        actions={more}
        strong
      />
    ) : iAmHost && session.left <= 300 ? (
      <Notice text={`${clock(session.left)} left`} actions={more} />
    ) : null;
  const bars = (
    <>
      {sessionBar}
      {ending && endingLeft !== null ? (
        <Notice
          text={ending.mine ? `The room ends in ${clock(endingLeft)}` : `${ending.by} is ending the room in ${clock(endingLeft)}`}
          line={ending.mine ? 'Everyone can see the time.' : 'You can still talk. Say your goodbyes.'}
          actions={
            ending.mine
              ? [
                  {
                    label: 'Keep it open',
                    onPress: () => {
                      setEnding(null);
                      void tellRoom({ k: 'staying' });
                    },
                  },
                  { label: 'End now', onPress: () => void endNow(), loading: endBusy },
                ]
              : []
          }
          strong
        />
      ) : phase === 'finishing' && countdown !== null ? (
        <Notice text={`The room closes in ${clock(countdown)}`} line="Unless a host is back before then." strong />
      ) : null}
      {notices.map((n) => (
        <Notice key={n.id} text={n.text} line={n.line} actions={n.actions} onClose={() => untell(n.id)} />
      ))}
    </>
  );
  const gameEnv: GameModeEnv = {
    people,
    mic: <MicControl state={micState} pausedReason={pausedReason} onPress={micPress} />,
    unread,
    onChat: () => setChatOpen(true),
    onPerson: onSeat,
    exit,
    onLeaveRoom: () => void leaveRoom(),
    onDanger: () => pressDanger({}),
    reconnecting: status === 'reconnecting',
    note: failNote,
    above: (
      <>
        {bars}
        <Toast message={toast} onDone={clearToast} />
        {voice.audioBlocked ? <Button label="Turn on sound" onPress={() => void voice.unblockAudio()} /> : null}
      </>
    ),
  };
  // When a game ends on this phone, the room circle eases back in.
  const inGameMode = !!gameView;
  const wasInGameMode = useRef(inGameMode);
  const [backFromGame, setBackFromGame] = useState(0);
  useEffect(() => {
    if (wasInGameMode.current && !inGameMode) setBackFromGame((n) => n + 1);
    wasInGameMode.current = inGameMode;
  }, [inGameMode]);

  // A game still going that this phone stepped out of: a quiet way back in.
  const backToGame =
    connected && phase === 'live' && !gameView
      ? game && !game.winner && steppedOut === game.id
        ? () => setSteppedOut(null)
        : round && !impostor.outcome && steppedOut === round.gameId
          ? () => setSteppedOut(null)
          : tableItem.hiddenGame
            ? tableItem.unhide
            : null
      : null;

  // Sheets and dialogs, the same in the room and in game mode.
  const sheets = (
    <>
      <ScoreSheet game={scoreAsk} onClose={() => setScoreAsk(null)} onStart={(target) => scoreAsk && startScored(scoreAsk, target)} />
      <MicAskSheet visible={askOpen} onAllow={() => void onAllow()} onListen={onListen} />
      <MicBlockedSheet
        visible={blockedOpen}
        onOpenSettings={() => {
          setBlockedOpen(false);
          if (Platform.OS !== 'web') void Linking.openSettings();
        }}
        onClose={() => setBlockedOpen(false)}
      />
      <MiniProfileSheet
        person={profile}
        saved={!!profile && saved.has(profile.id)}
        friend={!!profile && friends.has(profile.id)}
        onClose={() => {
          setProfile(null);
          if (profileFromChat) {
            setProfileFromChat(false);
            setTimeout(() => setChatOpen(true), motion.slow);
          }
        }}
        onToggleSave={(p) => void toggleSave(p)}
        onBlock={(p) => {
          setProfile(null);
          setProfileFromChat(false);
          setToBlock({ id: p.id, nickname: p.nickname });
        }}
        onReport={(p) => {
          setProfile(null);
          setProfileFromChat(false);
          setReportPerson(p);
          setReportOpen(true);
        }}
        onDanger={(p) => {
          setProfile(null);
          setProfileFromChat(false);
          setTimeout(() => pressDanger({ threat: { id: p.id, nickname: p.nickname } }), motion.slow);
        }}
        onMessage={
          privatesReady && profile && !blockedIds.has(profile.id) && others.some((p) => p.id === profile.id)
            ? (p) => {
                setProfile(null);
                setProfileFromChat(false);
                setTimeout(() => openPrivate(p), motion.slow);
              }
            : undefined
        }
      />
      <BlockSheet me={me.id} person={toBlock} onClose={() => setToBlock(null)} onBlocked={onBlocked} />
      {canInvite && room ? (
        <InviteSheet
          visible={inviteOpen}
          target={{ roomId: room.id }}
          title={room.title}
          onClose={() => setInviteOpen(false)}
          onSent={(note) => {
            setInviteOpen(false);
            setToast(note);
          }}
          onShareLink={
            WEB_URL
              ? () => {
                  setInviteOpen(false);
                  void shareLink();
                }
              : undefined
          }
        />
      ) : null}
      <ReportSheet
        visible={reportOpen}
        roomId={room?.id ?? null}
        people={others.map((p) => ({ id: p.id, nickname: p.nickname }))}
        startWith={reportPerson}
        evidence={reportPrivateOf ? null : reportEvidence}
        privateChat={reportPrivateOf}
        onClose={() => setReportOpen(false)}
        onAlsoBlock={(p) => setToBlock(p)}
        onSeeHelp={() => {
          setReportOpen(false);
          onOpenHelp();
        }}
        onDanger={(p, details) =>
          setTimeout(() => pressDanger({ atRisk: p, details, evidence: reportPrivateOf ? null : reportEvidence, privateChat: reportPrivateOf ?? undefined }), motion.slow)
        }
      />
      {room ? (
        <PutOnTableSheet
          visible={putOpen}
          door={room.door}
          gamesReady={ludo.ready && impostor.ready}
          peopleCount={people.length}
          onClose={() => setPutOpen(false)}
          onPick={onTablePick}
        />
      ) : null}
      <NoteSheet
        visible={compose === 'note'}
        onClose={() => setCompose(null)}
        onPut={(text) => {
          setCompose(null);
          void tableItem.put({ kind: 'note', text, link: findLink(text) });
        }}
      />
      <VideoSheet
        visible={compose === 'video'}
        onClose={() => setCompose(null)}
        onPut={(video, title) => {
          setCompose(null);
          void tableItem.put({ kind: 'video', video, title }, { playing: false, position: 0, sentAt: Date.now() });
        }}
      />
      <HandsSheet
        visible={handsOpen}
        hands={hands}
        quiet={others.filter((p) => !p.isHost && !p.spoke && !p.handUp)}
        onClose={() => setHandsOpen(false)}
        onLetIn={(p) => void doHost(p, 'letin')}
        onNotNow={(p) => void doHost(p, 'notnow')}
      />
      <HostActionsSheet
        person={hostPerson}
        onClose={() => setHostPerson(null)}
        onMute={(p) => {
          setHostPerson(null);
          void doHost(p, 'mute');
        }}
        onRemove={(p) => {
          setHostPerson(null);
          setTimeout(() => setRemovePerson(p), motion.slow);
        }}
        onMore={(p) => {
          setHostPerson(null);
          setTimeout(() => setProfile({ id: p.id, nickname: p.nickname }), motion.slow);
        }}
        onDanger={
          isSupport
            ? (p) => {
                setHostPerson(null);
                // The alert never waits on this for longer than a sheet takes to slide away.
                const told = tellPerson(p, { k: 'escalate' }).catch(() => false);
                setTimeout(() => {
                  void Promise.race([told, new Promise<boolean>((done) => setTimeout(() => done(false), 500))]).then((helpOpened) =>
                    pressDanger({ atRisk: { id: p.id, nickname: p.nickname }, forGuest: true, helpOpened }),
                  );
                }, motion.slow);
              }
            : undefined
        }
      />
      <Sheet visible={menuOpen} onClose={() => setMenuOpen(false)}>
        <View style={{ gap: space[1] }}>
          <Text variant="title" accessibilityRole="header">
            {title}
          </Text>
          <Text variant="meta" color="textSoft">
            {`${people.length} of ${room?.capacity ?? people.length} here.${isSupport ? " Nobody sees you're here." : ''}`}
          </Text>
        </View>
        <View style={{ gap: space[3] }}>
          {canInvite ? (
            <Button
              label="Invite someone"
              onPress={() => {
                setMenuOpen(false);
                setTimeout(invite, motion.slow);
              }}
            />
          ) : null}
          <Button
            label="Room rules"
            onPress={() => {
              setMenuOpen(false);
              setTimeout(() => setRulesOpen(true), motion.slow);
            }}
          />
          <Button
            label="Get help"
            onPress={() => {
              setMenuOpen(false);
              setTimeout(onOpenHelp, motion.slow);
            }}
          />
          <Button
            label="I'm in danger"
            icon={<AlertTriangle size={size.iconButton20} color={colors.danger} strokeWidth={size.iconStroke} />}
            accessibilityHint="Alerts the Circles team straight away"
            onPress={() => {
              setMenuOpen(false);
              setTimeout(() => pressDanger({}), motion.slow);
            }}
          />
          <Button label="Close" variant="quiet" onPress={() => setMenuOpen(false)} />
        </View>
      </Sheet>
      <RoomRulesSheet visible={rulesOpen} onClose={() => setRulesOpen(false)} />
      <HostCardSheet
        card={hostCardShown}
        onClose={() => setHostCardShown(null)}
        onRequest={(c) => {
          setHostCardShown(null);
          setTimeout(() => setAskingHost(c), motion.slow);
        }}
        onReport={(c) => {
          setHostCardShown(null);
          setTimeout(() => setProfile({ id: c.userId, nickname: c.nickname, isHost: true }), motion.slow);
        }}
        onMessage={
          privatesReady && hostCardShown && !blockedIds.has(hostCardShown.userId) && others.some((p) => p.id === hostCardShown.userId)
            ? (c) => {
                setHostCardShown(null);
                setTimeout(() => openPrivate({ id: c.userId, nickname: c.nickname }), motion.slow);
              }
            : undefined
        }
      />
      <RequestSheet
        card={askingHost}
        busy={false}
        onClose={() => setAskingHost(null)}
        onConfirm={(c) => {
          setAskingHost(null);
          void requestOneOnOne(c.userId)
            .then((id) => {
              void AsyncStorage.setItem('circles.oneOnOne', id).catch(() => {});
              setAskedId(id);
              setToast(`Asked ${hostName(c)}. If they say yes, you'll go straight to your one-on-one.`);
            })
            .catch((e) => tell('asked', askWords(e, hostName(c))));
        }}
      />
      <RemoveSheet
        person={removePerson}
        onClose={() => setRemovePerson(null)}
        onRemove={(p, reason, alsoReport) => {
          setRemovePerson(null);
          void doHost(p, 'remove', reason, alsoReport);
        }}
      />
      <AppealSheet
        visible={appealOpen}
        onClose={() => setAppealOpen(false)}
        onSend={(text) => {
          setAppealOpen(false);
          if (room)
            void appealRemoval(room.id, text)
              .then(() => setToast('Sent to the Circles team. Thank you.'))
              .catch(() => setToast("That didn't send. Check your connection."));
        }}
      />
      <TurnsSheet
        visible={compose === 'turns'}
        onClose={() => setCompose(null)}
        onPut={(topic, minutes) => {
          setCompose(null);
          // Everyone here, starting with you; people who arrive later join the end.
          const order = [me.id, ...people.filter((p) => !p.isMe).map((p) => p.id)];
          void tableItem.put({ kind: 'turns', topic, minutes }, { order: order.slice(0, 12), index: 0, startedAt: Date.now(), sentAt: Date.now() });
        }}
      />
      <WordsSheet
        visible={compose === 'words'}
        onClose={() => setCompose(null)}
        onPut={(words) => {
          setCompose(null);
          void tableItem.put({ kind: 'words', words }, { index: 0 });
        }}
      />
      <QuizSheet
        visible={compose === 'quiz'}
        onClose={() => setCompose(null)}
        onPut={(question, answers, correct) => {
          setCompose(null);
          void tableItem.put({ kind: 'quiz', question, answers, correct }, { revealed: false });
        }}
      />
      <TableOptionsSheet
        visible={tableOptionsOpen}
        canTakeOff={tableItem.canTakeOff}
        onClose={() => setTableOptionsOpen(false)}
        onTakeOff={() => {
          setTableOptionsOpen(false);
          tableItem.takeOff();
        }}
        onReport={() => {
          setTableOptionsOpen(false);
          const item = tableItem.item;
          setReportPerson(item && !tableItem.mine ? { id: item.by, nickname: item.byName } : null);
          setTimeout(() => setReportOpen(true), motion.slow);
        }}
      />
      <ChatSheet
        visible={chatOpen && connected}
        messages={chat}
        onClose={() => setChatOpen(false)}
        pausedReason={chatPaused}
        onSend={voice.sendChat}
        onTakeBack={voice.takeBack}
        privates={privateChats}
        onPrivate={(p) => {
          setChatOpen(false);
          setTimeout(() => openPrivate(p), motion.slow);
        }}
        onPerson={(p) => {
          setChatOpen(false);
          setProfileFromChat(true);
          // Let the chat slide away first: two sheets can't swap in the same moment on every phone.
          setTimeout(() => openProfile(p), motion.slow);
        }}
      />
      <PrivateChatSheet
        me={me.id}
        person={connected ? privateWith : null}
        room={{
          id: room?.id ?? '',
          here: !!privateWith && others.some((p) => p.id === privateWith.id),
          friend: !!privateWith && friends.has(privateWith.id),
          paused: chatPaused,
        }}
        onClose={() => {
          setPrivateWith(null);
          void lookPrivates();
        }}
        onMore={(p) => {
          setPrivateWith(null);
          setTimeout(() => openProfile(p), motion.slow);
        }}
        onReport={(p, messageId) => {
          setPrivateWith(null);
          setReportPerson(p);
          setReportPrivateOf({ messageId });
          setTimeout(() => setReportOpen(true), motion.slow);
        }}
        onBlock={(p) => {
          setPrivateWith(null);
          setTimeout(() => setToBlock(p), motion.slow);
        }}
        // Their phone looks now instead of in a few seconds. No words go this way.
        onSent={() => privateWith && void publishData('presence', utf8Encode(JSON.stringify({ k: 'private' })), [privateWith.id])}
      />
      <LeaveSheet
        ask={leaveAsk}
        otherHost={leaveAsk === 'support' ? otherHost : null}
        busy={endBusy}
        onClose={() => setLeaveAsk(null)}
        onStepOut={() => {
          setLeaveAsk(null);
          void leaveRoom();
        }}
        onEnd={() => void endNow()}
        onEndSoon={() => {
          setLeaveAsk(null);
          setEnding({ by: me.nickname, at: Date.now() + rules.endRoomSeconds * 1000, mine: true });
          void tellRoom({ k: 'ending', seconds: rules.endRoomSeconds });
        }}
      />
      <HelpModal visible={helpOpen} onClose={() => setHelpOpen(false)} inRoom={connected} byHost={helpByHost} />
      <Sheet visible={!!afterBlock} onClose={() => setAfterBlock(null)}>
        <Text variant="title">{`You're both still in this room`}</Text>
        <Text variant="body" color="textSoft">
          {`You won't hear ${afterBlock?.nickname ?? 'them'} any more. You can also move to another room.`}
        </Text>
        <View style={{ gap: space[3] }}>
          <Button
            label="Move me to another room"
            variant="primary"
            onPress={() => {
              setAfterBlock(null);
              void moveToAnotherRoom();
            }}
          />
          <Button label="Stay for now" variant="quiet" onPress={() => setAfterBlock(null)} />
        </View>
      </Sheet>
    </>
  );

  // Minimised and something changed that needs you (removed, the room ended, the connection dropped):
  // open the room again so you see it.
  const needsYou =
    (!connected && status !== 'connecting') || phase === 'countdown' || phase === 'finishing' || !!ending || (!!session && !session.paused && !session.danger && session.left <= 120);
  useEffect(() => {
    if (minimised && needsYou) onExpand();
  }, [minimised, needsYou, onExpand]);
  useEffect(() => {
    onCanMinimise(connected);
  }, [connected, onCanMinimise]);

  if (minimised) {
    return (
      <MiniRoomBar
        title={title}
        here={people.length}
        mic={micState}
        onOpen={onExpand}
        onMic={micPress}
      />
    );
  }

  if (gameView) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <GameModeProvider value={gameEnv}>{gameView}</GameModeProvider>
        {sheets}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space[1],
          paddingHorizontal: space.gutter,
          minHeight: size.minTarget,
        }}
      >
        {/* Rooms: ⌄ · room name · ⋯ · Report. Report stays one tap away (report-and-block.md). */}
        {connected ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Minimise the room. You stay in it"
            onPress={onMinimise}
            style={{ minHeight: size.minTarget, minWidth: size.minTarget, alignItems: 'center', justifyContent: 'center' }}
          >
            <ChevronDown size={size.icon} color={colors.textSoft} strokeWidth={size.iconStroke} />
          </Pressable>
        ) : null}
        <Text variant="heading" accessibilityRole="header" numberOfLines={1} style={{ flex: 1 }}>
          {title}
        </Text>
        {connected ? (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="More: room info, invite, rules and help"
              onPress={() => setMenuOpen(true)}
              style={{ minHeight: size.minTarget, minWidth: size.minTarget, alignItems: 'center', justifyContent: 'center' }}
            >
              <MoreHorizontal size={size.icon} color={colors.textSoft} strokeWidth={size.iconStroke} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Report"
              onPress={() => {
                setReportPerson(null);
                setReportOpen(true);
              }}
              style={{ minHeight: size.minTarget, minWidth: size.minTarget, alignItems: 'center', justifyContent: 'center' }}
            >
              <Flag size={size.icon} color={colors.textSoft} strokeWidth={size.iconStroke} />
            </Pressable>
          </>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: space.gutter, paddingBottom: space[5], gap: space[5] }}>
        <View style={{ gap: space[3] }}>
          {oneOnOne && session ? (
            <Text variant="bodyStrong" color="textSoft" style={{ fontVariant: ['tabular-nums'] }}>
              {session.danger ? 'No time limit tonight' : phase === 'waiting' ? `${Math.max(1, Math.round(session.left / 60))} minutes. The clock starts when you're both here` : session.paused ? `${clock(Math.max(0, session.left))} left. The clock has stopped` : `${clock(Math.max(0, session.left))} left`}
            </Text>
          ) : impostorOn && impostor.round ? (
            <Text variant="bodyStrong" color="textSoft">{`Round ${impostor.round.number} of ${ROUNDS_PER_GAME}`}</Text>
          ) : mood || topic || lookAfter || (isSupport && hostPresent) ? (
            <View style={{ flexDirection: 'row', gap: space[2], flexWrap: 'wrap' }}>
              {mood ? <Chip Icon={mood.Icon} label={mood.label} fg={mood.fg} bg={mood.bg} /> : null}
              {topic ? <Chip Icon={Hash} label={topic} fg={colors.textSoft} bg={colors.raised} /> : null}
              {iAmHost ? (
                <Chip Icon={Shield} label="You're the host" fg={colors.emberText} bg={colors.emberSoft} />
              ) : iStarted ? (
                <Chip Icon={Shield} label="You look after this room" fg={colors.textSoft} bg={colors.raised} />
              ) : isSupport && hostPresent ? (
                <Chip Icon={Shield} label="Trained host" fg={colors.live} bg={colors.liveSoft} />
              ) : null}
            </View>
          ) : null}
        </View>

        {status === 'removed' ? (
          <RemovedNotice reason={REMOVAL_REASONS.find((r) => r.id === (voice.removedReason ?? removedFor)) ?? null} />
        ) : (
          <BackFromGame back={backFromGame}>
            {table ?? (
              <RoomCircle
                people={people}
                capacity={room?.capacity}
                emptyHint={status === 'connecting' ? 'Finding your room' : undefined}
                centre={
                  countdown !== null && phase === 'countdown' ? (
                    <CountdownRing seconds={countdown} caption="until it closes" />
                  ) : phase === 'waiting' && !isSupport ? (
                    <>
                      <Text variant="heading" center>
                        {room?.door === 'play' ? 'Waiting for players' : 'Waiting for people'}
                      </Text>
                      <Text variant="meta" color="textMeta" center>
                        {`${people.length} of ${room?.capacity ?? people.length}`}
                      </Text>
                    </>
                  ) : undefined
                }
                onSeatPress={onSeat}
                onEmptyPress={canInvite ? invite : undefined}
              />
            )}
          </BackFromGame>
        )}

        {connected && voice.audioBlocked && others.length > 0 ? (
          <Button label="Turn on sound" onPress={() => void voice.unblockAudio()} />
        ) : null}

        {/* Alone in a room: inviting is the one useful thing to do. */}
        {connected && phase === 'waiting' && !isSupport && canInvite ? <Button label="Invite friends" variant="primary" onPress={invite} /> : null}

        {backToGame ? <Button label="Back to the game" onPress={backToGame} /> : null}

        {connected && tabNoteOpen ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], backgroundColor: colors.surface, borderRadius: radius.small, padding: space[3] }}>
            <Text variant="meta" color="textSoft" style={{ flex: 1 }}>
              Keep this tab open. If your screen locks, the sound may stop.
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Dismiss"
              onPress={() => setTabNoteOpen(false)}
              style={{ width: size.iconButton, height: size.iconButton, alignItems: 'center', justifyContent: 'center' }}
            >
              <X size={size.iconMeta} color={colors.textSoft} strokeWidth={size.iconStroke} />
            </Pressable>
          </View>
        ) : null}

        {photosBusy ? (
          <Text variant="meta" color="textSoft" center accessibilityLiveRegion="polite">
            Getting your photos ready…
          </Text>
        ) : null}

        {status === 'reconnecting' ? (
          <Text variant="meta" color="textSoft" center accessibilityLiveRegion="polite">
            Reconnecting. Hang on.
          </Text>
        ) : null}

        {message ? (
          <View style={{ gap: space[2] }} accessibilityLiveRegion="polite">
            <Text variant="title" center>
              {message.title}
            </Text>
            <Text variant="body" color="textSoft" center>
              {message.body}
            </Text>
          </View>
        ) : null}

        {/* Only when it matters, and only something a person can use. */}
        {status === 'connected' && open && (quality === 'poor' || quality === 'lost') ? (
          <Text variant="meta" color="textSoft" center accessibilityLiveRegion="polite">
            Your connection is weak. Others may miss some of what you say.
          </Text>
        ) : null}

        {isSupport ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Need more than a chat tonight? Get help"
            onPress={onOpenHelp}
            style={{ minHeight: size.buttonSecondary + space[1], flexDirection: 'row', alignItems: 'center', gap: space[3] }}
          >
            <Heart size={size.icon} color={colors.helpIcon} strokeWidth={size.iconStroke} />
            <Text variant="body" color="textSoft" style={{ flex: 1 }}>
              Need more than a chat tonight?
            </Text>
            <Text variant="bodyStrong" style={{ textDecorationLine: 'underline' }}>
              Get help
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>

      <View style={{ paddingHorizontal: space.gutter, paddingBottom: space[4], gap: space[3] }}>
        {bars}
        <Toast message={toast} onDone={clearToast} />
        {connected ? (
          <>
            {phase === 'countdown' && !isSupport ? (
              <Button label="Move me to another room" variant="primary" onPress={() => void moveToAnotherRoom()} />
            ) : null}
            {lookAfter && hands.length > 0 ? (
              // The whole strip is one button: "2 hands up. See hands" (room-host-view.md › Accessibility).
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${hands.length} ${hands.length === 1 ? 'hand' : 'hands'} up. See hands`}
                onPress={() => setHandsOpen(true)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], backgroundColor: colors.surface, borderRadius: radius.card, padding: space[3], minHeight: size.buttonPrimary }}
              >
                <Text variant="bodyStrong">{`${hands.length} ${hands.length === 1 ? 'hand' : 'hands'} up`}</Text>
                <View style={{ flexDirection: 'row', flex: 1 }}>
                  {hands.slice(0, 3).map((p, i) => (
                    <View key={p.id} style={{ marginLeft: i === 0 ? 0 : -space[2] }}>
                      <Avatar userId={p.id} nickname={p.nickname} diameter={size.avatarBadge + space[2]} />
                    </View>
                  ))}
                </View>
                <Text variant="metaStrong" style={{ textDecorationLine: 'underline' }}>
                  See hands
                </Text>
              </Pressable>
            ) : null}
            <View style={{ flexDirection: 'row', gap: space[3] }}>
              {lookAfter ? (
                  <RowButton Icon={Hand} label="Hands" badge={hands.length} onPress={() => setHandsOpen(true)} />
                ) : (
                  handButton
                )}
              <RowButton
                Icon={MessageCircle}
                label="Chat"
                badge={unread}
                onPress={() => setChatOpen(true)}
              />
              {tableAction}
              {phase === 'countdown' ? (
                <Button label="Leave" variant="quiet" onPress={askLeave} style={{ flex: 1 }} />
              ) : (
                <RowButton Icon={LogOut} label="Leave" danger onPress={askLeave} />
              )}
            </View>
            {phase !== 'countdown' ? (
              <MicControl state={micState} pausedReason={pausedReason} onPress={micPress} />
            ) : null}
          </>
        ) : status === 'connecting' ? (
          <>
            <Button label="Finding your room" variant="primary" loading onPress={() => {}} />
            <Button label="Cancel" variant="quiet" onPress={() => void leaveRoom()} />
          </>
        ) : (
          <>
            {status === 'removed' ? (
              <>
                <Button label="Back to Home" variant="primary" onPress={() => onLeft(null)} />
                {room ? <Button label="This wasn't fair" variant="quiet" onPress={() => setAppealOpen(true)} /> : null}
              </>
            ) : status === 'noHost' ? (
              <Button label="Get help now" variant="primary" onPress={onOpenHelp} />
            ) : (status === 'full' || status === 'ended') && request.kind === 'join' ? (
              <Button label="Find me another room" variant="primary" onPress={() => onMove({ kind: 'match', door: room?.door === 'play' || (request.kind === 'join' && request.door === 'play') ? 'play' : 'talk', mood: null })} />
            ) : status !== 'paused' && status !== 'idle' && status !== 'tooMany' && status !== 'badTitle' ? (
              // A room you started is rejoined, not started again.
              <Button
                label={status === 'dropped' && oneOnOne ? 'Go back to your session' : status === 'dropped' ? 'Go back in' : 'Try again'}
                variant="primary"
                // Dropped out: back into the same room, where your seat in the game is kept.
                onPress={() =>
                  onMove(room && request.kind !== 'join' && (request.kind === 'create' || status === 'dropped') ? { kind: 'join', roomId: room.id } : request)
                }
              />
            ) : null}
            {status !== 'removed' ? <Button label="Back" variant="quiet" onPress={() => onLeft(voice.lastSummary)} /> : null}
          </>
        )}
      </View>

      {sheets}
    </SafeAreaView>
  );
}

// Whether this person is playing the game on the table, only watching it, or it's over.
function tableGameStatus(game: GameId, g: unknown, me: string): 'playing' | 'watching' | 'over' {
  if (!g) return 'watching';
  if (game === 'draughts' || game === 'chess') {
    const x = g as DraughtsGame | ChessGame;
    if (x.winner) return 'over';
    return x.teams.sun.includes(me) || x.teams.sky.includes(me) ? 'playing' : 'watching';
  }
  if (game === 'whot') {
    const x = g as WhotPublic;
    if (x.winner) return 'over';
    return x.players.includes(me) ? 'playing' : 'watching';
  }
  const x = g as MafiaPublic;
  if (x.phase === 'over') return 'over';
  return x.players.includes(me) && !x.out.includes(me) ? 'playing' : 'watching';
}

// Room bottom row button: 56 tall, radius 20, icon over a tiny label (design direction › Room bottom row).
// The game tapped on Let's play, while it hasn't started yet.
function wantedGameName(request: RoomRequest): string | undefined {
  const game = request.kind === 'match' ? request.game : undefined;
  if (!game) return undefined;
  return game === 'ludo' ? 'Ludo' : game === 'impostor' ? 'Find the Impostor' : GAMES[game]?.name;
}

// The room while you browse the app: its name, how many are here, your mic, and a tap to go back in.
function MiniRoomBar({
  title,
  here,
  mic,
  onOpen,
  onMic,
}: {
  title: string;
  here: number;
  mic: MicState;
  onOpen: () => void;
  onMic: () => void;
}) {
  const colors = useColors();
  const live = mic === 'live';
  // Only a mic that can be switched here: paused, blocked or not-yet-allowed mics are handled in the room.
  const canSwitch = mic === 'live' || mic === 'muted';
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space[2],
        marginHorizontal: space[2],
        marginBottom: space[2],
        paddingLeft: space[4],
        backgroundColor: colors.raised,
        borderRadius: radius.card,
        minHeight: size.buttonPrimary,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${here} here. Open the room`}
        onPress={onOpen}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: size.minTarget }}
      >
        {live ? <View style={{ width: space[2], height: space[2], borderRadius: radius.pill, backgroundColor: colors.live }} /> : null}
        <View style={{ flex: 1 }}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {title}
          </Text>
          <Text variant="meta" color="textSoft" numberOfLines={1}>
            {`${here} here · ${live ? "You're live" : mic === 'away' ? 'Reconnecting' : mic === 'muted' ? "You're muted" : 'Mic off'}`}
          </Text>
        </View>
        <ChevronUp size={size.icon} color={colors.textSoft} strokeWidth={size.iconStroke} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={live ? "You're live. Tap to mute" : canSwitch ? "You're muted. Tap to talk" : 'Mic off. Open the room to turn it on'}
        accessibilityState={{ disabled: !canSwitch }}
        disabled={!canSwitch}
        onPress={onMic}
        style={{
          width: size.buttonPrimary,
          height: size.buttonPrimary,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: canSwitch ? 1 : opacity.disabled,
        }}
      >
        {live ? (
          <Mic size={size.icon} color={colors.live} strokeWidth={size.iconStroke} />
        ) : (
          <MicOff size={size.icon} color={colors.textSoft} strokeWidth={size.iconStroke} />
        )}
      </Pressable>
    </View>
  );
}

function RowButton({
  Icon,
  label,
  onPress,
  badge = 0,
  active = false,
  disabled = false,
  danger = false,
}: {
  Icon: typeof LogOut;
  label: string;
  onPress: () => void;
  // On, like a raised hand: ember badge colours (design direction › emberSoft / emberText).
  active?: boolean;
  // Raise hand while you're already talking: nothing to ask for.
  disabled?: boolean;
  // A small count in the corner, e.g. unread chat messages.
  badge?: number;
  // Leave: the exit for good, in the danger colour.
  danger?: boolean;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={badge > 0 ? `${label}, ${badge} new` : label}
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        flex: 1,
        height: size.buttonPrimary,
        borderRadius: radius.card,
        backgroundColor: active ? colors.emberSoft : colors.surface,
        opacity: disabled ? opacity.disabled : 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: space[1],
      }}
    >
      <Icon size={size.icon} color={active ? colors.emberText : danger ? colors.danger : colors.textSoft} strokeWidth={size.iconStroke} />
      <Text variant="tiny" color={active ? 'emberText' : danger ? 'danger' : 'textSoft'}>
        {label}
      </Text>
      {badge > 0 ? (
        <View
          style={{
            position: 'absolute',
            top: space[1],
            right: space[2],
            minWidth: size.avatarBadge,
            height: size.avatarBadge,
            paddingHorizontal: space[1],
            borderRadius: radius.pill,
            backgroundColor: colors.emberSoft,
            borderWidth: border.seatRing,
            borderColor: colors.surface,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text variant="tiny" color="emberText">
            {badge > 9 ? '9+' : String(badge)}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

// "You were removed from this room" (removed-warned-suspended.md › 1): what happened, which rule, and
// what they can do now. Firm, calm, never shaming.
function RemovedNotice({ reason }: { reason: { title: string; rule: string } | null }) {
  const colors = useColors();
  return (
    <View style={{ gap: space[4], alignItems: 'center', paddingTop: space[5] }} accessibilityLiveRegion="polite">
      <View
        style={{
          width: size.avatarRoom,
          height: size.avatarRoom,
          borderRadius: radius.pill,
          backgroundColor: colors.dangerSoft,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <LogOut size={size.icon} color={colors.danger} strokeWidth={size.iconStroke} />
      </View>
      <Text variant="title" center accessibilityRole="header">
        You were removed from this room
      </Text>
      {reason ? (
        <>
          <Text variant="body" color="textSoft" center>
            {`The host removed you for: ${reason.title}.`}
          </Text>
          <View style={{ alignSelf: 'stretch', backgroundColor: colors.surface, borderRadius: radius.card, padding: space[4] }}>
            <Text variant="bodyStrong">{reason.rule}</Text>
          </View>
        </>
      ) : null}
      <Text variant="body" color="textSoft" center>
        {"You can't rejoin this room, but you can join others."}
      </Text>
    </View>
  );
}
