import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  AnimatedPressable,
  authClient,
  BrandHero,
  FadeInUp,
  PulsingBrandMark,
} from '@task-platform/mobile-shared';

export type AuthProfileInput = {
  name?: string;
  phone: string;
  role: 'CUSTOMER';
};

type AuthScreenProps = {
  initialError?: string;
  onAuthenticated: (input?: AuthProfileInput) => Promise<void>;
};

const emailPasswordMode = process.env.EXPO_PUBLIC_AUTH_MODE === 'email';

export default function AuthScreen({
  initialError = '',
  onAuthenticated,
}: AuthScreenProps) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSignIn, setIsSignIn] = useState(false);
  const [profileSetupRequired, setProfileSetupRequired] = useState(false);
  const [code, setCode] = useState('');
  const [isSendingCode, setIsSendingCode] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isCodeSent, setIsCodeSent] = useState(false);
  const [isPhoneVerified, setIsPhoneVerified] = useState(false);
  const [isGoogleSigningIn, setIsGoogleSigningIn] = useState(false);
  const [googleProfileSetupRequired, setGoogleProfileSetupRequired] = useState(false);
  const [googlePhone, setGooglePhone] = useState('');
  const [error, setError] = useState(initialError);

  const phoneNumber = emailPasswordMode ? phone : `+91${phone}`;

  const sendCode = async () => {
    setError('');
    if (!name.trim()) {
      setError('Enter your name.');
      return;
    }
    if (!/^[6-9]\d{9}$/.test(phone)) {
      setError('Enter a valid 10-digit Indian mobile number.');
      return;
    }

    setIsSendingCode(true);
    try {
      const result = await authClient.phoneNumber.sendOtp({ phoneNumber });
      if (result.error) throw new Error(result.error.message);
      setIsCodeSent(true);
    } catch (sendError) {
      setError(
        sendError instanceof Error
          ? sendError.message
          : 'Could not send a verification code. Please try again.',
      );
    } finally {
      setIsSendingCode(false);
    }
  };

  const finishSignIn = async () => {
    await onAuthenticated({
      name: name.trim(),
      phone: phoneNumber,
      role: 'CUSTOMER',
    });
  };

  const submitEmailPassword = async () => {
    setError('');
    if (!email.trim() || !password) {
      setError('Enter your email address and password.');
      return;
    }
    if (password.length < 8) {
      setError('Use a password with at least 8 characters.');
      return;
    }

    if (!isSignIn || profileSetupRequired) {
      if (!name.trim()) {
        setError('Enter your name.');
        return;
      }
      if (
        emailPasswordMode
          ? !/^\d{7,15}$/.test(phone)
          : !/^[6-9]\d{9}$/.test(phone)
      ) {
        setError(
          emailPasswordMode
            ? 'Enter 7 to 15 digits for the test mobile number.'
            : 'Enter a valid 10-digit Indian mobile number.',
        );
        return;
      }
    }

    setIsVerifying(true);
    try {
      if (isSignIn && !profileSetupRequired) {
        const result = await authClient.signIn.email({
          email: email.trim(),
          password,
        });
        if (result.error) throw new Error(result.error.message);
        try {
          await onAuthenticated();
        } catch (profileError) {
          setProfileSetupRequired(true);
          throw profileError;
        }
        return;
      }

      if (!profileSetupRequired) {
        const result = await authClient.signUp.email({
          email: email.trim(),
          password,
          name: name.trim(),
        });
        if (result.error) throw new Error(result.error.message);
        setProfileSetupRequired(true);
      }
      await finishSignIn();
    } catch (authError) {
      setError(
        authError instanceof Error
          ? authError.message
          : 'Could not sign in. Please check your details and try again.',
      );
    } finally {
      setIsVerifying(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setIsGoogleSigningIn(true);
    try {
      const result = await authClient.signIn.social({ provider: 'google', callbackURL: '/' });
      if (result.error) throw new Error(result.error.message);
      try {
        await onAuthenticated();
      } catch {
        setGoogleProfileSetupRequired(true);
      }
    } catch (googleError) {
      setError(
        googleError instanceof Error
          ? googleError.message
          : 'Could not sign in with Google. Please try again.',
      );
    } finally {
      setIsGoogleSigningIn(false);
    }
  };

  const finishGoogleSignIn = async () => {
    setError('');
    if (!/^\d{7,15}$/.test(googlePhone)) {
      setError('Enter 7 to 15 digits for your mobile number.');
      return;
    }
    setIsVerifying(true);
    try {
      await onAuthenticated({ phone: googlePhone, role: 'CUSTOMER' });
    } catch (finishError) {
      setError(
        finishError instanceof Error
          ? finishError.message
          : 'Could not finish setting up your account. Please try again.',
      );
    } finally {
      setIsVerifying(false);
    }
  };

  const verifyCode = async () => {
    setError('');
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the 6-digit verification code.');
      return;
    }

    setIsVerifying(true);
    try {
      if (!isPhoneVerified) {
        const result = await authClient.phoneNumber.verify({
          phoneNumber,
          code,
          name: name.trim(),
        });
        if (result.error) throw new Error(result.error.message);
        setIsPhoneVerified(true);
      }
      await finishSignIn();
    } catch (verifyError) {
      setError(
        verifyError instanceof Error
          ? verifyError.message
          : 'Could not verify the code. Please try again.',
      );
    } finally {
      setIsVerifying(false);
    }
  };

  if (googleProfileSetupRequired) {
    return (
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.screen}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <BrandHero style={styles.hero}>
            <PulsingBrandMark />
            <Text style={styles.heroBrandName}>Taskly</Text>
            <Text style={styles.heroEyebrow}>ALMOST THERE</Text>
            <Text style={styles.heroTitle}>Add your mobile number.</Text>
            <Text style={styles.heroSubtitle}>We use this to reach you about your bookings.</Text>
          </BrandHero>
          <View style={styles.card}>
            <Text style={styles.fieldLabel}>MOBILE NUMBER</Text>
            <TextInput
              accessibilityLabel="Mobile number"
              keyboardType="phone-pad"
              maxLength={15}
              onChangeText={(value: string) => setGooglePhone(value.replace(/\D/g, ''))}
              placeholder="7–15 digits"
              placeholderTextColor="#959ea8"
              style={styles.input}
              value={googlePhone}
            />
          </View>
          {error ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          ) : null}
          <PrimaryButton
            disabled={isVerifying}
            label={isVerifying ? 'Please wait…' : 'Finish account setup'}
            onPress={() => void finishGoogleSignIn()}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.screen}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <BrandHero style={styles.hero}>
          <PulsingBrandMark />
          <Text style={styles.heroBrandName}>Taskly</Text>
          <Text style={styles.heroEyebrow}>SIGN IN OR CREATE AN ACCOUNT</Text>
          <Text style={styles.heroTitle}>A better day starts here.</Text>
          <Text style={styles.heroSubtitle}>
            {emailPasswordMode
              ? 'Use your email and password to continue.'
              : 'Verify your mobile number with a one-time code.'}
          </Text>
        </BrandHero>

        <FadeInUp delay={80}>
          <AnimatedPressable
            accessibilityRole="button"
            disabled={isGoogleSigningIn}
            onPress={() => void handleGoogleSignIn()}
            style={[styles.googleButton, isGoogleSigningIn && styles.buttonDisabled]}
          >
            <Text style={styles.googleButtonText}>
              {isGoogleSigningIn ? 'Opening Google…' : 'Continue with Google'}
            </Text>
          </AnimatedPressable>
          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>OR</Text>
            <View style={styles.dividerLine} />
          </View>
        </FadeInUp>

        {emailPasswordMode ? (
          <View style={styles.roleRow}>
            {([
              [false, 'Create account'],
              [true, 'Sign in'],
            ] as const).map(([signIn, label]) => (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: isSignIn === signIn }}
                key={label}
                onPress={() => {
                  setIsSignIn(signIn);
                  setProfileSetupRequired(false);
                  setError('');
                }}
                style={[
                  styles.roleButton,
                  isSignIn === signIn && styles.roleSelected,
                ]}
              >
                <Text
                  style={[
                    styles.roleText,
                    isSignIn === signIn && styles.roleTextSelected,
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        <FadeInUp delay={150} style={styles.card}>
          {emailPasswordMode ? (
            <>
              {(!isSignIn || profileSetupRequired) ? (
                <>
                  <Text style={styles.fieldLabel}>YOUR NAME</Text>
                  <TextInput
                    accessibilityLabel="Your name"
                    autoCapitalize="words"
                    onChangeText={setName}
                    placeholder="Full name"
                    placeholderTextColor="#959ea8"
                    style={styles.input}
                    value={name}
                  />
                  <Text style={styles.fieldLabel}>MOBILE NUMBER</Text>
                  <View style={styles.phoneRow}>
                    <TextInput
                      accessibilityLabel={
                        emailPasswordMode
                          ? 'Test mobile number'
                          : '10-digit mobile number'
                      }
                      autoComplete="tel-national"
                      keyboardType="phone-pad"
                      maxLength={emailPasswordMode ? 15 : 10}
                      onChangeText={(value: string) => {
                        const digits = value.replace(/\D/g, '');
                        setPhone(
                          digits.length > (emailPasswordMode ? 15 : 10)
                            ? digits.slice(
                                emailPasswordMode ? -15 : -10,
                              )
                            : digits,
                        );
                      }}
                      placeholder={
                        emailPasswordMode
                          ? '7–15 digits for testing'
                          : '10-digit number'
                      }
                      placeholderTextColor="#959ea8"
                      style={styles.phoneInput}
                      value={phone}
                    />
                  </View>
                </>
              ) : null}
              <Text style={styles.fieldLabel}>EMAIL</Text>
              <TextInput
                accessibilityLabel="Email address"
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                onChangeText={setEmail}
                placeholder="you@example.com"
                placeholderTextColor="#959ea8"
                style={styles.input}
                value={email}
              />
              <Text style={styles.fieldLabel}>PASSWORD</Text>
              <TextInput
                accessibilityLabel="Password"
                autoCapitalize="none"
                autoComplete={isSignIn ? 'current-password' : 'new-password'}
                onChangeText={setPassword}
                placeholder="At least 8 characters"
                placeholderTextColor="#959ea8"
                secureTextEntry
                style={styles.input}
                value={password}
              />
            </>
          ) : (
            <>
              <Text style={styles.fieldLabel}>YOUR NAME</Text>
              <TextInput
                accessibilityLabel="Your name"
                autoCapitalize="words"
                editable={!isPhoneVerified}
                onChangeText={setName}
                placeholder="Full name"
                placeholderTextColor="#959ea8"
                style={styles.input}
                value={name}
              />

              <Text style={styles.fieldLabel}>MOBILE NUMBER</Text>
              <View style={styles.phoneRow}>
                <Text style={styles.countryCode}>+91</Text>
                <TextInput
                  accessibilityLabel="10-digit mobile number"
                  autoComplete="tel-national"
                  editable={!isCodeSent}
                  keyboardType="phone-pad"
                  maxLength={10}
                  onChangeText={(value: string) => {
                    const digits = value.replace(/\D/g, '');
                    setPhone(digits.length > 10 ? digits.slice(-10) : digits);
                  }}
                  placeholder="10-digit number"
                  placeholderTextColor="#959ea8"
                  style={styles.phoneInput}
                  value={phone}
                />
              </View>
            </>
          )}

          {isCodeSent ? (
            <>
              <Text style={styles.fieldLabel}>6-DIGIT CODE</Text>
              <TextInput
                accessibilityLabel="6-digit verification code"
                autoComplete="one-time-code"
                editable={!isPhoneVerified}
                keyboardType="number-pad"
                maxLength={6}
                onChangeText={(value: string) => setCode(value.replace(/\D/g, ''))}
                placeholder="Enter the code from SMS"
                placeholderTextColor="#959ea8"
                style={styles.input}
                value={code}
              />
            </>
          ) : null}
        </FadeInUp>

        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}

        {emailPasswordMode ? (
          <PrimaryButton
            disabled={isVerifying}
            label={
              isVerifying
                ? 'Please wait…'
                : profileSetupRequired
                  ? 'Finish account setup'
                  : isSignIn
                    ? 'Sign in'
                    : 'Create account'
            }
            onPress={() => void submitEmailPassword()}
          />
        ) : !isCodeSent ? (
          <PrimaryButton
            disabled={isSendingCode}
            label={isSendingCode ? 'Sending code…' : 'Send verification code'}
            onPress={sendCode}
          />
        ) : (
          <>
            <PrimaryButton
              disabled={isVerifying}
              label={
                isVerifying
                  ? 'Please wait…'
                  : isPhoneVerified
                    ? 'Finish account setup'
                    : 'Verify and continue'
              }
              onPress={verifyCode}
            />
            {!isPhoneVerified ? (
              <Pressable
                accessibilityRole="button"
                onPress={sendCode}
                style={styles.resendButton}
              >
                <Text style={styles.resendText}>Send a new code</Text>
              </Pressable>
            ) : null}
          </>
        )}

        <Text style={styles.footnote}>
          {emailPasswordMode
            ? 'Testing only: this mode does not verify your contact phone number. Do not use it with production data.'
            : 'By continuing, you confirm that you can receive SMS messages on this number.'}
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function PrimaryButton({
  disabled,
  label,
  onPress,
}: {
  disabled: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <AnimatedPressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.primaryButton, disabled && styles.buttonDisabled]}
    >
      <Text style={styles.primaryText}>{label}</Text>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: '#f1f3f6', flex: 1 },
  content: { flexGrow: 1, padding: 22, paddingBottom: 36, paddingTop: 44 },
  hero: {
    paddingHorizontal: 22,
    paddingTop: 30,
    paddingBottom: 26,
    shadowColor: '#1b2b55',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 20,
    elevation: 6,
  },
  heroBrandName: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
    marginTop: 12,
  },
  heroEyebrow: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.1,
    marginTop: 22,
  },
  heroTitle: {
    color: '#fff',
    fontSize: 29,
    fontWeight: '700',
    letterSpacing: -0.7,
    marginTop: 8,
  },
  heroSubtitle: {
    color: 'rgba(255,255,255,0.82)',
    fontSize: 13,
    lineHeight: 20,
    marginTop: 8,
  },
  googleButton: {
    alignItems: 'center',
    backgroundColor: '#fff',
    borderColor: '#d5dae0',
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: 'center',
    marginTop: 22,
    minHeight: 50,
  },
  googleButtonText: { color: '#27303c', fontSize: 13, fontWeight: '700' },
  dividerRow: { alignItems: 'center', flexDirection: 'row', gap: 10, marginTop: 18 },
  dividerLine: { backgroundColor: '#e3e7eb', flex: 1, height: 1 },
  dividerText: { color: '#9aa2ac', fontSize: 10, fontWeight: '700', letterSpacing: 0.6 },
  roleRow: { flexDirection: 'row', gap: 9, marginTop: 24 },
  roleButton: {
    alignItems: 'center',
    backgroundColor: '#fff',
    borderColor: '#e3e7eb',
    borderRadius: 10,
    borderWidth: 1,
    flex: 1,
    paddingHorizontal: 8,
    paddingVertical: 13,
  },
  roleSelected: { backgroundColor: '#e9eef4', borderColor: '#637489' },
  roleText: { color: '#67717e', fontSize: 12, fontWeight: '600' },
  roleTextSelected: { color: '#3d546f' },
  card: {
    backgroundColor: '#fff',
    borderColor: '#e3e7eb',
    borderRadius: 15,
    borderWidth: 1,
    marginTop: 15,
    padding: 15,
  },
  fieldLabel: {
    color: '#7d8895',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: 7,
    marginTop: 14,
  },
  input: {
    backgroundColor: '#f9fafb',
    borderColor: '#e3e7eb',
    borderRadius: 10,
    borderWidth: 1,
    color: '#27303c',
    fontSize: 13,
    minHeight: 45,
    paddingHorizontal: 12,
  },
  phoneRow: {
    alignItems: 'center',
    backgroundColor: '#f9fafb',
    borderColor: '#e3e7eb',
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    minHeight: 45,
    paddingHorizontal: 12,
  },
  countryCode: {
    borderRightColor: '#e3e7eb',
    borderRightWidth: 1,
    color: '#3d546f',
    fontSize: 13,
    fontWeight: '600',
    marginRight: 12,
    paddingRight: 12,
  },
  phoneInput: { color: '#27303c', flex: 1, fontSize: 13, paddingVertical: 10 },
  error: {
    color: '#a44338',
    fontSize: 11,
    lineHeight: 16,
    marginTop: 12,
    textAlign: 'center',
  },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: '#1877f2',
    borderRadius: 12,
    marginTop: 16,
    minHeight: 50,
    justifyContent: 'center',
  },
  buttonDisabled: { opacity: 0.55 },
  primaryText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  resendButton: { alignItems: 'center', paddingVertical: 14 },
  resendText: { color: '#3d546f', fontSize: 12, fontWeight: '600' },
  footnote: {
    color: '#818b98',
    fontSize: 10,
    lineHeight: 15,
    marginTop: 18,
    textAlign: 'center',
  },
});
