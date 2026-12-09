import { useEffect, useRef } from 'react';
import { Animated, DimensionValue, StyleProp, StyleSheet, ViewStyle } from 'react-native';

type SkeletonProps = {
  width?: DimensionValue;
  height?: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
};

// A pulsing placeholder block for first-load states -- used instead of a
// plain centered spinner on list screens, so the screen's shape is visible
// immediately instead of a blank wait.
export default function Skeleton({
  width = '100%',
  height = 14,
  borderRadius = 7,
  style,
}: SkeletonProps) {
  const pulse = useRef(new Animated.Value(0.4)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 650, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.4, duration: 650, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <Animated.View style={[styles.base, { width, height, borderRadius, opacity: pulse }, style]} />
  );
}

const styles = StyleSheet.create({
  base: { backgroundColor: '#e3e9f0' },
});
