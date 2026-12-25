import { View } from 'react-native';
import type { RoomRequest, SupportStatus } from '../../rooms/api';
import { useHere } from '../../rooms/here';
import { radius, space, useColors } from '../../theme';
import { Button } from '../Button';
import { Text } from '../Text';

// For trained hosts only: a support room whose host dropped or left still has people in it. It's the way
// back for the host who lost their connection, and any other host can step in.
export function RoomNeedsHost({ status, onEnter }: { status: SupportStatus | null; onEnter: (r: RoomRequest) => void }) {
  const colors = useColors();
  const here = useHere();
  const room = status?.iAmHost ? status.needsHost : null;
  if (!room || room.roomId === here) return null;
  return (
    <View accessibilityLiveRegion="polite" style={{ backgroundColor: colors.emberTint, borderRadius: radius.card, padding: space[4], gap: space[3] }}>
      <View style={{ gap: space[1] }}>
        <Text variant="heading">A support room has no host</Text>
        <Text variant="meta" color="textSoft">
          {`${room.here === 1 ? '1 person is' : `${room.here} people are`} still in it. It closes soon unless a host goes in.`}
        </Text>
      </View>
      <Button label="Go in and host" variant="primary" onPress={() => onEnter({ kind: 'join', roomId: room.roomId })} />
    </View>
  );
}
