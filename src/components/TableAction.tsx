import { Pressable } from 'react-native';
import { border, fonts, opacity, radius, size, type as typeScale, useColors } from '../theme';
import { Text } from './Text';

// Table action button (design direction › Table action button): warm-white fill, strong but not ember,
// so the mic stays the room's one ember action.
// `quiet`: the same button with an outline, when it isn't what most people want to press.
export function TableAction({ label, onPress, disabled, quiet }: { label: string; onPress: () => void; disabled?: boolean; quiet?: boolean }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        opacity: disabled ? opacity.disabled : pressed ? opacity.pressed : 1,
        height: size.tableAction,
        borderRadius: radius.pill,
        backgroundColor: quiet ? 'transparent' : colors.text,
        borderWidth: quiet ? border.selected : 0,
        borderColor: colors.line,
        alignItems: 'center',
        justifyContent: 'center',
      })}
    >
      <Text style={{ color: quiet ? colors.text : colors.bg, fontFamily: fonts.extraBold, fontSize: typeScale.body.fontSize }}>{label}</Text>
    </Pressable>
  );
}
