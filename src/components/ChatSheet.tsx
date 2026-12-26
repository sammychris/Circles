import { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { CHAT_MAX, type ChatMessage } from '../rooms/chat';
import type { PrivateChat, PrivatePerson } from '../lib/privateChat';
import { radius, sheetHandle, size, space, useColors } from '../theme';
import { Composer } from './Composer';
import { PrivateRow } from './PrivateRow';
import { Text } from './Text';

type Props = {
  visible: boolean;
  messages: ChatMessage[];
  // Why sending is paused right now (the room isn't live), or null when chat is open.
  pausedReason: string | null;
  onClose: () => void;
  onSend: (text: string) => Promise<'sent' | 'empty' | 'tooFast' | 'failed'>;
  onTakeBack: (key: string) => Promise<boolean>;
  // Tapping a name opens save, block and report for that person.
  onPerson: (person: { id: string; nickname: string }) => void;
  // Your chats with one person each, with people who are in this room now.
  privates?: PrivateChat[];
  onPrivate?: (person: PrivatePerson) => void;
};

// Room chat in a bottom sheet (design direction › Bottom sheet). Text only: no photos, no links that
// open, nothing kept after the room.
export function ChatSheet({ visible, messages, pausedReason, onClose, onSend, onTakeBack, onPerson, privates = [], onPrivate }: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const draft = useRef('');
  const [note, setNote] = useState<string | null>(null);
  const [keyboardUp, setKeyboardUp] = useState(false);
  const list = useRef<ScrollView>(null);
  // Only follow new messages when the person is already at the bottom, not while reading back.
  const atBottom = useRef(true);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardUp(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardUp(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  useEffect(() => {
    if (visible) atBottom.current = true;
  }, [visible]);

  useEffect(() => {
    if (visible && atBottom.current) setTimeout(() => list.current?.scrollToEnd({ animated: true }), 0);
  }, [visible, messages.length]);

  const send = async (text: string) => {
    const result = await onSend(text);
    if (result === 'sent') {
      setNote(null);
      atBottom.current = true;
    } else if (result === 'tooFast') setNote('Slow down a little. Try again in a few seconds.');
    else if (result === 'failed') setNote("That didn't send. Check your connection.");
    return result === 'sent';
  };

  const paused = !!pausedReason;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end' }} behavior="padding">
        {/* The scrim sits behind the sheet, so screen readers can reach every message on its own. */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close chat"
          onPress={onClose}
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
        />
        <View
          style={{
            flexShrink: 1,
            backgroundColor: colors.surface,
            borderTopLeftRadius: radius.sheet,
            borderTopRightRadius: radius.sheet,
            paddingHorizontal: space.gutter,
            paddingTop: space[3],
            paddingBottom: space[5] + (keyboardUp ? 0 : insets.bottom),
            marginTop: insets.top,
            gap: space[5],
          }}
        >
          <View
            style={{
              alignSelf: 'center',
              width: sheetHandle.width,
              height: sheetHandle.height,
              borderRadius: radius.pill,
              backgroundColor: colors.seatEmpty,
            }}
          />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text variant="title" accessibilityRole="header">
              Chat
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close chat"
              onPress={onClose}
              style={{ width: size.iconButton, height: size.iconButton, alignItems: 'center', justifyContent: 'center' }}
            >
              <X size={size.icon} color={colors.textSoft} strokeWidth={size.iconStroke} />
            </Pressable>
          </View>

          <ScrollView
            ref={list}
            style={{ maxHeight: size.sheetList, flexShrink: 1 }}
            contentContainerStyle={{ gap: space[4] }}
            keyboardShouldPersistTaps="handled"
            scrollEventThrottle={100}
            onScroll={({ nativeEvent: e }) => {
              atBottom.current = e.contentOffset.y + e.layoutMeasurement.height >= e.contentSize.height - space[7];
            }}
          >
            {privates.length > 0 && onPrivate ? (
              <View>
                <Text variant="heading" accessibilityRole="header">
                  Just the two of you
                </Text>
                {privates.map((c) => (
                  <PrivateRow key={c.person.id} person={c.person} chat={c} onPress={() => onPrivate(c.person)} />
                ))}
                <Text variant="heading" accessibilityRole="header" style={{ paddingTop: space[4] }}>
                  Everyone here
                </Text>
              </View>
            ) : null}
            {messages.length === 0 ? (
              <Text variant="body" color="textSoft">
                Nothing since you came in. Say hello. This chat isn't kept anywhere, so earlier messages don't show.
              </Text>
            ) : (
              messages.map((m) => (
                <View key={m.id} style={{ gap: space[1] }}>
                  {m.mine ? (
                    <Text variant="metaStrong" color="textMeta">
                      You
                    </Text>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${m.nickname}. Opens save, block and report`}
                      onPress={() => onPerson({ id: m.from, nickname: m.nickname })}
                      style={{ alignSelf: 'flex-start', minHeight: size.minTarget, minWidth: size.minTarget, justifyContent: 'center' }}
                    >
                      <Text variant="metaStrong">{m.nickname}</Text>
                    </Pressable>
                  )}
                  <Text variant="body" color="textSoft" selectable>
                    {m.text}
                  </Text>
                  {m.mine && m.key ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Take back "${m.text}"`}
                      onPress={() =>
                        void onTakeBack(m.key as string).then((ok) =>
                          setNote(ok ? 'Taken back. Someone may have read it already.' : "That didn't work. Check your connection."),
                        )
                      }
                      hitSlop={space[2]}
                      style={{ alignSelf: 'flex-start', minHeight: size.iconButton20 + space[2], justifyContent: 'center' }}
                    >
                      <Text variant="tiny" color="textMeta" style={{ textDecorationLine: 'underline' }}>
                        Take back
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              ))
            )}
          </ScrollView>

          <Composer
            maxLength={CHAT_MAX}
            paused={paused}
            placeholder={paused ? 'Chat is paused' : undefined}
            note={pausedReason ?? note}
            phoneLine="Everyone in this room will see it, and could keep it. You can stay friends here without it: save each other after the room."
            onSend={send}
            draft={draft.current}
            onDraft={(t) => {
              draft.current = t;
            }}
          />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
