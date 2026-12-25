import { useState } from 'react';
import { Platform, Pressable, TextInput, View } from 'react-native';
import { ArrowUp } from 'lucide-react-native';
import { looksLikePhone } from '../rooms/chat';
import { border, fonts, opacity, radius, rules, size, space, type, useColors } from '../theme';
import { Button } from './Button';
import { Text } from './Text';

type Props = {
  maxLength: number;
  paused?: boolean;
  placeholder?: string;
  // Why, when it's paused, or what went wrong with the last one.
  note?: string | null;
  // Who would see a phone number, said before it's sent: it can't be unseen.
  phoneLine: string;
  // Keeps what was typed when it answers false.
  onSend: (text: string) => Promise<boolean> | boolean;
  // What was being written, kept while the page is away.
  draft?: string;
  onDraft?: (text: string) => void;
};

// Where a message is written: the room's chat and private messages share it.
export function Composer({ maxLength, paused = false, placeholder = 'Write a message', note, phoneLine, onSend, draft, onDraft }: Props) {
  const colors = useColors();
  const [text, setText] = useState(draft ?? '');
  const [focused, setFocused] = useState(false);
  const [sending, setSending] = useState(false);
  const [phone, setPhone] = useState(false);
  const change = (t: string) => {
    setText(t);
    setPhone(false);
    onDraft?.(t);
  };
  const send = async (sure = false) => {
    if (sending || paused || text.trim().length === 0) return;
    if (!sure && looksLikePhone(text)) {
      setPhone(true);
      return;
    }
    setPhone(false);
    setSending(true);
    const went = await onSend(text);
    setSending(false);
    if (went) change('');
  };
  const canSend = text.trim().length > 0 && !sending && !paused;

  return (
    <View style={{ gap: space[4] }}>
      {note ? (
        <Text variant="meta" color="textSoft" accessibilityLiveRegion="polite">
          {note}
        </Text>
      ) : null}

      {phone ? (
        <View accessibilityLiveRegion="polite" style={{ gap: space[3], backgroundColor: colors.raised, borderRadius: radius.small, padding: space[4] }}>
          <Text variant="bodyStrong">That looks like a phone number</Text>
          <Text variant="meta" color="textSoft">
            {phoneLine}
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
          placeholder={placeholder}
          placeholderTextColor={colors.textMeta}
          selectionColor={colors.ember}
          maxFontSizeMultiplier={rules.maxTextScale}
          editable={!paused}
          value={text}
          onChangeText={change}
          // On a computer, Enter sends and Shift+Enter starts a new line.
          onKeyPress={(e) => {
            const key = e.nativeEvent as { key: string; shiftKey?: boolean; isComposing?: boolean };
            if (Platform.OS !== 'web' || key.key !== 'Enter' || key.shiftKey || key.isComposing) return;
            e.preventDefault();
            void send();
          }}
          maxLength={maxLength}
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
  );
}
