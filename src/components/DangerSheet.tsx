import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Check, Phone } from 'lucide-react-native';
import { EMERGENCY_NUMBER, WHERE_IT_WORKS } from '../content/helplines';
import { dangerFrom, dangerMistake, dangerState, dial, raiseDanger, within, type Danger, type DangerPerson } from '../lib/danger';
import { unsavePerson } from '../lib/people';
import { blockPerson, submitReport } from '../lib/safety';
import { radius, size, space, useColors } from '../theme';
import { Button } from './Button';
import { ErrorLine } from './ErrorLine';
import { Sheet } from './Sheet';
import { Text } from './Text';

const CHECK_MS = 5000;
const AGAIN_MS = 8000;

type Alert = 'sending' | 'alerted' | 'seen' | 'saved' | 'stuck' | 'failed';
const toAlert = (s: { alerted: boolean; trying: boolean; seen?: boolean }): Alert => (s.seen ? 'seen' : s.alerted ? 'alerted' : s.trying ? 'saved' : 'stuck');
type Step = 'todo' | 'ok' | 'failed';
type Apart = 'todo' | 'left' | 'removed' | 'failed';

// Says the alert was sent only once it was accepted for a phone, and seen only once someone on the team
// says so.
const ALERT_WORDS: Record<Alert, { title: string; line: string }> = {
  sending: { title: 'Alerting the Circles team…', line: 'You can use everything below while it sends.' },
  alerted: { title: 'Alert sent to the Circles team', line: "This page will tell you when they've seen it." },
  seen: { title: 'The Circles team has seen your alert', line: 'They know who you are and which room this is about.' },
  saved: { title: "We couldn't reach the Circles team yet", line: "Your alert is saved, but nobody has been told yet. We'll keep trying. Don't wait for us if you need help now." },
  stuck: { title: "We couldn't reach the Circles team", line: "Your alert is saved for them to read later. Don't wait for us if you need help now." },
  failed: { title: "Your alert didn't go through", line: "We're trying again. Check your connection. Don't wait for us if you need help now." },
};

// The danger page: opens the moment danger is pressed. It lives outside the room screen, so it stays open
// when blocking someone takes you out of the room.
export function DangerSheet({ me, danger, onClose }: { me: string; danger: Danger; onClose: () => void }) {
  const colors = useColors();
  const [alert, setAlert] = useState<Alert>('sending');
  const [threat, setThreat] = useState<DangerPerson | null>(danger.threat);
  const [busy, setBusy] = useState(false);
  const [apart, setApart] = useState<Apart>('todo');
  const [blocked, setBlocked] = useState<Step>('todo');
  const [reported, setReported] = useState<Step>('todo');
  const [mistake, setMistake] = useState<'no' | 'busy' | 'failed' | 'told'>('no');
  const raised = useRef<Promise<string | null>>(Promise.resolve(null));
  const [id, setId] = useState<string | null>(null);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  // Whoever has been blocked since goes along, so a second try still says who the danger is.
  const threatNow = useRef(danger.threat);
  const send = useCallback(() => {
    raised.current = raiseDanger({ ...danger, threat: threatNow.current })
      .then((r) => {
        if (here.current) {
          setId(r.id);
          setAlert(toAlert(r));
        }
        return r.id;
      })
      .catch(() => {
        if (here.current) setAlert('failed');
        return null;
      });
  }, [danger]);
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    send();
  }, [send]);

  // Didn't go through: tried again by itself.
  useEffect(() => {
    if (alert !== 'failed') return;
    const timer = setInterval(send, AGAIN_MS + 12_000);
    const soon = setTimeout(send, AGAIN_MS);
    return () => {
      clearInterval(timer);
      clearTimeout(soon);
    };
  }, [alert, send]);

  // Until someone on the team has seen it.
  const waiting = !!id && alert !== 'seen' && mistake !== 'told';
  useEffect(() => {
    if (!waiting || !id) return;
    const timer = setInterval(() => {
      void dangerState(id)
        .then((s) => here.current && setAlert(toAlert(s)))
        .catch(() => {});
    }, CHECK_MS);
    return () => clearInterval(timer);
  }, [waiting, id]);

  // Getting away comes first, then the block and the report. Each says for itself whether it worked, and
  // trying again only repeats what didn't.
  async function blockAndReport(person: DangerPerson) {
    setBusy(true);
    setThreat(person);
    threatNow.current = person;
    if (danger.separate && apart !== 'left' && apart !== 'removed') {
      setApart(await within(danger.separate(person), 10_000).catch((): Apart => 'failed'));
    }
    const [didBlock, didReport] = await Promise.all([
      blocked === 'ok' ||
        within(blockPerson(me, person)).then(
          () => true,
          () => false,
        ),
      reported === 'ok' ||
        within(submitReport(person, danger.room?.id ?? null, 'danger', 'Blocked by the person who pressed danger.')).then(
          () => true,
          () => false,
        ),
    ]);
    setBlocked(didBlock ? 'ok' : 'failed');
    setReported(didReport ? 'ok' : 'failed');
    setBusy(false);
    if (didBlock) void unsavePerson(me, person.id).catch(() => {});
    if (person.id !== danger.threat?.id) {
      const alertId = await raised.current;
      if (alertId) void dangerFrom(alertId, person.id).catch(() => {});
    }
  }

  async function wasMistake() {
    setMistake('busy');
    const alertId = await raised.current;
    // Nothing reached us, so there is nothing to take back.
    if (!alertId) return onClose();
    await within(dangerMistake(alertId)).then(
      () => setMistake('told'),
      () => setMistake('failed'),
    );
  }

  const started = blocked !== 'todo' || busy;
  const allDone = blocked === 'ok' && reported === 'ok' && (!danger.separate || apart === 'left' || apart === 'removed');
  const words = ALERT_WORDS[alert];
  // A host's guest in danger is never offered for blocking here. Someone tapped in a report may be the
  // danger or the one in danger, so they're one name among the others.
  const suspect = danger.threat;
  const choices = suspect ? [] : danger.others.length === 0 && danger.atRisk ? [danger.atRisk] : danger.others.filter((p) => !danger.forGuest || p.id !== danger.atRisk?.id);
  const whatItDoes = danger.room?.oneOnOne
    ? 'This ends the session at once.'
    : danger.canRemove
      ? "They'll be taken out of this room at once."
      : danger.separate
        ? "You'll leave this room at once."
        : "You won't be put in a room together again.";
  const secret = "They won't be told you blocked or reported them.";
  const outcome = [
    ...(danger.separate
      ? [{ ok: apart === 'left' || apart === 'removed', good: apart === 'removed' ? `${threat?.nickname} is out of the room` : "You've left the room", bad: "We couldn't separate you. Leave the room" }]
      : []),
    { ok: blocked === 'ok', good: `${threat?.nickname} is blocked`, bad: `We couldn't block ${threat?.nickname}. Check your connection` },
    { ok: reported === 'ok', good: `${threat?.nickname} is reported to the Circles team`, bad: "We couldn't send the report. Check your connection" },
  ];

  if (mistake === 'told') {
    return (
      <Sheet visible onClose={onClose}>
        <Text variant="title" accessibilityLiveRegion="polite">
          Thanks for telling us
        </Text>
        <Text variant="body" color="textSoft">
          The Circles team can see it was a mistake.
        </Text>
        <Button label="Close" variant="primary" onPress={onClose} />
      </Sheet>
    );
  }

  return (
    <Sheet visible onClose={onClose} dismissable={false}>
      <View accessibilityLiveRegion="polite" style={{ gap: space[2] }}>
        <Text variant="title" accessibilityRole="header">
          {words.title}
        </Text>
        <Text variant="body" color="textSoft">
          {words.line}
        </Text>
        {alert === 'failed' ? (
          <Button
            label="Try again now"
            onPress={() => {
              setAlert('sending');
              send();
            }}
          />
        ) : null}
      </View>

      {danger.privateChat ? (
        <Text variant="meta" color="textSoft">
          Your last messages with each other go to the Circles team too.
        </Text>
      ) : null}

      {EMERGENCY_NUMBER ? (
        <View style={{ gap: space[2] }}>
          <Button
            label={`Call ${EMERGENCY_NUMBER}`}
            variant="danger"
            icon={<Phone size={size.iconButton20} color={colors.onEmber} strokeWidth={size.iconStroke} />}
            accessibilityHint="Opens your phone's dialler"
            onPress={() => dial(EMERGENCY_NUMBER!)}
          />
          <Text variant="meta" color="textSoft">
            {WHERE_IT_WORKS}
          </Text>
        </View>
      ) : null}

      {started ? (
        <View accessibilityLiveRegion="polite" style={{ gap: space[3] }}>
          {busy ? (
            <Text variant="body" color="textSoft">
              {`Blocking ${threat?.nickname ?? 'them'}…`}
            </Text>
          ) : (
            outcome.map((o) =>
              o.ok ? (
                <View key={o.good} style={{ flexDirection: 'row', gap: space[3], alignItems: 'center' }}>
                  <Check size={size.iconMeta + space[1]} color={colors.live} strokeWidth={size.iconStroke} />
                  <Text variant="body" style={{ flex: 1 }}>
                    {o.good}
                  </Text>
                </View>
              ) : (
                <ErrorLine key={o.bad} message={`${o.bad}.`} />
              ),
            )
          )}
          {!busy && !allDone && threat ? <Button label="Try again" variant="primary" onPress={() => void blockAndReport(threat)} /> : null}
        </View>
      ) : suspect ? (
        <View style={{ gap: space[2] }}>
          <Button label={`Block and report ${suspect.nickname}`} variant="primary" onPress={() => void blockAndReport(suspect)} />
          <Text variant="meta" color="textSoft">
            {`${whatItDoes} ${secret}`}
          </Text>
        </View>
      ) : choices.length > 0 ? (
        <View style={{ gap: space[3] }}>
          <View style={{ gap: space[1] }}>
            <Text variant="bodyStrong">{danger.forGuest && danger.atRisk ? `Is someone here a danger to ${danger.atRisk.nickname}?` : 'Is someone here the danger?'}</Text>
            <Text variant="meta" color="textSoft">
              {`Tap them to block and report. ${whatItDoes} ${secret}`}
            </Text>
          </View>
          {choices.map((p) => (
            <Button key={p.id} label={`Block and report ${p.nickname}`} onPress={() => void blockAndReport(p)} />
          ))}
        </View>
      ) : null}

      {danger.helpOpened && danger.atRisk && !started ? (
        <View style={{ backgroundColor: colors.dangerSoft, borderRadius: radius.small, padding: space[4] }}>
          <Text variant="body">{`We've sent the help page to ${danger.atRisk.nickname}'s phone. Stay with them.`}</Text>
        </View>
      ) : null}

      <View style={{ gap: space[2] }}>
        {mistake === 'failed' ? <ErrorLine message="That didn't send. Check your connection and try again." /> : null}
        {!started ? <Button label="I pressed this by mistake" variant="quiet" loading={mistake === 'busy'} onPress={() => void wasMistake()} /> : null}
        <Button label={danger.separate && apart !== 'left' ? 'Back to the room' : 'Close'} onPress={onClose} />
      </View>
    </Sheet>
  );
}
