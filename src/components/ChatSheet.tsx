import { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowUp, X } from 'lucide-react-native';
import { CHAT_MAX, looksLikePhone, type ChatMessage } from '../rooms/chat';
import { border, fonts, opacity, radius, rules, sheetHandle, size, space, type, useColors } from '../theme';
import { Button } from './Button';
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
};

// Room chat in a bottom sheet (design direction › Bottom sheet). Text only: no photos, no links that
// open, nothing kept after the room.
export function ChatSheet({ visible, messages, pausedReason, onClose, onSend, onTakeBack, onPerson }: Props) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [sending, setSending] = useState(false);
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

  // A phone number is asked about first: everyone in the room would see it, and it can't be unseen.
  const [phone, setPhone] = useState(false);
  const send = async (sure = false) => {
    if (sending || draft.trim().length === 0) return;
    if (!sure && looksLikePhone(draft)) {
      setPhone(true);
      return;
    }
    setPhone(false);
    setSending(true);
    const result = await onSend(draft);
    setSending(false);
    if (result === 'sent') {
      setDraft('');
      setNote(null);
      atBottom.current = true;
    } else if (result === 'tooFast') setNote('Slow down a little. Try again in a few seconds.');
    else if (result === 'failed') setNote("That didn't send. Check your connection.");
  };

  const paused = !!pausedReason;
  const canSend = draft.trim().length > 0 && !sending && !paused;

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
            {messages.length === 0 ? (
              <Text variant="body" color="textSoft">
                Nothing since you came in. Say hello. Chat isn't kept anywhere, so earlier messages don't show.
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

          {note || pausedReason ? (
            <Text variant="meta" color="textSoft" accessibilityLiveRegion="polite">
              {pausedReason ?? note}
            </Text>
          ) : null}

          {phone ? (
            <View accessibilityLiveRegion="polite" style={{ gap: space[3], backgroundColor: colors.raised, borderRadius: radius.small, padding: space[4] }}>
              <Text variant="bodyStrong">That looks like a phone number</Text>
              <Text variant="meta" color="textSoft">
                Everyone in this room will see it, and could keep it. You can stay friends here without it: save each other after the room.
              </Text>
              <View style={{ flexDirection: 'row', gap: space[3] }}>
                <Button label="Don't send" onPress={() => setPhone(false)} style={{ flex: 1 }} />
                <Button label="Send anyway" variant="quiet" onPress={() => void send(true)} style={{ flex: 1 }} />
              </View>
            </View>
          ) : null}

          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[3] }}>
            <TextInput
              accessibilityLabel="Write a message"
              placeholder={paused ? 'Chat is paused' : 'Write a message'}
              placeholderTextColor={colors.textMeta}
              selectionColor={colors.ember}
              maxFontSizeMultiplier={rules.maxTextScale}
              editable={!paused}
              value={draft}
              onChangeText={(t) => {
                setDraft(t);
                setPhone(false);
              }}
              // On a computer, Enter sends and Shift+Enter starts a new line.
              onKeyPress={(e) => {
                const key = e.nativeEvent as { key: string; shiftKey?: boolean; isComposing?: boolean };
                if (Platform.OS !== 'web' || key.key !== 'Enter' || key.shiftKey || key.isComposing) return;
                e.preventDefault();
                void send();
              }}
              maxLength={CHAT_MAX}
              multiline
              numberOfLines={1}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              style={{
                flex: 1,
                minHeight: size.input,
                maxHeight: size.input * 2,
                paddingHorizontal: space[4],
                paddingTop: space[4],
                paddingBottom: space[4],
                borderRadius: radius.small,
                borderWidth: border.input,
                borderColor: focused ? colors.text : colors.line,
                backgroundColor: colors.surface,
                color: colors.text,
                fontFamily: fonts.regular,
                fontSize: type.body.fontSize,
                textAlignVertical: 'top',
                opacity: paused ? opacity.disabled : 1,
              }}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send"
              accessibilityState={{ disabled: !canSend }}
              disabled={!canSend}
              onPress={() => void send()}
              style={({ pressed }) => ({
                width: size.input,
                height: size.input,
                borderRadius: radius.pill,
                backgroundColor: canSend ? colors.text : colors.raised,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: pressed ? opacity.pressed : 1,
              })}
            >
              <ArrowUp size={size.icon} color={canSend ? colors.bg : colors.disabled} strokeWidth={size.iconStroke} />
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
