import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import AuthScreen, { AuthProfileInput } from './AuthScreen';
import ProviderJobsScreen from './ProviderJobsScreen';
import ProviderStatusScreen from './ProviderStatusScreen';
import { apiBaseUrl, authClient, fetchJson } from '@task-platform/mobile-shared';

type CurrentUser = {
  id: string;
  role: 'CUSTOMER' | 'PROVIDER' | 'ADMIN';
  name: string;
  phone: string;
  providerVerified: boolean;
  providerAvailable: boolean;
};

async function syncCurrentUser(input?: Partial<AuthProfileInput>) {
  const cookie = await authClient.getCookie();
  if (!cookie) {
    throw new Error('Your sign-in session was not saved. Please try again.');
  }

  return fetchJson<CurrentUser>(`${apiBaseUrl}/me`, {
    method: input ? 'POST' : 'GET',
    headers: {
      cookie,
      ...(input ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(input ? { body: JSON.stringify(input) } : {}),
  });
}

export default function App() {
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    let isMounted = true;

    const restoreSession = async () => {
      try {
        const { data, error: sessionError } = await authClient.getSession();
        if (sessionError) throw new Error(sessionError.message);
        if (!data?.session) return;

        const user = await syncCurrentUser();
        if (isMounted) setCurrentUser(user);
      } catch (restoreError) {
        if (isMounted) {
          setAuthError(
            restoreError instanceof Error
              ? restoreError.message
              : 'Could not restore your sign-in session.',
          );
        }
      } finally {
        if (isMounted) setIsCheckingAuth(false);
      }
    };

    void restoreSession();
    return () => {
      isMounted = false;
    };
  }, []);

  const completeSignIn = async (input?: AuthProfileInput) => {
    const user = await syncCurrentUser(input);
    setCurrentUser(user);
    setAuthError('');
  };

  const signOut = async () => {
    try {
      const { error: signOutError } = await authClient.signOut();
      if (signOutError) throw new Error(signOutError.message);
      setCurrentUser(null);
      setAuthError('');
    } catch (signOutError) {
      setAuthError(
        signOutError instanceof Error
          ? signOutError.message
          : 'Could not sign out. Please try again.',
      );
    }
  };

  if (isCheckingAuth) {
    return (
      <View style={styles.authLoading}>
        <StatusBar style="dark" />
        <ActivityIndicator color="#1877f2" />
        <Text style={styles.authLoadingText}>Checking your sign-in…</Text>
      </View>
    );
  }

  if (!currentUser) {
    return (
      <AuthScreen
        initialError={authError}
        onAuthenticated={completeSignIn}
      />
    );
  }

  if (currentUser.role !== 'PROVIDER') {
    return (
      <View style={styles.wrongAppScreen}>
        <StatusBar style="dark" />
        <Text style={styles.wrongAppTitle}>This app is for partners</Text>
        <Text style={styles.wrongAppText}>
          Your account is set up as a customer. Please use the Taskly Customer app instead.
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => void signOut()}
          style={styles.wrongAppButton}
        >
          <Text style={styles.wrongAppButtonText}>Sign out</Text>
        </Pressable>
      </View>
    );
  }

  if (currentUser.providerVerified) {
    return (
      <ProviderJobsScreen
        error={authError}
        initialAvailable={currentUser.providerAvailable}
        name={currentUser.name}
        onSignOut={() => void signOut()}
      />
    );
  }

  return (
    <ProviderStatusScreen
      error={authError}
      name={currentUser.name}
      verified={currentUser.providerVerified}
      onSignOut={() => void signOut()}
    />
  );
}

const styles = StyleSheet.create({
  authLoading: { alignItems: 'center', backgroundColor: '#f1f3f6', flex: 1, justifyContent: 'center' },
  authLoadingText: { color: '#67717e', fontSize: 13, marginTop: 14 },
  wrongAppScreen: { alignItems: 'center', backgroundColor: '#f1f3f6', flex: 1, justifyContent: 'center', padding: 28 },
  wrongAppTitle: { color: '#1b2837', fontSize: 20, fontWeight: '700', marginBottom: 10, textAlign: 'center' },
  wrongAppText: { color: '#67717e', fontSize: 13, lineHeight: 20, marginBottom: 22, textAlign: 'center' },
  wrongAppButton: { backgroundColor: '#1877f2', borderRadius: 12, minHeight: 48, justifyContent: 'center', paddingHorizontal: 24 },
  wrongAppButtonText: { color: '#fff', fontSize: 13, fontWeight: '700' },
});
