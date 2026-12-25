import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, BackHandler, Linking, Platform, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
// One file per weight, so only the three weights Circles uses are bundled (not all eighteen).
import { Nunito_400Regular } from '@expo-google-fonts/nunito/400Regular';
import { Nunito_700Bold } from '@expo-google-fonts/nunito/700Bold';
import { Nunito_800ExtraBold } from '@expo-google-fonts/nunito/800ExtraBold';
import type { Session } from '@supabase/supabase-js';
import { Button } from './src/components/Button';
import { SomethingWrong } from './src/components/SomethingWrong';
import { Text } from './src/components/Text';
import { EMAIL_ENABLED, missingConfig } from './src/config';
import { HereProvider } from './src/rooms/here';
import { stepBack } from './src/lib/backStep';
import { supabase } from './src/lib/supabase';
import { useProfile } from './src/lib/useProfile';
import { isAdult, realEmail } from './src/lib/validation';
import { PasswordScreen } from './src/screens/PasswordScreen';
import { AddEmailFlow } from './src/screens/AddEmailFlow';
import { AgeScreen } from './src/screens/AgeScreen';
import { ConfigMissingScreen } from './src/screens/ConfigMissingScreen';
import { NicknameScreen, PickLookScreen } from './src/screens/NicknameScreen';
import { afterSignUp } from './src/screens/SignUpScreen';
import { clearUnderAge, rememberUnderAge, underAgeUntil } from './src/lib/underAge';
import { RoomScreen } from './src/screens/RoomScreen';
import { BlockedScreen, EditProfileScreen, HelpContactScreen, ManageAccountScreen, NotificationsScreen } from './src/screens/MePages';
import { PrivateChatScreen } from './src/screens/PrivateChatScreen';
import { myPrivateChats, type PrivatePerson } from './src/lib/privateChat';
import { ActivityScreen } from './src/screens/ActivityScreen';
import { WatchScreen } from './src/screens/home/WatchScreen';
import { HostApplyScreen } from './src/screens/HostApplyScreen';
import { AlertsScreen } from './src/screens/AlertsScreen';
import { DangerSheet } from './src/components/DangerSheet';
import { teamAlerts, type Danger } from './src/lib/danger';
import { HostToolsScreen } from './src/screens/HostToolsScreen';
import { AfterRoomScreen } from './src/screens/AfterRoomScreen';
import { PausedScreen } from './src/screens/PausedScreen';
import { TeamNoteScreen } from './src/screens/TeamNoteScreen';
import { HomeScreen, type DoorName } from './src/screens/home/HomeScreen';
import { LearnScreen } from './src/screens/home/LearnScreen';
import { MeScreen } from './src/screens/home/MeScreen';
import { PlayDoorScreen } from './src/screens/home/PlayDoorScreen';
import { SupportDoorScreen } from './src/screens/home/SupportDoorScreen';
import { StartScreen, type StartWhen } from './src/screens/StartScreen';
import { GroupScreen } from './src/screens/GroupScreen';
import { TITLE_MAX } from './src/rooms/start';
import { canGoIn, type Group } from './src/rooms/schedule';
import { clearReminders, onReminderTap } from './src/lib/reminders';
import { forgetPush, registerPush } from './src/lib/push';
import { LearnSubjectScreen } from './src/screens/home/LearnSubjectScreen';
import { TalkDoorScreen } from './src/screens/home/TalkDoorScreen';
import { myBan, myTeamNotes, type Ban, type TeamNote } from './src/lib/safety';
import { deleteMyAccount, type RoomInfo, type RoomRequest } from './src/rooms/api';
import { LegalModal } from './src/components/LegalModal';
import { PRIVACY, TERMS } from './src/content/legal';
import { parseLink, type LinkTarget } from './src/lib/links';
import type { RoomSummary } from './src/voice/useVoiceRoom';
import { SignInFlow } from './src/screens/SignInFlow';
import { TabBar, TabsProvider, type Tab } from './src/navigation/TabBar';
import { ExploreScreen } from './src/screens/tabs/ExploreScreen';
import { GroupsScreen } from './src/screens/tabs/GroupsScreen';
import { askFirst } from './src/lib/ask';
import { forgetHere, forgetVisits, hereAfterRefresh, rememberHere, rememberVisit } from './src/lib/roomHistory';
import { forgetInvitationsSeen, hasNewInvitations, myInvitations } from './src/rooms/invitations';
import { UnderAgeScreen } from './src/screens/UnderAgeScreen';
import { AlertTriangle } from 'lucide-react-native';
import { border, size, space, useColors } from './src/theme';

function Centered({ children }: { children?: React.ReactNode }) {
  const colors = useColors();
  return (
    <View
      style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: space.gutter, gap: space[4] }}
    >
      {children ?? <ActivityIndicator color={colors.textMeta} />}
    </View>
  );
}

// Starting up. On a dead connection that would be a blank page, so after a few seconds it says so.
const SLOW_MS = 6000;
function Starting({ onRetry }: { onRetry: () => void }) {
  const [slow, setSlow] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    setSlow(false);
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, [tries]);
  if (!slow) return <Centered />;
  return (
    <Centered>
      <Text variant="body" color="textSoft" center>
        {"This is taking a while. Check that you're online."}
      </Text>
      <Button
        label="Try again"
        onPress={() => {
          setTries((n) => n + 1);
          onRetry();
        }}
      />
    </Centered>
  );
}

// Logging out (or after deleting the account): this account's room history and reminders leave the phone too.
function signOut() {
  void supabase.auth
    .getSession()
    .then(async ({ data }) => {
      if (data.session) await forgetPush();
      if (data.session) await forgetVisits(data.session.user.id);
      if (data.session) await forgetInvitationsSeen(data.session.user.id);
      await clearReminders(data.session?.user.id ?? null);
    })
    .finally(() => void supabase.auth.signOut());
}

// A plain message with one button.
function tell(title: string, body: string) {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') window.alert(`${title}\n\n${body}`);
    return;
  }
  Alert.alert(title, body);
}

function confirmDeleteAccount() {
  askFirst(
    'Delete your account?',
    'Your nickname, friends and everything tied to your account will be deleted. This can’t be undone.',
    'Delete',
    () =>
      void deleteMyAccount()
        .then(signOut)
        .catch(() => tell("We couldn't delete it", "Check that you're online, then try again.")),
    'Keep my account',
  );
}

// Always asks (docs/me-page-spec.md). You log back in with your nickname and password.
function confirmSignOut(nickname?: string) {
  askFirst(nickname ? `Log out of ${nickname}?` : 'Log out?', 'You can log back in with your nickname and password.', 'Log out', signOut);
}

type Screen =
  | { name: 'home' }
  | { name: 'door'; door: DoorName }
  | { name: 'me'; notice?: string }
  | { name: 'explore' }
  | { name: 'groups'; notice?: string; show?: 'friends' | 'groups' }
  | { name: 'group'; groupId: string; first?: Group; from: 'explore' | 'groups' }
  // Your messages with a friend, from People.
  | { name: 'chat'; person: PrivatePerson }
  | { name: 'addEmail' }
  | { name: 'password' }
  | {
      name: 'start';
      door: 'talk' | 'play' | 'learn';
      subject?: string;
      draft?: Extract<RoomRequest, { kind: 'create' }>;
      // Opened from a tab page (Back returns there, and Talk or Play can be chosen).
      from?: 'explore' | 'groups';
      when?: StartWhen;
    }
  | { name: 'learn'; subject: string }
  | { name: 'after'; summary: RoomSummary; oneOnOneId?: string }
  | { name: 'hostApply'; from: 'support' | 'hosting' }
  | { name: 'hosting' }
  | { name: 'editProfile' }
  | { name: 'notifications' }
  | { name: 'alerts' }
  | { name: 'blocked' }
  // From Me, or from the under-18 page with a message begun.
  | { name: 'helpContact'; draft?: string }
  | { name: 'manageAccount' }
  | { name: 'activity' }
  | { name: 'age'; then: RoomRequest | 'hostApply' }
  | { name: 'under18' }
  | { name: 'look' };

// Joining another room while minimised in one leaves it, so it asks first (Alert does nothing on web).
function confirmLeaveFor(then: () => void) {
  const title = 'Leave this room and join another?';
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.confirm(title)) then();
    return;
  }
  Alert.alert(title, undefined, [
    { text: 'Stay', style: 'cancel' },
    { text: 'Leave and join', onPress: then },
  ]);
}

// The one-on-one to ask "How was it?" about: only the person who was helped is asked, never the host.
function rateId(request: RoomRequest, summary: RoomSummary, meId: string): string | undefined {
  if (request.kind === 'join' && request.oneOnOneId) return request.oneOnOneId;
  return summary.room.oneOnOne && summary.room.sessionId && summary.seen.some((p) => p.isHost && p.id !== meId) ? summary.room.sessionId : undefined;
}

// Back from a page opened in Rooms or People: People opens on Groups, where it came from.
function backTo(from: 'explore' | 'groups'): Screen {
  return from === 'groups' ? { name: 'groups', show: 'groups' } : { name: 'explore' };
}

// Signed in: date of birth first, then a nickname, then the house. Nobody reaches a room without both.
function SignedIn({
  session,
  recovering,
  pendingRequest,
  onPendingUsed,
}: {
  session: Session;
  // Signed in from a password reset email: ask for the new password first.
  recovering: boolean;
  // A room to open as soon as the person is ready (from a room link).
  pendingRequest: RoomRequest | null;
  onPendingUsed: () => void;
}) {
  const { state, reload } = useProfile(session.user.id);
  const [screen, setScreen] = useState<Screen>(
    recovering ? { name: 'password' } : afterSignUp.pickLook ? { name: 'look' } : { name: 'home' },
  );
  // Asked once, right after signing up.
  useEffect(() => {
    afterSignUp.pickLook = false;
  }, []);
  // The room you're in. It stays connected while minimised: a small bar above the tabs, so you can
  // browse and still hear everyone. `roomShown` is false while minimised.
  const [active, setActive] = useState<{ request: RoomRequest; visit: number } | null>(null);
  const [roomShown, setRoomShown] = useState(false);
  const [canMinimise, setCanMinimise] = useState(false);
  // The room you're in is remembered the moment you're in it, not only when you leave, so a refresh or a
  // closed app never loses it (on this phone only, never support rooms).
  const [hereId, setHereId] = useState<string | null>(null);
  // The night it belongs to, when it's a room of the nightly hour.
  const [hereNight, setHereNight] = useState<string | null>(null);
  const onHere = useCallback(
    (room: RoomInfo) => {
      setHereId(room.id);
      setHereNight(room.nightlyId ?? null);
      rememberHere(session.user.id, room);
      void rememberVisit(session.user.id, room);
    },
    [session.user.id],
  );
  const insets = useSafeAreaInsets();
  // The age is asked inside the app, before the first room (Sammy, 2026-10-12): rooms are live voice
  // with strangers, so 18+ (CLAUDE.md, Never list). The room server checks it too.
  const dobRef = useRef<string | null>(null);
  dobRef.current = state.status === 'ready' ? state.profile.dateOfBirth ?? null : null;
  // Under 18 answered on this phone before (any account): rooms stay closed until their 18th birthday.
  const underAgeRef = useRef(0);
  // Straight in: a link, a reminder, or a room moving you on ("Move me to another room").
  const goToRoom = useCallback((request: RoomRequest) => {
    const dob = dobRef.current;
    if (underAgeRef.current > Date.now()) return setScreen({ name: 'under18' });
    if (!dob) return setScreen({ name: 'age', then: request });
    if (!isAdult(new Date(dob))) return setScreen({ name: 'under18' });
    setActive({ request, visit: Date.now() });
    setRoomShown(true);
  }, []);
  // Answered the age question: on into the room, or the kind "rooms are for adults" page.
  const dobNow = state.status === 'ready' ? state.profile.dateOfBirth : null;
  useEffect(() => {
    void (dobNow && isAdult(new Date(dobNow)) ? clearUnderAge(session.user.id) : Promise.resolve())
      .then(underAgeUntil)
      .then((until) => (underAgeRef.current = until));
  }, [dobNow, session.user.id]);
  // Under 18, answered on any page that asks (starting something, joining a group, a one-on-one).
  const minorNow = !!dobNow && !isAdult(new Date(dobNow));
  const askedElsewhere = screen.name === 'start' || screen.name === 'group' || screen.name === 'door';
  useEffect(() => {
    if (!minorNow || !dobNow || !askedElsewhere) return;
    void rememberUnderAge(dobNow, session.user.id).then(() => underAgeUntil().then((until) => (underAgeRef.current = until)));
  }, [minorNow, dobNow, askedElsewhere, session.user.id]);
  useEffect(() => {
    if (screen.name !== 'age' || !dobNow) return;
    if (isAdult(new Date(dobNow))) {
      const then = screen.then;
      if (then === 'hostApply') {
        setScreen({ name: 'hostApply', from: 'hosting' });
        return;
      }
      setScreen({ name: 'home' });
      goToRoom(then);
    } else {
      void rememberUnderAge(dobNow, session.user.id).then(() => underAgeUntil().then((until) => (underAgeRef.current = until)));
      setScreen({ name: 'under18' });
    }
  }, [screen, dobNow, goToRoom, session.user.id]);
  // From a page while minimised in a room: joining another leaves this one, so ask first.
  const activeNow = useRef(active);
  activeNow.current = active;
  const hereNow = useRef(hereId);
  hereNow.current = hereId;
  const nightNow = useRef(hereNight);
  nightNow.current = hereNight;
  const openRoom = useCallback(
    (request: RoomRequest) => {
      if (!activeNow.current) return goToRoom(request);
      // The room you're already in: just open it again.
      if (request.kind === 'join' && request.roomId === hereNow.current) return setRoomShown(true);
      if (request.kind === 'scheduled' && request.scheduledId === nightNow.current) return setRoomShown(true);
      confirmLeaveFor(() => goToRoom(request));
    },
    [goToRoom],
  );
  const [ban, setBan] = useState<Ban | null>(null);
  // A room link waits until we know whether the account is paused.
  const [banChecked, setBanChecked] = useState(false);
  const checkNotes = useRef<() => void>(() => {});
  // A reminder tapped on the lock screen: its room opens once the person is ready, like a link.
  const [reminderRequest, setReminderRequest] = useState<RoomRequest | null>(null);
  const colors = useColors();
  // Each main page registers how to scroll itself to the top, for a second tap on its tab.
  const scrollers = useRef(new Map<Tab, () => void>());
  const tabs = useMemo(
    () => ({
      register: (t: Tab, toTop: () => void) => {
        scrollers.current.set(t, toTop);
        return () => {
          if (scrollers.current.get(t) === toTop) scrollers.current.delete(t);
        };
      },
    }),
    [],
  );

  useEffect(
    () =>
      onReminderTap(
        (scheduledId, startsAt) => {
          // Before it opens (the reminder comes 15 minutes early): Groups, where Next up shows Go in when it's time.
          if (startsAt && !canGoIn(startsAt)) setScreen((now) => (now.name === 'after' ? now : { name: 'groups', show: 'groups' }));
          else setReminderRequest({ kind: 'scheduled', scheduledId });
        },
        () => setScreen((now) => (now.name === 'after' ? now : { name: 'groups', show: 'groups' })),
        (kind, data) => {
          // Shown over everything as soon as they're not in a room.
          if (kind === 'team_note') return checkNotes.current();
          // A room you're in is minimised, never left, so the message shows.
          if (kind === 'message') setRoomShown(false);
          setScreen((now) =>
            now.name === 'after'
              ? now
              : kind === 'message'
                ? typeof data.from === 'string' && typeof data.name === 'string'
                  ? { name: 'chat', person: { id: data.from, nickname: data.name } }
                  : { name: 'groups', show: 'friends' }
              : kind === 'one_on_one_request'
                ? { name: 'hosting' }
                : kind === 'people_here'
                  ? { name: 'explore' }
                  : { name: 'door', door: 'support' },
          );
        },
        // Over whatever is open: a room is minimised, never left.
        () => {
          setRoomShown(false);
          setScreen({ name: 'alerts' });
        },
      ),
    [],
  );

  useEffect(() => {
    void myBan()
      .then(setBan)
      .catch(() => {})
      .finally(() => setBanChecked(true));
  }, []);

  // Notes from the Circles team (a warning, an answer): one at a time, before anything else, but never in the
  // middle of a room. Looked for when Circles opens or comes back, and after a room.
  const [notes, setNotes] = useState<TeamNote[]>([]);
  checkNotes.current = () =>
    void myTeamNotes()
      .then(setNotes)
      .catch(() => {});
  useEffect(() => {
    checkNotes.current();
    const sub = AppState.addEventListener('change', (now) => {
      if (now !== 'active') return;
      checkNotes.current();
      void myBan()
        .then(setBan)
        .catch(() => {});
    });
    return () => sub.remove();
  }, []);

  // Opened from a room link: go to that room once they have a nickname (the age is asked on the way).
  const ready = state.status === 'ready' && !!state.profile.nickname && banChecked && !ban;
  // A link opened while in a room, or on the after-room screen, waits until they're back home:
  // nobody is pulled out of a room without choosing to leave.
  const busy = !!active || screen.name === 'after';
  useEffect(() => {
    if (!ready || busy || !pendingRequest) return;
    goToRoom(pendingRequest);
    onPendingUsed();
  }, [ready, busy, pendingRequest, onPendingUsed, goToRoom]);
  // Web: refreshed while in a room. You land back in it, mic off as always.
  const refreshChecked = useRef(false);
  useEffect(() => {
    if (!ready || refreshChecked.current) return;
    refreshChecked.current = true;
    const here = pendingRequest || busy ? null : hereAfterRefresh(session.user.id);
    if (here) goToRoom({ kind: 'join', roomId: here.roomId, ...(here.door === 'learn' ? {} : { door: here.door }) });
  }, [ready, busy, pendingRequest, session.user.id, goToRoom]);
  // Once ready: this phone's address for invitation alerts, if notifications are already allowed.
  useEffect(() => {
    if (!ready) return;
    void registerPush();
    // Allowed later in the phone's settings: picked up when Circles comes back.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void registerPush();
    });
    return () => sub.remove();
  }, [ready]);

  // Danger was pressed: the page opens over everything, and stays when blocking takes you out of the room.
  const [danger, setDanger] = useState<Danger | null>(null);
  // The Circles team: how many danger alerts nobody has opened or dealt with. Null for everyone else.
  const [teamOpen, setTeamOpen] = useState<{ unseen: number; open: number } | null>(null);
  const onAlerts = screen.name === 'alerts';
  useEffect(() => {
    if (!ready) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const check = () =>
      void teamAlerts()
        .then((list) => {
          setTeamOpen(list && { unseen: list.filter((a) => !a.seen && !a.done && !a.mistake).length, open: list.filter((a) => !a.done && !a.mistake).length });
          // Everyone else is asked once, not every 15 seconds.
          if (!list && timer) clearInterval(timer);
        })
        .catch(() => {});
    check();
    timer = setInterval(check, 15_000);
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [ready, onAlerts]);

  // The dot on the Groups tab: a new invitation since Groups was last opened, or a friend's message you
  // haven't read. Checked every half a minute.
  const [groupsDot, setGroupsDot] = useState(false);
  const clearGroupsDot = useCallback(() => setGroupsDot(false), []);
  const onGroups = screen.name === 'groups';
  useEffect(() => {
    if (!ready || onGroups) return;
    const check = () =>
      void Promise.all([
        myInvitations().then((list) => hasNewInvitations(session.user.id, list)),
        myPrivateChats().then((list) => (list ?? []).some((c) => c.friend && c.unread > 0), () => false),
      ])
        .then(([invited, written]) => setGroupsDot(invited || written))
        .catch(() => {});
    check();
    const timer = setInterval(check, 30_000);
    return () => clearInterval(timer);
  }, [ready, onGroups, session.user.id]);

  useEffect(() => {
    if (!ready || busy || !reminderRequest) return;
    goToRoom(reminderRequest);
    setReminderRequest(null);
  }, [ready, busy, reminderRequest, goToRoom]);

  // Android back button: back to Home from any page. In a room it minimises, so voice isn't lost by accident.
  const goBack = useRef<() => boolean>(() => false);
  useEffect(() => {
    goBack.current = () => {
      // In a room: minimise while connected; on its other screens (ended, no host…) do nothing, as before.
      if (roomShown && active) {
        if (canMinimise) setRoomShown(false);
        return true;
      }
      if (stepBack()) return true;
      // Minimised on Home: stay in the app, so the room isn't cut off.
      if (screen.name === 'home') return !!active;
      // Back returns to where you came from.
      if (screen.name === 'start' && screen.from) setScreen(backTo(screen.from));
      else if (screen.name === 'group') setScreen(backTo(screen.from));
      else if (screen.name === 'chat') setScreen({ name: 'groups', show: 'friends' });
      else if (screen.name === 'start')
        setScreen(screen.door === 'learn' ? { name: 'learn', subject: screen.subject ?? '' } : { name: 'door', door: screen.door });
      else if (screen.name === 'learn') setScreen({ name: 'door', door: 'learn' });
      else if (['addEmail', 'password', 'hosting', 'editProfile', 'notifications', 'alerts', 'blocked', 'helpContact', 'manageAccount'].includes(screen.name)) setScreen({ name: 'me' });
      else if (screen.name === 'hostApply') setScreen(screen.from === 'support' ? { name: 'door', door: 'support' } : { name: 'hosting' });
      else setScreen({ name: 'home' });
      return true;
    };
  }, [screen, roomShown, active, canMinimise]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => goBack.current());
    return () => sub.remove();
  }, []);
  // The browser's Back button does the same: on any page it goes back to where you came from, and in a
  // room it never leaves Circles and drops the call.
  const holdBack = !!active || screen.name !== 'home';
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !holdBack) return;
    const stay = () => window.history.pushState({ circles: 'room' }, '');
    const onBack = () => {
      stay();
      goBack.current();
    };
    stay();
    window.addEventListener('popstate', onBack);
    return () => {
      window.removeEventListener('popstate', onBack);
      if ((window.history.state as { circles?: string } | null)?.circles === 'room') window.history.back();
    };
  }, [holdBack]);

  if (state.status === 'loading') return <Starting onRetry={() => void reload()} />;
  if (state.status === 'error') {
    return (
      <Centered>
        <Text variant="body" color="textSoft" center>
          We couldn't load your account. Check that you're online.
        </Text>
        <Button label="Try again" onPress={() => void reload()} />
        <Button label="Log out" variant="quiet" onPress={() => confirmSignOut()} />
      </Centered>
    );
  }

  const { nickname } = state.profile;
  if (!nickname) return <NicknameScreen onSaved={() => void reload()} onBack={signOut} />;
  if (ban) return <PausedScreen ban={ban} onLogOut={() => confirmSignOut()} onDelete={confirmDeleteAccount} />;
  if (notes.length > 0 && !active && !danger) {
    return <TeamNoteScreen key={notes[0].id} note={notes[0]} onSeen={() => setNotes((all) => all.slice(1))} />;
  }

  const me = { id: session.user.id, nickname };
  // Hosting needs the 18+ answer: asked first, before the long form.
  const needsAge = (): Screen | null =>
    underAgeRef.current > Date.now() || (dobRef.current && !isAdult(new Date(dobRef.current)))
      ? { name: 'under18' }
      : !dobRef.current
        ? { name: 'age', then: 'hostApply' }
        : null;
  const home = () => setScreen({ name: 'home' });
  const enter = openRoom;

  // The bottom bar (docs/design/pages/tabs.md): on the four main pages and the pages opened from
  // them; hidden in rooms, after a room, Start something and adding an email.
  const tab: Tab | null =
    screen.name === 'home' || screen.name === 'door' || screen.name === 'learn' || screen.name === 'activity'
      ? 'home'
      : screen.name === 'explore' || screen.name === 'groups' || screen.name === 'me'
        ? screen.name
        : screen.name === 'group'
          ? screen.from
          : ['hosting', 'notifications', 'alerts', 'blocked', 'helpContact', 'manageAccount'].includes(screen.name)
            ? 'me'
            : null;
  const roomOpen = !!active && roomShown;
  // Same three places every time (page, room, tabs), so the room is never rebuilt, and its voice never
  // dropped, when it's minimised or opened again.
  return (
    <TabsProvider value={tabs}>
      <HereProvider value={hereId}>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        {teamOpen && teamOpen.unseen > 0 && !onAlerts ? (
          <View style={{ paddingTop: insets.top + space[2], paddingHorizontal: space.gutter }}>
            <Button
              label={teamOpen.unseen === 1 ? 'Someone pressed danger. Open it' : `${teamOpen.unseen} danger alerts. Open them`}
              icon={<AlertTriangle size={size.iconButton20} color={colors.danger} strokeWidth={size.iconStroke} />}
              style={{ borderWidth: border.selected, borderColor: colors.danger }}
              onPress={() => {
                setRoomShown(false);
                setScreen({ name: 'alerts' });
              }}
            />
          </View>
        ) : null}
        {roomOpen ? null : <View style={{ flex: 1 }}>{renderPage()}</View>}
        {active ? (
          // Minimised with no tab bar under it (Start, after a room…): clear of the phone's gesture bar.
          <View style={roomOpen ? { flex: 1 } : { paddingBottom: tab ? 0 : insets.bottom }}>
            <RoomScreen
              key={active.visit}
              me={me}
              request={active.request}
              minimised={!roomOpen}
              onMinimise={() => setRoomShown(false)}
              onExpand={() => setRoomShown(true)}
              onCanMinimise={setCanMinimise}
              onHere={onHere}
              onDanger={setDanger}
              onLeft={(summary, straightHome) => {
                const request = active.request;
                setActive(null);
                setRoomShown(false);
                setHereId(null);
                setHereNight(null);
                forgetHere();
                // For Home's "Go back in" and "For you", kept on this phone (never support rooms).
                if (summary) void rememberVisit(me.id, summary.room);
                if (summary) setScreen({ name: 'after', summary, oneOnOneId: rateId(request, summary, me.id) });
                // A room that never started: back to the form, with what they typed still there.
                else if (request.kind === 'create' && !straightHome) setScreen({ name: 'start', door: request.door, draft: request });
                else home();
                checkNotes.current();
                void myBan()
                  .then(setBan)
                  .catch(() => {});
              }}
              onMove={goToRoom}
            />
          </View>
        ) : null}
        {danger ? <DangerSheet me={me.id} danger={danger} onClose={() => setDanger(null)} /> : null}
        {tab && !roomOpen ? (
          <TabBar
            current={tab}
            me={me}
            groupsDot={groupsDot}
            onSelect={(t) => setScreen({ name: t } as Screen)}
            onReselect={(t) => {
              // Tapping Home again from a door page goes back to Home itself.
              if (t === 'home' && screen.name !== 'home') home();
              else scrollers.current.get(t)?.();
            }}
          />
        ) : null}
      </View>
      </HereProvider>
    </TabsProvider>
  );

  function renderPage() {
    switch (screen.name) {
      case 'after':
        return (
          <AfterRoomScreen
            key={screen.summary.room.id}
            me={me}
            summary={screen.summary}
            oneOnOneId={screen.oneOnOneId}
            onDanger={setDanger}
            onDone={home}
            onEnter={enter}
            onAddEmail={EMAIL_ENABLED && !realEmail(session.user.email) ? () => setScreen({ name: 'addEmail' }) : undefined}
          />
        );
      case 'hostApply':
        return (
          <HostApplyScreen
            onClose={() => setScreen(screen.from === 'support' ? { name: 'door', door: 'support' } : { name: 'hosting' })}
          />
        );
      case 'editProfile':
        return (
          <EditProfileScreen
            me={me}
            onBack={() => setScreen({ name: 'me' })}
            onSaved={() => {
              void reload();
              setScreen({ name: 'me', notice: 'Saved.' });
            }}
          />
        );
      case 'notifications':
        return <NotificationsScreen me={me} onBack={() => setScreen({ name: 'me' })} />;
      case 'alerts':
        return <AlertsScreen onBack={() => setScreen({ name: 'me' })} />;
      case 'blocked':
        return <BlockedScreen me={me} onBack={() => setScreen({ name: 'me' })} />;
      case 'helpContact':
        return screen.draft ? <HelpContactScreen draft={screen.draft} backLabel="Back to Home" onBack={home} /> : <HelpContactScreen onBack={() => setScreen({ name: 'me' })} />;
      case 'hosting':
        return (
          <HostToolsScreen
            me={me}
            onBack={() => setScreen({ name: 'me' })}
            onEnter={enter}
            onApply={() => (needsAge() ? setScreen(needsAge()!) : setScreen({ name: 'hostApply', from: 'hosting' }))}
          />
        );
      case 'me':
        return (
          <MeScreen
            me={me}
            email={realEmail(session.user.email)}
            notice={screen.notice}
            onEdit={() => setScreen({ name: 'editProfile' })}
            onNotifications={() => setScreen({ name: 'notifications' })}
            alertsOpen={teamOpen && teamOpen.open}
            onAlerts={() => setScreen({ name: 'alerts' })}
            onBlocked={() => setScreen({ name: 'blocked' })}
            onHelpContact={() => setScreen({ name: 'helpContact' })}
            onHosting={() => setScreen({ name: 'hosting' })}
            onAddEmail={() => setScreen({ name: 'addEmail' })}
            onPassword={() => setScreen({ name: 'password' })}
            onLogOut={() => confirmSignOut(me.nickname)}
            onManage={() => setScreen({ name: 'manageAccount' })}
          />
        );
      case 'age':
        // Stay signed in after an answer, so the same phone can't just try another date.
        return <AgeScreen onSaved={() => void reload()} onBack={home} />;
      case 'under18':
        return <UnderAgeScreen onClose={home} onWrongDate={() => setScreen({ name: 'helpContact', draft: 'My birth date is wrong. I was born on ' })} />;
      case 'look':
        return <PickLookScreen me={me} onDone={home} />;
      case 'activity':
        return (
          <ActivityScreen
            me={me}
            onBack={home}
            onPeople={() => setScreen({ name: 'groups', show: 'groups' })}
            onFriends={() => setScreen({ name: 'groups', show: 'friends' })}
            onHosting={() => setScreen({ name: 'hosting' })}
          />
        );
      case 'manageAccount':
        return <ManageAccountScreen onBack={() => setScreen({ name: 'me' })} onDelete={confirmDeleteAccount} />;
      case 'addEmail':
        return (
          <AddEmailFlow
            onClose={() => setScreen({ name: 'me' })}
            onAdded={() => setScreen({ name: 'me', notice: 'Email added. Your account is safe.' })}
          />
        );
      case 'password':
        return (
          <PasswordScreen
            title={recovering ? 'Make a new password' : 'Your password'}
            askCurrent={!recovering}
            onClose={() => setScreen({ name: 'me' })}
            onSaved={() => setScreen({ name: 'me', notice: 'Password saved.' })}
          />
        );
      case 'learn':
        return (
          <LearnSubjectScreen
            subjectId={screen.subject}
            onBack={() => setScreen({ name: 'door', door: 'learn' })}
            onEnter={enter}
            onStart={() => setScreen({ name: 'start', door: 'learn', subject: screen.subject })}
          />
        );
      case 'start':
        return (
          <StartScreen
            door={screen.door}
            subject={screen.subject}
            draft={screen.draft}
            chooseDoor={!!screen.from}
            when={screen.when}
            onScheduled={(notice) => setScreen({ name: 'groups', notice, show: 'groups' })}
            onBack={() =>
              setScreen(
                screen.from
                  ? backTo(screen.from)
                  : screen.door === 'learn'
                    ? { name: 'learn', subject: screen.subject ?? screen.draft?.language ?? '' }
                    : { name: 'door', door: screen.door },
              )
            }
            onStart={enter}
            onAgeSaved={() => void reload()}
          />
        );
      case 'door':
        if (screen.door === 'watch') return <WatchScreen onBack={home} />;
        if (screen.door === 'talk') {
          return (
            <TalkDoorScreen
              me={me}
              onBack={home}
              onEnter={enter}
              onStart={() => setScreen({ name: 'start', door: 'talk' })}
            />
          );
        }
        if (screen.door === 'support') {
          return <SupportDoorScreen onDanger={setDanger} me={me} onBack={home} onAgeSaved={() => void reload()} onEnter={enter} onBecomeHost={() => (needsAge() ? setScreen(needsAge()!) : setScreen({ name: 'hostApply', from: 'support' }))} />;
        }
        if (screen.door === 'play') {
          return <PlayDoorScreen me={me} onBack={home} onEnter={enter} onStart={() => setScreen({ name: 'start', door: 'play' })} />;
        }
        return <LearnScreen onBack={home} onEnter={enter} onOpenSubject={(subject) => setScreen({ name: 'learn', subject })} />;
      case 'group':
        return (
          <GroupScreen
            me={me}
            groupId={screen.groupId}
            first={screen.first}
            backLabel={screen.from === 'explore' ? 'Back to Rooms' : 'Back to People'}
            onBack={() => setScreen(backTo(screen.from))}
            onEnter={enter}
            onAgeSaved={() => void reload()}
          />
        );
      case 'chat':
        return (
          <PrivateChatScreen
            key={screen.person.id}
            me={me}
            person={screen.person}
            onBack={(notice) => setScreen({ name: 'groups', show: 'friends', notice })}
            onInvite={(p) =>
              enter({ kind: 'create', door: 'talk', title: `${me.nickname} and ${p.nickname}`.slice(0, TITLE_MAX), topic: null, capacity: 6, private: true, invite: [p.id] })
            }
            onDanger={setDanger}
          />
        );
      case 'explore':
        return (
          <ExploreScreen
            me={me}
            onEnter={enter}
            // Learn rooms start from a language or skill, so that one opens the Learn door.
            onStart={(door, later) =>
              setScreen(
                door === 'learn'
                  ? { name: 'door', door: 'learn' }
                  : { name: 'start', door, from: 'explore', when: later ? 'later' : 'now' },
              )
            }
            onOpenGroup={(g) => setScreen({ name: 'group', groupId: g.id, first: g, from: 'explore' })}
          />
        );
      case 'groups':
        return (
          <GroupsScreen
            key={`${screen.notice ?? ''}${screen.show ?? ''}`}
            me={me}
            nickname={me.nickname}
            notice={screen.notice}
            show={screen.show}
            onStartGroup={() => setScreen({ name: 'start', door: 'talk', from: 'groups', when: 'weekly' })}
            onOpenGroup={(groupId, first) => setScreen({ name: 'group', groupId, first, from: 'groups' })}
            onSeenInvitations={clearGroupsDot}
            onOpenChat={(person) => setScreen({ name: 'chat', person })}
            onDanger={setDanger}
            onEnter={enter}
            onExplore={() => setScreen({ name: 'explore' })}
          />
        );
      default:
        return (
          <>
            <HomeScreen
              me={me}
              // Friends is a side of the People tab, not a page of its own.
              onOpen={(door) => setScreen(door === 'people' ? { name: 'groups', show: 'friends' } : { name: 'door', door })}
              onEnter={enter}
              onExplore={() => setScreen({ name: 'explore' })}
              hereId={hereId}
              hereNight={hereNight}
              onActivity={() => setScreen({ name: 'activity' })}
            />
          </>
        );
    }
  }
}

export default function App() {
  // A letter shape that can't load is never a reason for a blank page: the phone's own is used.
  const [fontsReady, fontsFailed] = useFonts({ Nunito_400Regular, Nunito_700Bold, Nunito_800ExtraBold });
  const [session, setSession] = useState<Session | null>(null);
  const [sessionChecked, setSessionChecked] = useState(false);
  const fontsLoaded = fontsReady || !!fontsFailed;
  const [tries, setTries] = useState(0);
  const [recovering, setRecovering] = useState(false);
  const missing = missingConfig();
  // A room link or legal page this app was opened with (web address, or circles:// on phones).
  const [link, setLink] = useState<LinkTarget>(() =>
    Platform.OS === 'web' && typeof window !== 'undefined' ? parseLink(window.location.href) : {},
  );
  const [linkEnded, setLinkEnded] = useState(false);
  const clearLink = useCallback(() => {
    setLink({});
    setLinkEnded(false);
    // So reloading the page doesn't join the room again.
    if (Platform.OS === 'web' && typeof window !== 'undefined') window.history.replaceState(null, '', '/');
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    void Linking.getInitialURL().then((url) => {
      const target = parseLink(url);
      if (target.roomId || target.page) setLink(target);
    });
    const sub = Linking.addEventListener('url', ({ url }) => {
      const target = parseLink(url);
      if (target.roomId || target.page) setLink(target);
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (missing.length > 0) return;
    void supabase.auth
      .getSession()
      .then(({ data }) => setSession(data.session))
      .catch(() => {})
      .finally(() => setSessionChecked(true));
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      if (event === 'SIGNED_OUT') setRecovering(false);
    });
    return () => data.subscription.unsubscribe();
  }, [missing.length, tries]);

  let content;
  if (!fontsLoaded || (missing.length === 0 && !sessionChecked)) content = <Starting onRetry={() => setTries((n) => n + 1)} />;
  else if (missing.length > 0) content = <ConfigMissingScreen missing={missing} />;
  else if (!session) {
    content = (
      <SignInFlow
        linkRoom={link.roomId ? { roomId: link.roomId, by: link.by } : undefined}
        onLinkEnded={() => {
          setLink({});
          setLinkEnded(true);
        }}
      />
    );
  } else {
    content = (
      <SignedIn
        key={session.user.id}
        session={session}
        recovering={recovering}
        pendingRequest={
          link.roomId ? { kind: 'join', roomId: link.roomId } : linkEnded ? { kind: 'match', door: 'talk', mood: null } : null
        }
        onPendingUsed={clearLink}
      />
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <SomethingWrong>{content}</SomethingWrong>
      <LegalModal doc={link.page === 'privacy' ? PRIVACY : link.page === 'terms' ? TERMS : null} onClose={clearLink} />
    </SafeAreaProvider>
  );
}
