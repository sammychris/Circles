import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { radius, space, useColors } from '../theme';
import { Text } from './Text';

// Long enough to read: at least 3 seconds, more for a longer line. Anything a person has to act on is a
// Notice instead, which stays (src/components/Notice.tsx).
const showMs = (message: string) => Math.min(8000, Math.max(3000, message.length * 70));

export function Toast({ message, onDone }: { message: string | null; onDone: () => void }) {
  const colors = useColors();
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => done.current(), showMs(message));
    return () => clearTimeout(timer);
  }, [message]);

  if (!message) return null;
  return (
    <View
      pointerEvents="none"
      accessibilityLiveRegion="polite"
      style={{
        alignSelf: 'center',
        backgroundColor: colors.raised,
        borderRadius: radius.pill,
        paddingHorizontal: space[5],
        paddingVertical: space[3],
      }}
    >
      <Text variant="bodyStrong">{message}</Text>
    </View>
  );
}
