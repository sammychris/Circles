import { View } from 'react-native';
import type { Light, RoomRequest } from '../rooms/api';
import { nightlyLine, nightlyNext } from '../rooms/nightly';
import { canGoIn, type ScheduledRoom } from '../rooms/schedule';
import { radius, space, useColors } from '../theme';
import { DoorLight } from './DoorLight';
import { ScheduledRow } from './Scheduled';

// The nightly hour on Home, right under the doors: when it is and Remind me, or Go in while it's on.
// Lit like a door when there are people in it and a seat.
export function NightlyCard({
  rooms,
  light,
  hereNight,
  onToggle,
  onEnter,
}: {
  rooms: ScheduledRoom[];
  light: Light | null;
  // The night of the room you're in (minimised), if it's one of these.
  hereNight: string | null;
  onToggle: (room: ScheduledRoom) => void;
  onEnter: (r: RoomRequest) => void;
}) {
  const colors = useColors();
  const room = nightlyNext(rooms, light?.here ?? 0);
  if (!room) return null;
  const open = canGoIn(room.startsAt);
  const inIt = room.id === hereNight;
  return (
    <View style={{ backgroundColor: colors.surface, borderRadius: radius.card, paddingHorizontal: space[4], paddingVertical: space[1], overflow: 'hidden' }}>
      {open && light && light.here > 0 && light.seat ? <DoorLight /> : null}
      <ScheduledRow
        room={room}
        line={inIt ? "You're in it" : nightlyLine(room, open, light)}
        action={inIt ? 'Open' : undefined}
        lit={open}
        onToggle={() => onToggle(room)}
        onGoIn={() => onEnter({ kind: 'scheduled', scheduledId: room.id })}
      />
    </View>
  );
}
