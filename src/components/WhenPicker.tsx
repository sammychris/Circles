import { Pressable, View } from 'react-native';
import { Check, Minus, Plus } from 'lucide-react-native';
import { WEEKDAYS_SHORT, clockWords } from '../lib/when';
import { border, fonts, opacity, radius, size, space, useColors } from '../theme';
import { Text } from './Text';

// One choice in a row of pills. Selected: 2 px warm-white border and a check, never colour alone.
export function Pill({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      aria-checked={selected}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: size.minTarget,
        minWidth: size.minTarget,
        paddingHorizontal: space[4],
        borderRadius: radius.pill,
        borderWidth: border.selected,
        borderColor: selected ? colors.selectedBorder : 'transparent',
        backgroundColor: selected ? colors.raised : colors.surface,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: space[1],
        opacity: pressed ? opacity.pressed : 1,
      })}
    >
      {selected ? <Check size={size.iconMeta} color={colors.text} strokeWidth={size.iconStroke} /> : null}
      <Text variant="metaStrong" style={selected ? { fontFamily: fonts.extraBold } : undefined}>
        {label}
      </Text>
    </Pressable>
  );
}

function Face({ Icon, color }: { Icon: typeof Minus; color: string }) {
  return <Icon size={size.icon} color={color} strokeWidth={size.iconStroke} />;
}

const STEP_MIN = 15;
const DAY_MIN = 24 * 60;

// A time of day in 15-minute steps, or whole hours. Big buttons either side, the time in the middle.
export function TimeStepper({ minutes, onChange }: { minutes: number; onChange: (m: number) => void }) {
  const colors = useColors();
  const at = new Date(2026, 0, 1, Math.floor(minutes / 60), minutes % 60);
  const button = (label: string, face: typeof Minus | string, delta: number) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => onChange((minutes + delta + DAY_MIN) % DAY_MIN)}
      style={({ pressed }) => ({
        width: size.minTarget + space[2],
        height: size.minTarget + space[2],
        borderRadius: radius.pill,
        backgroundColor: colors.surface,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? opacity.pressed : 1,
      })}
    >
      {typeof face === 'string' ? <Text variant="metaStrong">{face}</Text> : <Face Icon={face} color={colors.text} />}
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
      {button('1 hour earlier', '−1 h', -4 * STEP_MIN)}
      {button('15 minutes earlier', Minus, -STEP_MIN)}
      <Text variant="title" accessibilityLiveRegion="polite" style={{ minWidth: size.rowAction, textAlign: 'center' }}>
        {clockWords(at)}
      </Text>
      {button('15 minutes later', Plus, STEP_MIN)}
      {button('1 hour later', '+1 h', 4 * STEP_MIN)}
    </View>
  );
}

// The next whole hour, as minutes after midnight (a sensible first time to offer).
export function nextHour(now = new Date()): number {
  return ((now.getHours() + 1) % 24) * 60;
}

// Today, Tomorrow, then the next days by name ("Fri 2").
export function dayChoices(count = 7, now = new Date()): { offset: number; label: string }[] {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() + i);
    return { offset: i, label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : `${WEEKDAYS_SHORT[d.getDay()]} ${d.getDate()}` };
  });
}

// That many days from today, at that time.
export function dateAt(dayOffset: number, minutes: number, now = new Date()): Date {
  const d = new Date(now);
  d.setDate(d.getDate() + dayOffset);
  d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return d;
}
