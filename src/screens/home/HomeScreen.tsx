import { useCallback, useEffect, useState, type ComponentType } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Bell, BookOpen, ChevronRight, Dice5, Heart, MessageCircle, Phone, Tv } from 'lucide-react-native';
import { RoomRow } from '../../components/RoomRow';
import { ScheduledRow } from '../../components/Scheduled';
import { Button } from '../../components/Button';
import { ShowSome } from '../../components/ShowSome';
import { DoorLight } from '../../components/DoorLight';
import { Glow } from '../../components/Glow';
import { HelpModal } from '../../components/HelpModal';
import { Text } from '../../components/Text';
import { NightlyCard } from '../../components/NightlyCard';
import { QuietNight } from '../../components/QuietNight';
import { OpenSessionCard, useOpenSession } from '../../components/support/OpenSession';
import { Toast } from '../../components/Toast';
import { TopIcon } from '../../components/TopIcon';
import { useUnreadActivity } from '../../lib/activity';
import { RoomNeedsHost } from '../../components/support/RoomNeedsHost';
import { peopleInRooms, timeWord } from '../../lib/timeOfDay';
import { forYou, goBackRoom, loadVisits } from '../../lib/roomHistory';
import { useScreenEdges, useTabScroll } from '../../navigation/TabBar';
import { listOpenRoomsAt, roomStats, supportStatus, type Light, type ListedRoom, type RoomRequest, type RoomStats, type SupportStatus } from '../../rooms/api';
import { tonight } from '../../rooms/schedule';
import { useSchedule } from '../../rooms/useSchedule';
import { doorColors, opacity, radius, size, space, useColors } from '../../theme';

export type DoorName = 'support' | 'play' | 'talk' | 'learn' | 'people' | 'watch';

type Icon = ComponentType<{ size: number; color: string; strokeWidth: number }>;

// People inside, in words (the glow is never the only sign). A door whose rooms are all full isn't lit.
function insideLine(light: Light): string {
  if (!light.seat) return `${light.here} here, rooms full`;
  return `${light.here} ${light.here === 1 ? 'person' : 'people'} here`;
}

function DoorTile({
  Icon,
  title,
  line: usual,
  tint,
  light,
  onPress,
}: {
  Icon: Icon;
  title: string;
  line: string;
  tint: { fg: string; bg: string };
  // Who's behind this door right now. Never given for the support door: it says nothing about who is in.
  light?: Light;
  onPress: () => void;
}) {
  const colors = useColors();
  const inside = !!light && light.here > 0;
  const lit = inside && light.seat;
  const line = inside ? insideLine(light) : usual;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${line}`}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: size.doorTile,
        backgroundColor: colors.surface,
        borderRadius: radius.card,
        padding: space[4],
        justifyContent: 'space-between',
        overflow: 'hidden',
        opacity: pressed ? opacity.pressed : 1,
      })}
    >
      {lit ? <DoorLight /> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <View
          style={{
            width: size.tileIconBox,
            height: size.tileIconBox,
            borderRadius: radius.small,
            backgroundColor: tint.bg,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon size={size.iconButton20} color={tint.fg} strokeWidth={size.iconStroke} />
        </View>
        <ChevronRight size={size.icon} color={colors.textSoft} strokeWidth={size.iconStroke} />
      </View>
      <View style={{ gap: space[1] }}>
        <Text variant="heading">{title}</Text>
        <Text variant={lit ? 'metaStrong' : 'meta'} color={lit ? 'text' : 'textSoft'} numberOfLines={1}>
          {line}
        </Text>
      </View>
    </Pressable>
  );
}

type Props = {
  me: { id: string; nickname: string };
  onOpen: (door: DoorName) => void;
  onEnter: (r: RoomRequest) => void;
  // Coming up › See all: Explore, where Tonight is.
  onExplore: () => void;
  // The bell: Activity.
  onActivity: () => void;
  // The room you're in while it's minimised: it has its own bar, so it isn't suggested here.
  hereId: string | null;
  // The night it belongs to, when it's a room of the nightly hour.
  hereNight: string | null;
};

// Rows for "Go back in" and "For you": a room row with the reason as its line.
function Suggestion({
  room,
  reason,
  action,
  onEnter,
}: {
  room: ListedRoom;
  reason: string;
  action?: string;
  onEnter: (r: RoomRequest) => void;
}) {
  return (
    <RoomRow
      room={room}
      reason={reason}
      action={action}
      onJoin={() => onEnter({ kind: 'join', roomId: room.id, ...(room.door === 'learn' ? {} : { door: room.door }) })}
    />
  );
}

// One house, many doors (docs/screens/01-home.png). No ember button on Home: each door page has its own
// (the bell's small dot is a status, like the tab bar's).
export function HomeScreen({ me, onOpen, onEnter, onExplore, onActivity, hereId, hereNight }: Props) {
  const unread = useUnreadActivity(me.id);
  const colors = useColors();
  const [stats, setStats] = useState<RoomStats | null>(null);
  // The people you could join, so this line and the doors under it always agree.
  const people = stats ? (stats.open ?? stats.people) : null;
  const [refreshing, setRefreshing] = useState(false);
  const edges = useScreenEdges();
  const scroll = useTabScroll('home');
  // Go back in, and For you: from your own last rooms, kept on this phone (never support rooms).
  const [back, setBack] = useState<ListedRoom | null>(null);
  const [picks, setPicks] = useState<{ room: ListedRoom; reason: string }[]>([]);
  // Coming up: tonight's scheduled rooms (the same as Explore › Tonight, behind See all), yours first.
  const schedule = useSchedule(me.id);
  const [note, setNote] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const { session } = useOpenSession();
  // Never who, and never where: only that someone who listens is here now.
  const [support, setSupport] = useState<SupportStatus | null>(null);
  const listeners = !!support?.listenersOn;
  // Yours up to two days ahead (so tomorrow's meeting is never a surprise), and what's on tonight.
  const all = schedule.rooms ?? [];
  const tonightIds = new Set(tonight(all).map((r) => r.id));
  const soonMs = Date.now() + 48 * 60 * 60_000;
  const coming = all
    // The nightly hour has its own card above.
    .filter((r) => !r.nightly)
    .filter((r) => tonightIds.has(r.id) || ((r.reminded || r.regular || r.mine) && r.startsAt.getTime() < soonMs && r.startsAt.getTime() > Date.now() - 2 * 60 * 60_000))
    .sort((a, b) => Number(b.reminded || b.regular || b.mine) - Number(a.reminded || a.regular || a.mine))
    .slice(0, 2)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());

  const load = useCallback(async () => {
    try {
      setStats(await roomStats());
    } catch {
      setStats(null);
    }
    void supportStatus()
      .then(setSupport)
      .catch(() => setSupport(null));
    try {
      const visits = await loadVisits(me.id);
      const doors = [...new Set(visits.map((v) => v.door))].filter((d): d is 'talk' | 'play' | 'learn' => d !== 'support');
      const open = (doors.length > 0 ? await listOpenRoomsAt(doors) : []).filter((r) => r.id !== hereId);
      const again = goBackRoom(visits, open);
      setBack(again);
      setPicks(forYou(visits, open, again?.id ?? null));
    } catch {
      // Suggestions are only a nice extra: nothing shows when they can't load.
    }
  }, [me.id, hereId]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 30000);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        ref={scroll}
        contentContainerStyle={{ paddingHorizontal: space.gutter, paddingTop: space[4], paddingBottom: space[7], gap: space[6] }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.textMeta}
            onRefresh={async () => {
              setRefreshing(true);
              await Promise.all([load(), schedule.load()]);
              setRefreshing(false);
            }}
          />
        }
      >
        <View style={{ gap: space[3] }}>
          {/* Main tab: the big title on the left, its icons on the right. */}
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[2] }}>
            <Text variant="display" accessibilityRole="header" style={{ flex: 1 }}>
              {`What brings you in ${timeWord()}?`}
            </Text>
            <TopIcon Icon={Bell} label="Activity" dot={unread > 0} onPress={onActivity} />
          </View>
          <Text variant="body" color="textSoft">
            Live voice rooms with real people. Talk, play or learn together.
          </Text>
          {/* Always shown, green dot included (Sammy, 2026-10-11). */}
          {people !== null ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
              <View style={{ width: space[2], height: space[2], borderRadius: radius.pill, backgroundColor: colors.live }} />
              <Text variant="meta" color="textSoft">
                {peopleInRooms(people, listeners)}
              </Text>
            </View>
          ) : null}
        </View>

        <OpenSessionCard session={session} onEnter={onEnter} quiet />
        <RoomNeedsHost status={support} onEnter={onEnter} />

        <View style={{ gap: space[3] }}>
          {/* The support line: always first under the question, never moved, hidden or shrunk. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Need someone to talk to? ${listeners ? 'Listeners are here right now.' : 'Real people who listen. Quiet and kind.'}`}
            onPress={() => onOpen('support')}
            style={({ pressed }) => ({
              minHeight: size.supportLine,
              backgroundColor: colors.surface,
              borderRadius: radius.card,
              paddingHorizontal: space[4],
              flexDirection: 'row',
              alignItems: 'center',
              gap: space[4],
              overflow: 'hidden',
              opacity: pressed ? opacity.pressed : 1,
            })}
          >
            <Glow diameter={size.supportLine * 4} centerX={space[4] + size.iconButton / 2} centerY={size.supportLine / 2} />
            <View
              style={{
                width: size.iconButton,
                height: size.iconButton,
                borderRadius: radius.pill,
                backgroundColor: colors.emberSoft,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Heart size={size.iconButton20} color={colors.emberText} fill={colors.emberText} strokeWidth={size.iconStroke} />
            </View>
            <View style={{ flex: 1, gap: space[1] }}>
              <Text variant="bodyStrong">Need someone to talk to?</Text>
              <Text variant="meta" color={listeners ? 'live' : 'textSoft'}>
                {listeners ? 'Listeners are here right now' : 'Real people who listen. Quiet and kind.'}
              </Text>
            </View>
            <ChevronRight size={size.icon} color={colors.textSoft} strokeWidth={size.iconStroke} />
          </Pressable>

          <View style={{ flexDirection: 'row', gap: space[3] }}>
            <DoorTile Icon={Dice5} title="Games" line="Play with others" tint={doorColors.play} light={stats?.doors?.play} onPress={() => onOpen('play')} />
            <DoorTile
              Icon={MessageCircle}
              title="Talk"
              line="Join a conversation"
              tint={doorColors.talk}
              light={stats?.doors?.talk}
              onPress={() => onOpen('talk')}
            />
          </View>
          <View style={{ flexDirection: 'row', gap: space[3] }}>
            <DoorTile
              Icon={BookOpen}
              title="Learn"
              line="Languages and skills"
              tint={doorColors.learn}
              light={stats?.doors?.learn}
              onPress={() => onOpen('learn')}
            />
            {/* Friends live in the People tab; this spot is Watch Together (Sammy, 2026-10-12). */}
            <DoorTile Icon={Tv} title="Watch" line="Watch together, soon" tint={doorColors.people} onPress={() => onOpen('watch')} />
          </View>
          <NightlyCard rooms={all} light={stats?.nightly ?? null} hereNight={hereNight} onToggle={(r) => void schedule.toggleReminder(r).then(setNote)} onEnter={onEnter} />
        </View>

        {back ? (
          <View style={{ gap: space[1] }}>
            <Text variant="heading" accessibilityRole="header">
              Go back in
            </Text>
            <Suggestion
              room={back}
              reason={`${back.here} ${back.here === 1 ? 'person' : 'people'} still here`}
              action="Go back in"
              onEnter={onEnter}
            />
          </View>
        ) : null}

        {picks.length > 0 ? (
          <View style={{ gap: space[1] }}>
            <Text variant="heading" accessibilityRole="header">
              For you
            </Text>
            <ShowSome items={picks} noun="rooms for you" render={(p) => (
              <Suggestion key={p.room.id} room={p.room} reason={p.reason} onEnter={onEnter} />
            )} />
          </View>
        ) : null}

        {coming.length > 0 ? (
          <View style={{ gap: space[1] }}>
            <Text variant="heading" accessibilityRole="header">
              Coming up
            </Text>
            {coming.map((r) => (
              <ScheduledRow
                key={r.id}
                room={r}
                onToggle={() => void schedule.toggleReminder(r).then(setNote)}
                onGoIn={() => onEnter({ kind: 'scheduled', scheduledId: r.id })}
              />
            ))}
            <Button label="See all" variant="quiet" onPress={onExplore} />
          </View>
        ) : null}

        {people === 0 && coming.length === 0 ? <QuietNight me={me} door="talk" onEnter={onEnter} withNightly={false} /> : null}

        <View style={{ gap: space[3] }}>
          <Text variant="meta" color="textSoft">
            Pick what you're in the mood for, then join a small live room. Everyone uses a nickname, and you can leave any time.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="In crisis right now? Get help"
            onPress={() => setHelpOpen(true)}
            style={{ minHeight: size.minTarget, flexDirection: 'row', alignItems: 'center', gap: space[3] }}
          >
            <Phone size={size.icon} color={colors.textSoft} strokeWidth={size.iconStroke} />
            <Text variant="body" color="textSoft" style={{ flex: 1 }}>
              In crisis right now?
            </Text>
            <Text variant="bodyStrong" style={{ textDecorationLine: 'underline' }}>
              Get help
            </Text>
          </Pressable>
        </View>
      </ScrollView>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: space[4] }} pointerEvents="none">
        <Toast message={note} onDone={() => setNote(null)} />
      </View>
      <HelpModal visible={helpOpen} onClose={() => setHelpOpen(false)} inRoom={false} />
    </SafeAreaView>
  );
}
