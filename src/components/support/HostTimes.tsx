import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { askFirst } from '../../lib/ask';
import { allowReminders, syncBookedReminders } from '../../lib/reminders';
import { dayAndTime } from '../../lib/when';
import type { RoomRequest } from '../../rooms/api';
import { canGoIn } from '../../rooms/schedule';
import { addHostTime, askWords, bookTime, cancelTime, hostFreeTimes, myBookedTimes, myHostTimes, openBookedTime, type BookedTime, type HostTime, type MyHostTime } from '../../support/api';
import { opacity, size, space, useColors } from '../../theme';
import { Button } from '../Button';
import { ErrorLine } from '../ErrorLine';
import { Sheet } from '../Sheet';
import { RadioRow } from '../Choice';
import { ShowSome } from '../ShowSome';
import { Pill, TimeStepper, dateAt, dayChoices, nextHour } from '../WhenPicker';
import { Text } from '../Text';

// "See Miriam again": her free times, and booking one. She sees a nickname and the time, nothing more.
export function BookTimeSheet({ host, onClose, onBooked }: { host: { id: string; name: string } | null; onClose: () => void; onBooked: (at: Date) => void }) {
  const colors = useColors();
  const [times, setTimes] = useState<HostTime[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    if (!host) return;
    setFailed(false);
    hostFreeTimes(host.id)
      .then(setTimes)
      .catch(() => setFailed(true));
  }, [host]);
  useEffect(() => {
    setTimes(null);
    setChosen(null);
    setError(null);
    load();
  }, [load]);
  const book = async () => {
    const time = times?.find((t) => t.id === chosen);
    if (!time || !host) return;
    setBusy(true);
    setError(null);
    try {
      await bookTime(time.id);
      // So the phone can remind them 15 minutes before.
      await allowReminders();
      onBooked(time.startsAt);
    } catch (e) {
      setError(askWords(e, 'That time'));
      setChosen(null);
      load();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible={!!host} onClose={onClose} dismissable={!busy}>
      <View style={{ gap: space[2] }}>
        <Text variant="title" accessibilityRole="header">{`A time with ${host?.name ?? ''}`}</Text>
        <Text variant="body" color="textSoft">
          They see only your nickname and the time. You can cancel any time.
        </Text>
      </View>
      {failed ? (
        <View style={{ gap: space[2] }}>
          <Text variant="body" color="textSoft">
            {"Couldn't load their times. Check that you're online."}
          </Text>
          <Button label="Try again" onPress={load} />
        </View>
      ) : times === null ? (
        <Text variant="body" color="textSoft">
          Looking for free times…
        </Text>
      ) : times.length === 0 ? (
        <Text variant="body" color="textSoft">
          {`${host?.name ?? 'This host'} has no free times set yet. They add new ones as they can, so look again tomorrow.`}
        </Text>
      ) : (
        <View accessibilityRole="radiogroup">
          {times.map((t) => {
            const on = chosen === t.id;
            return (
              <Pressable
                key={t.id}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                aria-checked={on}
                accessibilityLabel={`${dayAndTime(t.startsAt)}, ${t.minutes} minutes`}
                onPress={() => setChosen(t.id)}
                style={({ pressed }) => ({ minHeight: size.minTarget + space[2], flexDirection: 'row', alignItems: 'center', gap: space[3], opacity: pressed ? opacity.pressed : 1 })}
              >
                <View style={{ flex: 1 }}>
                  <Text variant="bodyStrong">{dayAndTime(t.startsAt)}</Text>
                  <Text variant="meta" color="textSoft">{`${t.minutes} minutes`}</Text>
                </View>
                {on ? <Check size={size.icon} color={colors.text} strokeWidth={size.iconStroke} /> : null}
              </Pressable>
            );
          })}
        </View>
      )}
      {error ? <ErrorLine message={error} /> : null}
      <View style={{ gap: space[3] }}>
        {times && times.length > 0 ? <Button label="Book this time" variant="primary" disabled={!chosen} loading={busy} onPress={() => void book()} /> : null}
        <Button label="Close" variant="quiet" disabled={busy} onPress={onClose} />
      </View>
    </Sheet>
  );
}

// Your booked sessions, on either side: when, with whom, Go in from 5 minutes before, and Cancel.
export function BookedTimes({ me, onEnter, onNote, refresh = 0 }: { me: { id: string }; onEnter: (r: RoomRequest) => void; onNote: (text: string) => void; refresh?: number }) {
  const [list, setList] = useState<BookedTime[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => {
    void myBookedTimes()
      .then((times) => {
        setList(times);
        void syncBookedReminders(me.id, times);
      })
      .catch(() => {});
  }, [me.id]);
  useEffect(() => {
    load();
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, [load, refresh]);
  if (list.length === 0) return null;
  const goIn = async (b: BookedTime) => {
    setBusy(b.id);
    try {
      onEnter({ kind: 'join', roomId: await openBookedTime(b.id) });
    } catch (e) {
      onNote(askWords(e, b.nickname));
      load();
    } finally {
      setBusy(null);
    }
  };
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="heading" accessibilityRole="header">
        Your booked times
      </Text>
      {list.map((b) => (
        <View key={b.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: size.avatarRoom }}>
          <View style={{ flex: 1, gap: space[1] }}>
            <Text variant="bodyStrong">{dayAndTime(b.startsAt)}</Text>
            <Text variant="meta" color="textSoft" numberOfLines={1}>{`With ${b.nickname}, ${b.minutes} minutes`}</Text>
          </View>
          {canGoIn(b.startsAt) ? (
            <Button label="Go in" variant="secondary" loading={busy === b.id} onPress={() => void goIn(b)} style={{ minWidth: size.rowAction }} />
          ) : (
            <Button
              label="Cancel"
              variant="quiet"
              onPress={() =>
                askFirst(
                  'Cancel this time?',
                  `${dayAndTime(b.startsAt)} with ${b.nickname}. They'll be told.`,
                  'Cancel it',
                  () =>
                    void cancelTime(b.id)
                      .then(() => onNote('Cancelled.'))
                      .catch(() => onNote("That didn't work. Check that you're online."))
                      .finally(load),
                  'Keep it',
                )
              }
            />
          )}
        </View>
      ))}
    </View>
  );
}

const ADD_WORDS = {
  already_set: 'You already have something set around then.',
  bad_time: 'Pick a time at least 5 minutes from now, in the next two weeks.',
  not_offering: 'Turn on "Offer one-on-one" in your card first.',
  too_many: 'That\'s as many times as you can set. Remove one first.',
};

// A host's set times (Hosting › Your times): when their next support rooms are, so people know when to
// come back, and free times people can book for a one-on-one.
export function MyTimes({ canSession, onNote }: { canSession: boolean; onNote: (text: string) => void }) {
  const [list, setList] = useState<MyHostTime[]>([]);
  const [kind, setKind] = useState<'room' | 'session'>('room');
  const [day, setDay] = useState(0);
  const [minutes, setMinutes] = useState(() => nextHour());
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    void myHostTimes()
      .then(setList)
      .catch(() => {});
  }, []);
  useEffect(load, [load]);
  const at = dateAt(day, minutes);
  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await addHostTime(kind, at);
      if (r !== 'ok') return setError(ADD_WORDS[r]);
      setAdding(false);
      onNote(`Added: ${dayAndTime(at)}.`);
      load();
    } catch {
      setError("That didn't work. Check that you're online.");
    } finally {
      setBusy(false);
    }
  };
  const remove = (t: MyHostTime) => {
    const go = () =>
      void cancelTime(t.id)
        .then(() => onNote('Removed.'))
        .catch(() => onNote("That didn't work. Check that you're online."))
        .finally(load);
    if (t.bookedBy) askFirst('Cancel this time?', `${t.bookedBy} booked it for ${dayAndTime(t.startsAt)}. They'll be told.`, 'Cancel it', go, 'Keep it');
    else go();
  };
  return (
    <View style={{ gap: space[3] }}>
      <View style={{ gap: space[1] }}>
        <Text variant="heading" accessibilityRole="header">
          Your times
        </Text>
        <Text variant="body" color="textSoft">
          Tell people when you'll be here, so nobody waits on an empty page.
        </Text>
      </View>
      <ShowSome
        items={list}
        noun="times"
        render={(t) => (
          <View key={t.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: size.avatarRoom }}>
            <View style={{ flex: 1, gap: space[1] }}>
              <Text variant="bodyStrong">{dayAndTime(t.startsAt)}</Text>
              <Text variant="meta" color="textSoft">
                {t.kind === 'room' ? 'Support room' : t.bookedBy ? `Booked by ${t.bookedBy}` : 'One-on-one, free'}
              </Text>
            </View>
            <Button label="Remove" variant="quiet" onPress={() => remove(t)} />
          </View>
        )}
      />
      {adding ? (
        <View style={{ gap: space[3] }}>
          {canSession ? (
            <View accessibilityRole="radiogroup" style={{ gap: space[2] }}>
              <RadioRow title="A support room" line="Shown to everyone who opens Someone to talk to." selected={kind === 'room'} onPress={() => setKind('room')} />
              <RadioRow title="A one-on-one" line="One person can book it." selected={kind === 'session'} onPress={() => setKind('session')} />
            </View>
          ) : null}
          <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {dayChoices().map((d) => (
              <Pill key={d.offset} label={d.label} selected={day === d.offset} onPress={() => setDay(d.offset)} />
            ))}
          </View>
          <TimeStepper minutes={minutes} onChange={setMinutes} />
          {error ? <ErrorLine message={error} /> : null}
          <Button label={`Add ${dayAndTime(at).replace(/^(Today|Tonight|Tomorrow)/, (w) => w.toLowerCase())}`} variant="primary" loading={busy} onPress={() => void add()} />
          <Button label="Not now" variant="quiet" onPress={() => setAdding(false)} />
        </View>
      ) : (
        <Button label="Add a time" onPress={() => setAdding(true)} />
      )}
    </View>
  );
}
