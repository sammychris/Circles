import { useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { Button } from '../components/Button';
import { DoorLayout } from '../components/DoorLayout';
import { ErrorLine } from '../components/ErrorLine';
import { Text } from '../components/Text';
import { Toast } from '../components/Toast';
import { alertWords, markTeamAlerts, teamAlerts, testTeamAlert, type TeamAlert } from '../lib/danger';
import { alertsAllowed, turnOnAlerts } from '../lib/push';
import { dayAndTime } from '../lib/when';
import { border, radius, space, useColors } from '../theme';

const CHECK_MS = 10_000;

function place(a: TeamAlert): string {
  if (!a.room) return 'Not in a room.';
  return a.door === 'support' ? `Support room: ${a.room}.` : `Room: ${a.room}.`;
}

// Me › Danger alerts, for the Circles team only (team_members). "Seen" is a tap, never just this page being
// open: the person who pressed is told, and the phones stop ringing.
export function AlertsScreen({ onBack }: { onBack: () => void }) {
  const colors = useColors();
  const [alerts, setAlerts] = useState<TeamAlert[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [allowed, setAllowed] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = (await teamAlerts()) ?? [];
      setAlerts(list);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
    void alertsAllowed().then(setAllowed);
    const timer = setInterval(() => void load(), CHECK_MS);
    return () => clearInterval(timer);
  }, [load]);

  const mark = (a: TeamAlert, done: boolean) =>
    void markTeamAlerts([a.id], done)
      .then(load)
      .catch(() => setToast("That didn't save. Check your connection."));

  const test = () => {
    setTesting(true);
    void testTeamAlert()
      .then((n) => setToast(n > 0 ? `Test sent to ${n === 1 ? 'your phone' : `${n} phones`}. It should ring in a few seconds.` : 'No phone of yours can get alerts yet.'))
      .catch(() => setToast("That didn't work. Check your connection."))
      .finally(() => setTesting(false));
  };

  const firstUnseen = alerts?.find((a) => !a.seen && !a.mistake && !a.done)?.id;

  return (
    <DoorLayout
      title="Danger alerts"
      line="Only the Circles team sees this. They're told when you tap I've seen it."
      onBack={onBack}
      backLabel="Back to Me"
      footer={toast ? <Toast message={toast} onDone={() => setToast(null)} /> : undefined}
    >
      <View style={{ gap: space[2] }}>
        {Platform.OS === 'web' ? (
          <Text variant="body" color="textSoft">
            Alerts ring on phones with the Circles app. Sign in there too, and allow notifications.
          </Text>
        ) : !allowed ? (
          <>
            <ErrorLine message="Danger alerts can't reach this phone. Notifications are off." />
            <Button
              label="Turn them on"
              onPress={() =>
                void turnOnAlerts().then((on) => {
                  setAllowed(on);
                  if (!on) setToast("Your phone said no. You can allow them for Circles in your phone's settings.");
                })
              }
            />
          </>
        ) : null}
        <Button label="Send a test alert to my phone" loading={testing} onPress={test} />
      </View>

      {failed ? <ErrorLine message="We couldn't check for alerts. Check your connection." /> : null}
      {alerts && alerts.length === 0 ? (
        <Text variant="body" color="textSoft">
          No alerts in the last two weeks.
        </Text>
      ) : null}
      {(alerts ?? []).map((a) => (
        <View
          key={a.id}
          style={{
            backgroundColor: colors.surface,
            borderRadius: radius.card,
            borderWidth: border.selected,
            borderColor: a.done || a.mistake ? colors.surface : colors.danger,
            padding: space[4],
            gap: space[2],
          }}
        >
          <Text variant="bodyStrong">{alertWords(a)}</Text>
          <Text variant="body" color="textSoft">
            {`${dayAndTime(a.at)}. ${place(a)}`}
          </Text>
          {a.mistake ? (
            <Text variant="body" color="textSoft">
              They said they pressed it by mistake.
            </Text>
          ) : null}
          {a.done ? (
            <Text variant="meta" color="textMeta">
              Dealt with
            </Text>
          ) : a.seen || a.mistake ? (
            <Button label="Mark as dealt with" onPress={() => mark(a, true)} />
          ) : (
            <Button label="I've seen it" variant={a.id === firstUnseen ? 'primary' : 'secondary'} onPress={() => mark(a, false)} />
          )}
        </View>
      ))}
    </DoorLayout>
  );
}
