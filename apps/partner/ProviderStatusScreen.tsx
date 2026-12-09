import { StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { AnimatedPressable, BrandHero, PulsingBrandMark } from '@task-platform/mobile-shared';

const PARTNER_GRADIENT = ['#0891b2', '#1877f2'] as const;

type ProviderStatusScreenProps = {
  error: string;
  name: string;
  verified: boolean;
  onSignOut: () => void;
};

export default function ProviderStatusScreen({
  error,
  name,
  verified,
  onSignOut,
}: ProviderStatusScreenProps) {
  return (
    <View style={styles.screen}>
      <StatusBar style="dark" />
      <BrandHero colors={PARTNER_GRADIENT} style={styles.hero}>
        <PulsingBrandMark />
        <Text style={styles.heroBrandName}>Taskly Partner</Text>
        <Text style={styles.heroEyebrow}>PROVIDER ACCOUNT</Text>
        <Text style={styles.heroTitle}>Welcome, {name}.</Text>
      </BrandHero>
      <View style={styles.statusCard}>
        <Text style={styles.statusTitle}>
          {verified ? 'Provider verified' : 'Application received'}
        </Text>
        <Text style={styles.statusText}>
          {verified
            ? 'Your account is verified. Provider job tools are the next part of the app to build.'
            : 'An administrator needs to review your services before you can receive bookings.'}
        </Text>
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <AnimatedPressable accessibilityRole="button" onPress={onSignOut} style={styles.button}>
        <Text style={styles.buttonText}>Sign out</Text>
      </AnimatedPressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    backgroundColor: '#f1f3f6',
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  hero: {
    paddingHorizontal: 20,
    paddingTop: 26,
    paddingBottom: 22,
    shadowColor: '#0b3a4a',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 20,
    elevation: 6,
  },
  heroBrandName: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
    marginTop: 10,
  },
  heroEyebrow: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.1,
    marginTop: 18,
  },
  heroTitle: {
    color: '#fff',
    fontSize: 27,
    fontWeight: '700',
    letterSpacing: -0.7,
    marginTop: 7,
  },
  statusCard: {
    backgroundColor: '#fff',
    borderColor: '#e3e7eb',
    borderRadius: 15,
    borderWidth: 1,
    marginTop: 21,
    padding: 17,
    shadowColor: '#2a3647',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 1,
  },
  statusTitle: { color: '#22354d', fontSize: 14, fontWeight: '700' },
  statusText: { color: '#67717e', fontSize: 12, lineHeight: 18, marginTop: 7 },
  error: { color: '#a44338', fontSize: 11, lineHeight: 16, marginTop: 12 },
  button: {
    alignItems: 'center',
    backgroundColor: '#1877f2',
    borderRadius: 12,
    justifyContent: 'center',
    marginTop: 16,
    minHeight: 48,
  },
  buttonText: { color: '#fff', fontSize: 13, fontWeight: '700' },
});
