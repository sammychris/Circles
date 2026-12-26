import { Pressable, View } from 'react-native';
import { X } from 'lucide-react-native';
import { border, radius, size, space, useColors } from '../theme';
import { Button } from './Button';
import { TableAction } from './TableAction';
import { Text } from './Text';

export type NoticeAction = { label: string; onPress: () => void; primary?: boolean; loading?: boolean };

// Something a person has to know or act on ("You can talk now", "Miriam isn't available"). It stays on
// the page until they close it or it's no longer true; Toast is only for "Saved" and the like.
export function Notice({
  text,
  line,
  actions = [],
  onClose,
  strong = false,
}: {
  text: string;
  line?: string;
  actions?: NoticeAction[];
  // Missing while it can't be closed: a countdown, a call that's waiting for someone.
  onClose?: () => void;
  // The room is about to close, or someone needs you.
  strong?: boolean;
}) {
  const colors = useColors();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        alignSelf: 'stretch',
        backgroundColor: strong ? colors.emberTint : colors.raised,
        borderRadius: radius.card,
        borderWidth: strong ? border.hairline : 0,
        borderColor: colors.emberText,
        paddingVertical: space[3],
        paddingLeft: space[4],
        paddingRight: onClose ? space[1] : space[4],
        gap: space[3],
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <View style={{ flex: 1, gap: space[1] }}>
          <Text variant="bodyStrong" style={{ fontVariant: ['tabular-nums'] }}>
            {text}
          </Text>
          {line ? (
            <Text variant="meta" color="textSoft">
              {line}
            </Text>
          ) : null}
        </View>
        {onClose ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Got it. Close this note"
            onPress={onClose}
            style={{ width: size.iconButton, height: size.iconButton, alignItems: 'center', justifyContent: 'center' }}
          >
            <X size={size.iconMeta} color={colors.textSoft} strokeWidth={size.iconStroke} />
          </Pressable>
        ) : null}
      </View>
      {actions.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[3], paddingRight: onClose ? space[3] : 0 }}>
          {/* Never ember: in a room, that's the mic's alone. */}
          {actions.map((a) =>
            a.primary ? (
              <View key={a.label} style={{ flexGrow: 1 }}>
                <TableAction label={a.label} disabled={a.loading} onPress={a.onPress} />
              </View>
            ) : (
              <Button key={a.label} label={a.label} loading={a.loading} onPress={a.onPress} style={{ flexGrow: 1 }} />
            ),
          )}
        </View>
      ) : null}
    </View>
  );
}
