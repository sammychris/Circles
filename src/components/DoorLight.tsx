import { useState } from 'react';
import { View } from 'react-native';
import { doorLight, effects, useColors } from '../theme';
import { Glow } from './Glow';

// Light from under a door: people are inside (design direction › Lit doors). The room's own lamp, seen
// from outside. Sits behind a card's content (the card clips it) and stands still. Always with words
// that say how many are inside, never on its own.
export function DoorLight() {
  const colors = useColors();
  const [box, setBox] = useState({ width: 0, height: 0 });
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={(e) => setBox(e.nativeEvent.layout)}
      style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: effects.doorWarmth }}
    >
      {box.width > 0 ? (
        <Glow diameter={box.width * doorLight.spread} centerX={box.width / 2} centerY={box.height} strength={doorLight.strength} />
      ) : null}
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: doorLight.sill, backgroundColor: colors.ember, opacity: doorLight.sillOpacity }} />
    </View>
  );
}
