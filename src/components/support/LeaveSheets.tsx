import { View } from 'react-native';
import { space } from '../../theme';
import { Button } from '../Button';
import { Sheet } from '../Sheet';
import { Text } from '../Text';

export type LeaveAsk = 'session' | 'support' | null;

// Leaving a support room or a one-on-one never cuts anyone off by surprise: a host closes the room with
// time for goodbyes, and either person in a one-on-one can end it for both or step out and come back.
export function LeaveSheet({
  ask,
  otherHost,
  busy,
  onClose,
  onStepOut,
  onEnd,
  onEndSoon,
}: {
  ask: LeaveAsk;
  // Another trained host who stays with the room.
  otherHost: string | null;
  busy: boolean;
  onClose: () => void;
  onStepOut: () => void;
  onEnd: () => void;
  onEndSoon: () => void;
}) {
  const session = ask === 'session';
  return (
    <Sheet visible={!!ask} onClose={onClose}>
      <View style={{ gap: space[2] }}>
        <Text variant="title" accessibilityRole="header">
          {session ? 'Is the session over?' : otherHost ? 'Leave the room?' : 'End the room?'}
        </Text>
        <Text variant="body" color="textSoft">
          {session
            ? 'End it for both of you, or step out for a moment. If you step out, the clock stops and you can come back.'
            : otherHost
              ? `${otherHost} is a host too, and stays with everyone.`
              : 'People get two minutes to say goodbye, and everyone sees the time. If you only step out, they can finish talking, and the room closes after 5 minutes unless a host is back.'}
        </Text>
      </View>
      <View style={{ gap: space[3] }}>
        {session ? (
          <Button label="End the session" variant="primary" loading={busy} onPress={onEnd} />
        ) : otherHost ? (
          <Button label="Leave" variant="primary" onPress={onStepOut} />
        ) : (
          <Button label="End in 2 minutes" variant="primary" onPress={onEndSoon} />
        )}
        {session || !otherHost ? <Button label="Step out, I'll be back" onPress={onStepOut} /> : null}
        {!session ? <Button label="End the room now" loading={busy} onPress={onEnd} /> : null}
        <Button label="Stay" variant="quiet" onPress={onClose} />
      </View>
    </Sheet>
  );
}
