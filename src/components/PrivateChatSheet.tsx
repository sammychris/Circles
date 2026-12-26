import { KeyboardAvoidingView, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MoreHorizontal, X } from 'lucide-react-native';
import type { PrivatePerson } from '../lib/privateChat';
import { radius, sheetHandle, size, space, useColors } from '../theme';
import { PrivateChatView } from './PrivateChatView';
import { Text } from './Text';
import { TopIcon } from './TopIcon';

type Props = {
  me: string;
  person: PrivatePerson | null;
  room: { id: string; here: boolean; friend: boolean; paused: string | null };
  onClose: () => void;
  onMore: (person: PrivatePerson) => void;
  onReport: (person: PrivatePerson, messageId: string | null) => void;
  onBlock: (person: PrivatePerson) => void;
  onSent: () => void;
};

// A private chat over the room you're in: the room, and its voice, go on behind it.
export function PrivateChatSheet({ me, person, room, onClose, onMore, onReport, onBlock, onSent }: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={!!person} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end' }} behavior="padding">
        <Pressable accessibilityRole="button" accessibilityLabel="Close messages" onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]} />
        <View
          style={{
            flex: 1,
            marginTop: insets.top + size.bottomNav,
            backgroundColor: colors.bg,
            borderTopLeftRadius: radius.sheet,
            borderTopRightRadius: radius.sheet,
            paddingHorizontal: space.gutter,
            paddingTop: space[3],
            paddingBottom: space[4] + insets.bottom,
            gap: space[3],
          }}
        >
          <View style={{ alignSelf: 'center', width: sheetHandle.width, height: sheetHandle.height, borderRadius: radius.pill, backgroundColor: colors.seatEmpty }} />
          {person ? (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text variant="title" accessibilityRole="header" numberOfLines={1} style={{ flex: 1 }}>
                  {person.nickname}
                </Text>
                <TopIcon Icon={MoreHorizontal} label={`More: save, block or report ${person.nickname}`} onPress={() => onMore(person)} />
                <TopIcon Icon={X} label="Close messages" onPress={onClose} />
              </View>
              <PrivateChatView
                key={person.id}
                me={me}
                person={person}
                room={room}
                onReport={(id) => onReport(person, id)}
                onBlock={() => onBlock(person)}
                onSent={onSent}
              />
            </>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
