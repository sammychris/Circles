import { useState } from 'react';
import { View } from 'react-native';
import { ALERTS_NEED_PHONE, alertsWork, turnOnAlerts } from '../lib/push';
import type { RoomRequest } from '../rooms/api';
import { nightlyNext } from '../rooms/nightly';
import { canGoIn } from '../rooms/schedule';
import { useSchedule } from '../rooms/useSchedule';
import { tellMeWhenSomeoneIsHere } from '../support/api';
import { radius, space, useColors } from '../theme';
import { Button } from './Button';
import { ScheduledRow } from './Scheduled';
import { Text } from './Text';

const WHERE = { talk: 'a talk room', play: 'a game room', learn: 'a practice room' };

// Nobody's in right now: the next set time to come back for, and one alert when someone goes in, so a
// quiet night isn't a dead end. The nightly hour counts for every door, unless the page already shows it.
export function QuietNight({
  me,
  door,
  onEnter,
  withNightly = true,
}: {
  me: { id: string };
  door: 'talk' | 'play' | 'learn';
  onEnter: (r: RoomRequest) => void;
  withNightly?: boolean;
}) {
  const colors = useColors();
  const schedule = useSchedule(me.id);
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const own = (schedule.rooms ?? []).find((r) => !r.nightly && r.door === door && r.startsAt.getTime() > Date.now()) ?? null;
  const nightly = withNightly ? nightlyNext(schedule.rooms ?? []) : null;
  // Whichever comes first.
  const next = own && (!nightly || own.startsAt < nightly.startsAt) ? own : nightly;
  const tellMe = async () => {
    if (!alertsWork) return setNote(ALERTS_NEED_PHONE);
    setBusy(true);
    try {
      if (!(await turnOnAlerts())) {
        setNote("Your phone said no to alerts. You can allow them for Circles in your phone's settings.");
        return;
      }
      await tellMeWhenSomeoneIsHere(door);
      setAsked(true);
      setNote(`We'll send you one alert when someone goes into ${WHERE[door]}.`);
    } catch {
      setNote("That didn't work. Check that you're online.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: space[3], backgroundColor: colors.surface, borderRadius: radius.card, padding: space[4] }}>
      {next ? (
        <View>
          <Text variant="metaStrong" color="textSoft">
            {canGoIn(next.startsAt) ? 'On now' : 'Next set time'}
          </Text>
          <ScheduledRow
            room={next}
            onToggle={() => void schedule.toggleReminder(next).then(setNote)}
            onGoIn={() => onEnter({ kind: 'scheduled', scheduledId: next.id })}
          />
        </View>
      ) : (
        <Text variant="body" color="textSoft">
          It's quiet right now. You don't have to wait here on your own.
        </Text>
      )}
      <Button label={asked ? "We'll let you know" : "Tell me when someone's here"} disabled={asked} loading={busy} onPress={() => void tellMe()} />
      {note ? (
        <Text variant="meta" color="textSoft" accessibilityLiveRegion="polite">
          {note}
        </Text>
      ) : null}
    </View>
  );
}
