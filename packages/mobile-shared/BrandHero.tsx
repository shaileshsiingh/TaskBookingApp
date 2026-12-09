import { ReactNode } from 'react';
import { StyleProp, StyleSheet, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

type BrandHeroProps = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  colors?: readonly [string, string, ...string[]];
};

// The house gradient -- brand blue sliding into a deeper indigo. Used
// anywhere a flat card felt like it needed more presence (hero sections,
// auth screens) without introducing a whole new color family.
const HOUSE_GRADIENT = ['#1877f2', '#4b3fd6'] as const;

export default function BrandHero({ children, style, colors = HOUSE_GRADIENT }: BrandHeroProps) {
  return (
    <LinearGradient
      colors={colors}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.base, style]}
    >
      {children}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  base: { borderRadius: 22, overflow: 'hidden' },
});
