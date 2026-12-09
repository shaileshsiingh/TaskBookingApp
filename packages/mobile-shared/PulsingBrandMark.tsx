import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text } from 'react-native';

type PulsingBrandMarkProps = {
  letter?: string;
  size?: number;
};

// The square brand-letter mark, with a slow, gentle breathing scale loop --
// a small bit of life on screens that otherwise sit still (sign-in, loading).
export default function PulsingBrandMark({ letter = 'T', size = 48 }: PulsingBrandMarkProps) {
  const scale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(scale, {
          toValue: 1.08,
          duration: 1400,
          useNativeDriver: true,
        }),
        Animated.timing(scale, {
          toValue: 1,
          duration: 1400,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [scale]);

  return (
    <Animated.View
      style={[
        styles.mark,
        {
          width: size,
          height: size,
          borderRadius: size * 0.3,
          transform: [{ scale }],
        },
      ]}
    >
      <Text style={[styles.letter, { fontSize: size * 0.45 }]}>{letter}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  mark: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.22)',
    borderColor: 'rgba(255,255,255,0.4)',
    borderWidth: 1,
    justifyContent: 'center',
  },
  letter: { color: '#fff', fontWeight: '700' },
});
