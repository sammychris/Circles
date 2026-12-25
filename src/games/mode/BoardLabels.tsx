import { View } from 'react-native';
import { Text } from '../../components/Text';
import { gameMode, space } from '../../theme';

// The letter and number at the edge of an 8 × 8 board, so people can say "the piece on c3" out loud.
// `i` is the square (0..63, row by row from a8). Letters run along the bottom, numbers up the left side,
// whichever way round the board is.
export function BoardLabels({ i, flip }: { i: number; flip: boolean }) {
  const d = flip ? 63 - i : i;
  const letter = d >= 56 ? String.fromCharCode(97 + (i % 8)) : null;
  const number = d % 8 === 0 ? String(8 - Math.floor(i / 8)) : null;
  if (!letter && !number) return null;
  const style = { fontSize: gameMode.boardLabel, lineHeight: gameMode.boardLabel + space[1] / 2 };
  return (
    <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
      {number ? (
        <Text allowFontScaling={false} variant="tiny" color="textMeta" style={{ ...style, position: 'absolute', left: space[1] / 2, top: 0 }}>
          {number}
        </Text>
      ) : null}
      {letter ? (
        <Text allowFontScaling={false} variant="tiny" color="textMeta" style={{ ...style, position: 'absolute', right: space[1] / 2, bottom: 0 }}>
          {letter}
        </Text>
      ) : null}
    </View>
  );
}
