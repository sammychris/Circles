import { View } from 'react-native';
import { AlertTriangle, Ban, Bookmark, Check, Flag, MessageCircle, Users } from 'lucide-react-native';
import { border, size, space, useColors } from '../theme';
import { Avatar } from './Avatar';
import { Button } from './Button';
import { Sheet } from './Sheet';
import { Text } from './Text';

export type SheetPerson = { id: string; nickname: string; isHost?: boolean };

type Props = {
  person: SheetPerson | null;
  saved: boolean;
  // They saved you back: you're friends, and it isn't a secret between the two of you.
  friend?: boolean;
  onClose: () => void;
  onToggleSave: (person: SheetPerson) => void;
  onBlock: (person: SheetPerson) => void;
  onReport: (person: SheetPerson) => void;
  // The danger button: this person is putting you in danger. Alerts the Circles team at once.
  onDanger: (person: SheetPerson) => void;
  // Write to them, just the two of you. Missing where you can't.
  onMessage?: (person: SheetPerson) => void;
  // From your chat with a friend: a room for the two of you.
  onInvite?: (person: SheetPerson) => void;
};

// Tap someone in the room (docs/screens/08-mini-profile.png). Only the nickname is ever shown.
export function MiniProfileSheet({ person, saved, friend = false, onClose, onToggleSave, onBlock, onReport, onDanger, onMessage, onInvite }: Props) {
  const colors = useColors();
  if (!person) return null;
  // Three side by side, on the smallest phones too.
  const third = { flex: 1, paddingHorizontal: space[1] };
  return (
    <Sheet visible onClose={onClose}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[4] }}>
        <Avatar userId={person.id} nickname={person.nickname} diameter={size.avatarRoom} />
        <View style={{ flex: 1, gap: space[1] }}>
          <Text variant="title" numberOfLines={1}>
            {person.nickname}
          </Text>
          {person.isHost ? (
            <Text variant="meta" color="textSoft">
              Host
            </Text>
          ) : null}
        </View>
      </View>

      {onInvite ? (
        <Button
          label={`Invite ${person.nickname} to a room`}
          variant="primary"
          icon={<Users size={size.iconButton20} color={colors.onEmber} strokeWidth={size.iconStroke} />}
          onPress={() => onInvite(person)}
        />
      ) : null}
      <View style={{ gap: space[3] }}>
        {onMessage ? (
          <Button
            label={`Message ${person.nickname}`}
            icon={<MessageCircle size={size.iconButton20} color={colors.text} strokeWidth={size.iconStroke} />}
            onPress={() => onMessage(person)}
          />
        ) : null}
        <Button
          label={saved ? `Saved ${person.nickname}` : `Save ${person.nickname}`}
          variant={saved ? 'secondary' : 'primary'}
          icon={
            saved ? (
              <Check size={size.iconButton20} color={colors.text} strokeWidth={size.iconStroke} />
            ) : (
              <Bookmark size={size.iconButton20} color={colors.onEmber} strokeWidth={size.iconStroke} />
            )
          }
          onPress={() => onToggleSave(person)}
          // Selected look: 2 px warm-white border, a check, never colour alone.
          style={saved ? { borderWidth: border.selected, borderColor: colors.selectedBorder } : undefined}
        />
        <Text variant="meta" color="textMeta" center>
          {friend ? onInvite ? 'Tap to remove them from your friends.' : `You and ${person.nickname} are friends. Find each other in People.` : `It's secret. Only if ${person.nickname} saves you too do you both find out.`}
        </Text>
      </View>

      <View style={{ height: border.hairline, backgroundColor: colors.divider }} />

      <View style={{ flexDirection: 'row', justifyContent: 'space-evenly' }}>
        <Button
          label="Block"
          variant="quiet"
          style={third}
          icon={<Ban size={size.iconButton20} color={colors.textSoft} strokeWidth={size.iconStroke} />}
          onPress={() => onBlock(person)}
        />
        <Button
          label="Report"
          variant="quiet"
          style={third}
          icon={<Flag size={size.iconButton20} color={colors.textSoft} strokeWidth={size.iconStroke} />}
          onPress={() => onReport(person)}
        />
        <Button
          label="Danger"
          variant="quiet"
          style={third}
          accessibilityHint="Alerts the Circles team straight away"
          icon={<AlertTriangle size={size.iconButton20} color={colors.danger} strokeWidth={size.iconStroke} />}
          onPress={() => onDanger(person)}
        />
      </View>
      <Text variant="meta" color="textMeta" center>
        Danger alerts the Circles team straight away.
      </Text>
    </Sheet>
  );
}
