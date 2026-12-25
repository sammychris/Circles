import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { askFirst } from '../../lib/ask';
import { dayAndTime } from '../../lib/when';
import type { RoomRequest } from '../../rooms/api';
import { canGoIn } from '../../rooms/schedule';
import { askWords, bookTime, cancelTime, hostFreeTimes, myBookedTimes, openBookedTime, type BookedTime, type HostTime } from '../../support/api';
import { opacity, size, space, useColors } from '../../theme';
import { Button } from '../Button';
import { ErrorLine } from '../ErrorLine';
import { Sheet } from '../Sheet';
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
export function BookedTimes({ onEnter, onNote, refresh = 0 }: { onEnter: (r: RoomRequest) => void; onNote: (text: string) => void; refresh?: number }) {
  const [list, setList] = useState<BookedTime[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => {
    void myBookedTimes()
      .then(setList)
      .catch(() => {});
  }, []);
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
