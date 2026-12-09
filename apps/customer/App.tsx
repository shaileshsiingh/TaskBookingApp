import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  KeyboardAvoidingView,
  LayoutAnimation,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  UIManager,
  View,
} from 'react-native';
import AuthScreen, { AuthProfileInput } from './AuthScreen';
import CustomerBookingsScreen from './CustomerBookingsScreen';
import RazorpayCheckoutScreen from './RazorpayCheckoutScreen';
import {
  AnimatedPressable,
  apiBaseUrl,
  authClient,
  BrandHero,
  calculateLineAmount,
  FadeInUp,
  fetchJson,
  PlaceResult,
  PricingModel,
  searchPlaces,
  StaticMapPreview,
} from '@task-platform/mobile-shared';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const timeSlots = ['8:00 AM', '10:00 AM', '12:00 PM', '2:00 PM', '4:00 PM', '6:00 PM'];
const maximumPeople = 20;
const maximumHours = 12;
type Service = {
  id: string;
  name: string;
  detail: string;
  categoryId: string;
  categoryName: string;
  price: number;
  pricingModel: PricingModel;
  icon: string;
  color: string;
  area?: string;
};

type CartItem = {
  service: Service;
  people: number;
};

type SavedAddress = {
  id: string;
  label?: string;
  line: string;
};

type BookingResponse = {
  id: string;
};

type CurrentUser = {
  id: string;
  role: 'CUSTOMER' | 'PROVIDER' | 'ADMIN';
  name: string;
  phone: string;
  providerVerified: boolean;
  providerAvailable: boolean;
};

const formatPrice = (amount: number) => `₹${amount.toLocaleString('en-IN')}`;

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

async function authenticatedFetch<T>(url: string, init?: RequestInit) {
  const cookie = await authClient.getCookie();
  if (!cookie) throw new Error('Your sign-in session expired. Sign in again.');
  return fetchJson<T>(url, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      cookie,
    },
  });
}

function getDateOptions() {
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date();
    day.setDate(day.getDate() + index);
    return {
      value: `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`,
      weekday: index === 0 ? 'Today' : index === 1 ? 'Tomorrow' : weekdays[day.getDay()],
      date: `${day.getDate()} ${months[day.getMonth()]}`,
    };
  });
}

function formatDate(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

export default function App() {
  const [step, setStep] = useState(0);
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [showCustomerBookings, setShowCustomerBookings] = useState(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [authError, setAuthError] = useState('');
  const [availableServices, setAvailableServices] = useState<Service[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [isLoadingServices, setIsLoadingServices] = useState(true);
  const [isApiConnected, setIsApiConnected] = useState(false);
  const [serviceError, setServiceError] = useState('');
  const [hours, setHours] = useState(2);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [address, setAddress] = useState('');
  const [pickedLocation, setPickedLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [placeResults, setPlaceResults] = useState<PlaceResult[]>([]);
  const [isSearchingPlaces, setIsSearchingPlaces] = useState(false);
  const [placeSearchError, setPlaceSearchError] = useState('');
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [isSavingAddress, setIsSavingAddress] = useState(false);
  const [instructions, setInstructions] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lastBookingId, setLastBookingId] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'UPI'>('CASH');
  const [showPaymentScreen, setShowPaymentScreen] = useState(false);
  const [paymentStatusMessage, setPaymentStatusMessage] = useState('');
  const stepOpacity = useRef(new Animated.Value(1)).current;
  const cartTotal = cart.reduce(
    (sum, item) =>
      sum + calculateLineAmount(item.service.pricingModel, item.service.price, item.people, hours),
    0,
  );
  const connectionLabel = isLoadingServices ? 'CONNECTING' : isApiConnected ? 'LIVE' : 'OFFLINE';
  const categories = Array.from(
    new Map(
      availableServices.map((item) => [
        item.categoryId,
        { id: item.categoryId, name: item.categoryName },
      ]),
    ).values(),
  );
  const visibleServices = selectedCategoryId
    ? availableServices.filter((item) => item.categoryId === selectedCategoryId)
    : availableServices;

  useEffect(() => {
    let isMounted = true;

    const restoreSession = async () => {
      try {
        const { data, error: sessionError } = await authClient.getSession();
        if (sessionError) throw new Error(sessionError.message);
        if (!data?.session) return;

        const user = await syncCurrentUser();
        if (isMounted) {
          setCurrentUser(user);
          setCustomerName(user.name);
          setCustomerPhone(user.phone);
        }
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
    setCustomerName(user.name);
    setCustomerPhone(user.phone);
    setAuthError('');
  };

  const signOut = async () => {
    try {
      const { error: signOutError } = await authClient.signOut();
      if (signOutError) throw new Error(signOutError.message);
      setCurrentUser(null);
      setShowCustomerBookings(false);
      setAuthError('');
      setCustomerName('');
      setCustomerPhone('');
      setStep(0);
    } catch (signOutError) {
      setAuthError(
        signOutError instanceof Error
          ? signOutError.message
          : 'Could not sign out. Please try again.',
      );
    }
  };

  const goBack = () => {
    setError('');
    setStep((current) => Math.max(0, current - 1));
  };

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step > 0) {
        goBack();
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [step]);

  useEffect(() => {
    stepOpacity.setValue(0);
    Animated.timing(stepOpacity, {
      toValue: 1,
      duration: 220,
      useNativeDriver: true,
    }).start();
  }, [step, stepOpacity]);

  useEffect(() => {
    if (currentUser?.role !== 'CUSTOMER') {
      setSavedAddresses([]);
      return;
    }
    let isMounted = true;
    authenticatedFetch<SavedAddress[]>(`${apiBaseUrl}/customer/addresses`)
      .then((result) => {
        if (isMounted) setSavedAddresses(result);
      })
      .catch(() => {
        // Saved addresses are a convenience; a failed fetch just leaves the list empty.
      });
    return () => {
      isMounted = false;
    };
  }, [currentUser?.role, currentUser?.id]);

  const saveCurrentAddress = async () => {
    const line = address.trim();
    if (!line) return;
    setIsSavingAddress(true);
    try {
      const saved = await authenticatedFetch<SavedAddress>(`${apiBaseUrl}/customer/addresses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ line }),
      });
      setSavedAddresses((current) => [saved, ...current]);
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : 'Could not save this address.',
      );
    } finally {
      setIsSavingAddress(false);
    }
  };

  const runPlaceSearch = async () => {
    const query = address.trim();
    if (query.length < 3) {
      setPlaceSearchError('Type at least 3 characters, then search.');
      return;
    }
    setIsSearchingPlaces(true);
    setPlaceSearchError('');
    try {
      const results = await searchPlaces(query);
      setPlaceResults(results);
      if (results.length === 0) setPlaceSearchError('No matching addresses found.');
    } catch (searchError) {
      setPlaceSearchError(
        searchError instanceof Error ? searchError.message : 'Could not search for an address.',
      );
    } finally {
      setIsSearchingPlaces(false);
    }
  };

  const pickPlaceResult = (result: PlaceResult) => {
    setAddress(result.address);
    setPickedLocation({ latitude: result.latitude, longitude: result.longitude });
    setPlaceResults([]);
    setPlaceSearchError('');
    setError('');
  };

  const deleteSavedAddress = async (addressId: string) => {
    try {
      await authenticatedFetch(`${apiBaseUrl}/customer/addresses/${encodeURIComponent(addressId)}`, {
        method: 'DELETE',
      });
      setSavedAddresses((current) => current.filter((item) => item.id !== addressId));
    } catch {
      // Non-critical: the chip just stays if the delete request fails.
    }
  };

  useEffect(() => {
    let isMounted = true;

    const loadServices = async () => {
      try {
        const response = await fetchJson<Service[]>(`${apiBaseUrl}/services`);
        if (isMounted) {
          setIsApiConnected(true);
          if (response.length === 0) {
            setServiceError('No services are available right now.');
            return;
          }
          setAvailableServices(response);
        }
      } catch (loadError) {
        if (isMounted) {
          setIsApiConnected(false);
          setServiceError(loadError instanceof Error ? loadError.message : 'Could not load services.');
        }
      } finally {
        if (isMounted) setIsLoadingServices(false);
      }
    };

    loadServices();
    return () => {
      isMounted = false;
    };
  }, []);

  const toggleCartItem = (item: Service) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setCart((current) => {
      if (current.some((entry) => entry.service.id === item.id)) {
        return current.filter((entry) => entry.service.id !== item.id);
      }
      return [...current, { service: item, people: 1 }];
    });
  };

  const updateCartPeople = (serviceId: string, people: number) => {
    setCart((current) =>
      current.map((entry) => (entry.service.id === serviceId ? { ...entry, people } : entry)),
    );
  };

  const continueToReview = () => {
    if (!customerName.trim() || !/^\d{10}$/.test(customerPhone.replace(/\D/g, ''))) {
      setError('Enter your name and a valid 10-digit phone number.');
      return;
    }
    if (!date || !time || !address.trim()) {
      setError('Choose a date and time, then add the service address.');
      return;
    }
    setError('');
    setStep(2);
  };

  const confirmRequest = async () => {
    if (!currentUser || currentUser.role !== 'CUSTOMER') {
      setError('Sign in with a customer account to place a booking.');
      return;
    }
    if (cart.length === 0) {
      setError('Choose at least one service before placing your booking.');
      return;
    }
    setError('');
    setIsSubmitting(true);

    try {
      const cookie = await authClient.getCookie();
      if (!cookie) {
        throw new Error('Your sign-in session expired. Please sign in again.');
      }
      const response = await fetchJson<BookingResponse>(`${apiBaseUrl}/bookings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie,
        },
        body: JSON.stringify({
          customerName,
          customerPhone,
          items: cart.map((entry) => ({ serviceId: entry.service.id, people: entry.people })),
          hours,
          date,
          time,
          address,
          instructions,
          paymentMethod,
          ...(pickedLocation
            ? { latitude: pickedLocation.latitude, longitude: pickedLocation.longitude }
            : {}),
        }),
      });

      setLastBookingId(response.id);
      setPaymentStatusMessage('');
      setStep(3);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Could not create booking. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const startAgain = () => {
    setStep(0);
    setCart([]);
    setHours(2);
    setCustomerName(currentUser?.name ?? '');
    setCustomerPhone(currentUser?.phone ?? '');
    setDate('');
    setTime('');
    setAddress('');
    setPickedLocation(null);
    setPlaceResults([]);
    setPlaceSearchError('');
    setInstructions('');
    setError('');
    setLastBookingId(null);
    setPaymentMethod('CASH');
    setShowPaymentScreen(false);
    setPaymentStatusMessage('');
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

  if (showCustomerBookings) {
    return (
      <CustomerBookingsScreen
        error={authError}
        name={currentUser.name}
        onBack={() => setShowCustomerBookings(false)}
      />
    );
  }

  if (showPaymentScreen && lastBookingId) {
    return (
      <RazorpayCheckoutScreen
        orderId={lastBookingId}
        onSuccess={() => {
          setShowPaymentScreen(false);
          setPaymentStatusMessage('Payment successful.');
        }}
        onCancel={(message) => {
          setShowPaymentScreen(false);
          setPaymentStatusMessage(message ?? '');
        }}
      />
    );
  }

  if (currentUser.role !== 'CUSTOMER') {
    return (
      <View style={styles.wrongAppScreen}>
        <StatusBar style="dark" />
        <Text style={styles.wrongAppTitle}>This app is for customers</Text>
        <Text style={styles.wrongAppText}>
          Your account is set up as a partner. Please use the Taskly Partner app instead.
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

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.screen}
    >
      <StatusBar style="dark" />
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topBar}>
          {step > 0 ? (
            <Pressable
              accessibilityLabel="Go back"
              accessibilityRole="button"
              onPress={goBack}
              style={styles.backButton}
              hitSlop={8}
            >
              <Text style={styles.backArrow}>‹</Text>
            </Pressable>
          ) : (
            <View style={styles.brandMark}><Text style={styles.brandLetter}>T</Text></View>
          )}
          <View>
            <Text style={styles.brandName}>Taskly</Text>
            <Text style={styles.brandCaption}>HELP, ON YOUR TERMS</Text>
          </View>
          <View style={styles.connectionBadge}>
            <View style={[styles.connectionDot, !isApiConnected && !isLoadingServices && styles.connectionDotOffline]} />
            <Text style={styles.connectionText}>{connectionLabel}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => void signOut()}
            style={styles.signOutButton}
          >
            <Text style={styles.signOutText}>Sign out</Text>
          </Pressable>
        </View>
        {authError ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {authError}
          </Text>
        ) : null}

        <Animated.View style={{ opacity: stepOpacity }}>
        {step === 0 ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setShowCustomerBookings(true)}
            style={styles.myBookingsLink}
          >
            <Text style={styles.myBookingsText}>View my bookings ›</Text>
          </Pressable>
        ) : null}

        {step < 3 ? (
          <View style={styles.progressRow}>
            {['Service', 'Details', 'Review'].map((label, index) => (
              <View key={label} style={styles.progressItem}>
                <View style={[styles.progressTrack, index <= step && styles.progressTrackActive]} />
                <Text style={[styles.progressLabel, index === step && styles.progressLabelActive]}>{label}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {step === 0 ? (
          <>
            <BrandHero style={styles.hero}>
              <Text style={styles.heroEyebrow}>YOUR DAY, A LITTLE EASIER</Text>
              <Text style={styles.heroTitle}>Good help makes{'\n'}all the difference.</Text>
              <Text style={styles.heroSubtitle}>Choose a service and we’ll help you find the right people for the job.</Text>
            </BrandHero>

            <View style={styles.sectionHeading}>
              <Text style={styles.sectionTitle}>What do you need help with?</Text>
              <Text style={styles.sectionHint}>
                {isLoadingServices ? 'Loading services…' : 'Add as many services as you need'}
              </Text>
            </View>

            {categories.length > 0 ? (
              <ScrollView
                horizontal
                contentContainerStyle={styles.categoryList}
                showsHorizontalScrollIndicator={false}
              >
                <CategoryChip
                  label="All services"
                  selected={selectedCategoryId === null}
                  onPress={() => setSelectedCategoryId(null)}
                />
                {categories.map((category) => (
                  <CategoryChip
                    key={category.id}
                    label={category.name}
                    selected={selectedCategoryId === category.id}
                    onPress={() => setSelectedCategoryId(category.id)}
                  />
                ))}
              </ScrollView>
            ) : null}

            {isLoadingServices ? (
              <ActivityIndicator color="#1877f2" style={styles.servicesLoader} />
            ) : null}

            <View style={styles.serviceList}>
              {visibleServices.map((item, index) => {
                const cartEntry = cart.find((entry) => entry.service.id === item.id);
                const selected = Boolean(cartEntry);
                return (
                  <FadeInUp key={item.id} delay={Math.min(index, 6) * 50}>
                    <View style={[styles.serviceCard, selected && styles.serviceCardSelected]}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => toggleCartItem(item)}
                        style={styles.serviceCardTouchable}
                      >
                        <View style={[styles.serviceIcon, { backgroundColor: item.color }]}>
                          <Text style={styles.serviceIconText}>{item.icon}</Text>
                        </View>
                        <View style={styles.serviceCopy}>
                          <Text style={styles.serviceName}>{item.name}</Text>
                          <Text style={styles.serviceDetail}>{item.detail}</Text>
                          <Text style={styles.servicePrice}>{formatPrice(item.price)} <Text style={styles.priceUnit}>/ person / hour</Text></Text>
                        </View>
                        <View style={[styles.checkbox, selected && styles.checkboxSelected]}>
                          {selected ? <Text style={styles.checkboxMark}>✓</Text> : null}
                        </View>
                      </Pressable>
                      {cartEntry ? (
                        <View style={styles.cartStepperRow}>
                          <Text style={styles.counterLabel}>People needed</Text>
                          <Counter
                            label={`${item.name} people`}
                            value={cartEntry.people}
                            minimum={1}
                            maximum={maximumPeople}
                            onChange={(value) => updateCartPeople(item.id, value)}
                          />
                        </View>
                      ) : null}
                    </View>
                  </FadeInUp>
                );
              })}
            </View>

            {serviceError ? <Text accessibilityRole="alert" style={styles.error}>{serviceError}</Text> : null}
            <View style={styles.trustNote}>
              <Text style={styles.trustIcon}>✓</Text>
              <Text style={styles.trustText}>One booking can bring your whole team together.</Text>
            </View>
            {cart.length > 0 ? (
              <View style={styles.cartSummaryBar}>
                <Text style={styles.cartSummaryText}>
                  {cart.length} {cart.length === 1 ? 'service' : 'services'} selected
                </Text>
                <Text style={styles.cartSummaryAmount}>{formatPrice(cartTotal)}</Text>
              </View>
            ) : null}
            <PrimaryButton disabled={isLoadingServices || cart.length === 0} label="Continue" onPress={() => setStep(1)} />
          </>
        ) : null}

        {step === 1 ? (
          <>
            <Text style={styles.eyebrow}>YOUR BOOKING</Text>
            <Text style={styles.title}>Let’s plan the details.</Text>
            <Text style={styles.subtitle}>Tell us when and where your team is needed.</Text>

            <View style={styles.sectionCard}>
              <Text style={styles.fieldLabel}>YOUR DETAILS</Text>
              <TextInput
                accessibilityLabel="Your name"
                autoCapitalize="words"
                onChangeText={(value: string) => { setCustomerName(value); setError(''); }}
                placeholder="Full name"
                placeholderTextColor="#959ea8"
                style={styles.input}
                value={customerName}
              />
              <TextInput
                accessibilityLabel="Phone number"
                editable={false}
                keyboardType="phone-pad"
                maxLength={14}
                placeholder="10-digit mobile number"
                placeholderTextColor="#959ea8"
                style={[styles.input, styles.phoneInput]}
                value={customerPhone}
              />
            </View>

            <View style={styles.sectionCard}>
              <View style={styles.sectionCardHeader}>
                <Text style={styles.fieldLabel}>SELECTED SERVICES</Text>
                <Pressable accessibilityRole="button" onPress={() => setStep(0)} hitSlop={8}>
                  <Text style={styles.editLink}>Edit</Text>
                </Pressable>
              </View>
              {cart.map((entry, index) => (
                <View
                  key={entry.service.id}
                  style={[styles.cartLineRow, index === 0 && styles.cartLineRowFirst]}
                >
                  <View style={styles.cartLineCopy}>
                    <Text style={styles.selectedService}>{entry.service.name}</Text>
                    <Text style={styles.counterHint}>{formatPrice(entry.service.price)} / person / hour</Text>
                  </View>
                  <Counter
                    label={`${entry.service.name} people`}
                    value={entry.people}
                    minimum={1}
                    maximum={maximumPeople}
                    onChange={(value) => updateCartPeople(entry.service.id, value)}
                  />
                </View>
              ))}
            </View>

            <View style={styles.sectionCard}>
              <View style={styles.counterRow}>
                <View style={styles.counterCopy}>
                  <Text style={styles.counterLabel}>Duration</Text>
                  <Text style={styles.counterHint}>How long will you need help?</Text>
                </View>
                <Counter label="hours" value={hours} minimum={1} maximum={maximumHours} onChange={setHours} />
              </View>
            </View>

            <View style={styles.sectionCard}>
              <Text style={styles.fieldLabel}>PAYMENT METHOD</Text>
              <View style={styles.paymentMethodRow}>
                {([
                  ['CASH', 'Cash on arrival'],
                  ['UPI', 'Pay online (UPI)'],
                ] as const).map(([value, label]) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: paymentMethod === value }}
                    key={value}
                    onPress={() => setPaymentMethod(value)}
                    style={[
                      styles.paymentMethodButton,
                      paymentMethod === value && styles.paymentMethodButtonSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.paymentMethodText,
                        paymentMethod === value && styles.paymentMethodTextSelected,
                      ]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={styles.sectionCard}>
              <Text style={styles.fieldLabel}>PICK A DATE</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dateList}>
                {getDateOptions().map((option) => {
                  const selected = date === option.value;
                  return (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      key={option.value}
                      onPress={() => { setDate(option.value); setError(''); }}
                      style={[styles.dateCard, selected && styles.dateCardSelected]}
                    >
                      <Text style={[styles.dateWeekday, selected && styles.dateTextSelected]}>{option.weekday}</Text>
                      <Text style={[styles.dateDay, selected && styles.dateTextSelected]}>{option.date}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              <Text style={[styles.fieldLabel, styles.timeLabel]}>START TIME</Text>
              <View style={styles.timeList}>
                {timeSlots.map((slot) => {
                  const selected = time === slot;
                  return (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      key={slot}
                      onPress={() => { setTime(slot); setError(''); }}
                      style={[styles.timeChip, selected && styles.timeChipSelected]}
                    >
                      <Text style={[styles.timeText, selected && styles.timeTextSelected]}>{slot}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.sectionCard}>
              <Text style={styles.fieldLabel}>SERVICE ADDRESS</Text>
              {savedAddresses.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.addressChipList}
                >
                  {savedAddresses.map((saved) => (
                    <View key={saved.id} style={styles.addressChip}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          setAddress(saved.line);
                          setError('');
                          setPickedLocation(null);
                          setPlaceResults([]);
                        }}
                      >
                        <Text numberOfLines={1} style={styles.addressChipText}>
                          {saved.label || saved.line}
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityLabel={`Remove saved address ${saved.label || saved.line}`}
                        accessibilityRole="button"
                        hitSlop={8}
                        onPress={() => void deleteSavedAddress(saved.id)}
                      >
                        <Text style={styles.addressChipRemove}>×</Text>
                      </Pressable>
                    </View>
                  ))}
                </ScrollView>
              ) : null}
              <View style={styles.addressSearchRow}>
                <TextInput
                  accessibilityLabel="Service address"
                  autoCapitalize="words"
                  onChangeText={(value) => {
                    setAddress(value);
                    setError('');
                    setPickedLocation(null);
                  }}
                  onSubmitEditing={() => void runPlaceSearch()}
                  placeholder="House / building, street, area"
                  placeholderTextColor="#959ea8"
                  returnKeyType="search"
                  style={[styles.input, styles.addressSearchInput]}
                  value={address}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={isSearchingPlaces}
                  onPress={() => void runPlaceSearch()}
                  style={styles.addressSearchButton}
                >
                  <Text style={styles.addressSearchButtonText}>
                    {isSearchingPlaces ? '…' : 'Search'}
                  </Text>
                </Pressable>
              </View>
              {placeSearchError ? (
                <Text accessibilityRole="alert" style={styles.error}>{placeSearchError}</Text>
              ) : null}
              {placeResults.length > 0 ? (
                <View style={styles.placeResultList}>
                  {placeResults.map((result, index) => (
                    <Pressable
                      accessibilityRole="button"
                      key={`${result.latitude}-${result.longitude}-${index}`}
                      onPress={() => pickPlaceResult(result)}
                      style={styles.placeResultItem}
                    >
                      <Text numberOfLines={2} style={styles.placeResultText}>{result.label}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              {pickedLocation ? (
                <View style={styles.mapPreviewWrap}>
                  <StaticMapPreview
                    latitude={pickedLocation.latitude}
                    longitude={pickedLocation.longitude}
                  />
                </View>
              ) : null}
              {address.trim() &&
              !savedAddresses.some((saved) => saved.line === address.trim()) ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={isSavingAddress}
                  onPress={() => void saveCurrentAddress()}
                  style={styles.saveAddressLink}
                >
                  <Text style={styles.saveAddressText}>
                    {isSavingAddress ? 'Saving…' : 'Save this address for next time'}
                  </Text>
                </Pressable>
              ) : null}
              <Text style={[styles.fieldLabel, styles.instructionLabel]}>NOTES FOR YOUR TEAM <Text style={styles.optional}>(OPTIONAL)</Text></Text>
              <TextInput
                accessibilityLabel="Notes for your team"
                multiline
                onChangeText={setInstructions}
                placeholder="Anything the providers should know?"
                placeholderTextColor="#959ea8"
                style={[styles.input, styles.multilineInput]}
                value={instructions}
              />
            </View>

            <View style={styles.estimateCard}>
              <View style={styles.estimateTop}>
                <View>
                  <Text style={styles.estimateLabel}>ESTIMATED TOTAL</Text>
                  <Text style={styles.estimateFormula}>
                    {cart.length} {cart.length === 1 ? 'service' : 'services'} · {hours} {hours === 1 ? 'hour' : 'hours'}
                  </Text>
                </View>
                <Text style={styles.estimateAmount}>{formatPrice(cartTotal)}</Text>
              </View>
              <Text style={styles.estimateFootnote}>Estimate only. Final price is confirmed before payment.</Text>
            </View>
            {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
            <PrimaryButton label="Review booking" onPress={continueToReview} />
            <Text style={styles.disclaimer}>No payment is taken in this preview.</Text>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <Text style={styles.eyebrow}>FINAL CHECK</Text>
            <Text style={styles.title}>Does everything look right?</Text>
            <Text style={styles.subtitle}>You can go back and make changes before confirming.</Text>
            <View style={styles.sectionCard}>
              <View style={styles.sectionCardHeader}>
                <Text style={styles.fieldLabel}>SERVICES</Text>
                <Pressable accessibilityRole="button" onPress={() => setStep(0)} hitSlop={8}>
                  <Text style={styles.editLink}>Edit</Text>
                </Pressable>
              </View>
              {cart.map((entry) => (
                <View key={entry.service.id} style={styles.reviewHeader}>
                  <View style={[styles.reviewIcon, { backgroundColor: entry.service.color }]}>
                    <Text style={styles.serviceIconText}>{entry.service.icon}</Text>
                  </View>
                  <View style={styles.reviewServiceCopy}>
                    <Text style={styles.reviewMain}>{entry.service.name}</Text>
                    <Text style={styles.reviewSub}>
                      {entry.people} {entry.people === 1 ? 'person' : 'people'} ·{' '}
                      {formatPrice(
                        calculateLineAmount(entry.service.pricingModel, entry.service.price, entry.people, hours),
                      )}
                    </Text>
                  </View>
                </View>
              ))}

              <View style={styles.divider} />
              <View style={styles.reviewLine}>
                <Text style={styles.reviewIconLabel}>♙</Text>
                <View style={styles.reviewLineCopy}>
                  <Text style={styles.reviewLabel}>CUSTOMER</Text>
                  <Text style={styles.reviewValue}>{customerName} · {customerPhone}</Text>
                </View>
              </View>
              <View style={styles.reviewLine}>
                <Text style={styles.reviewIconLabel}>◷</Text>
                <View style={styles.reviewLineCopy}>
                  <Text style={styles.reviewLabel}>DATE & TIME</Text>
                  <Text style={styles.reviewValue}>
                    {formatDate(date)} · {time} · {hours} {hours === 1 ? 'hour' : 'hours'}
                  </Text>
                </View>
                <Pressable accessibilityRole="button" onPress={() => setStep(1)} hitSlop={8}>
                  <Text style={styles.editLink}>Edit</Text>
                </Pressable>
              </View>
              <View style={styles.reviewLine}>
                <Text style={styles.reviewIconLabel}>⌖</Text>
                <View style={styles.reviewLineCopy}>
                  <Text style={styles.reviewLabel}>SERVICE ADDRESS</Text>
                  <Text style={styles.reviewValue}>{address}</Text>
                </View>
                <Pressable accessibilityRole="button" onPress={() => setStep(1)} hitSlop={8}>
                  <Text style={styles.editLink}>Edit</Text>
                </Pressable>
              </View>
              {pickedLocation ? (
                <View style={styles.mapPreviewWrap}>
                  <StaticMapPreview
                    latitude={pickedLocation.latitude}
                    longitude={pickedLocation.longitude}
                  />
                </View>
              ) : null}
              {instructions.trim() ? (
                <View style={styles.notesBox}>
                  <Text style={styles.reviewLabel}>NOTE FOR THE TEAM</Text>
                  <Text style={styles.reviewValue}>{instructions}</Text>
                </View>
              ) : null}
              <View style={styles.divider} />
              <View style={styles.totalRow}>
                <View>
                  <Text style={styles.totalTitle}>Estimated total</Text>
                  <Text style={styles.reviewSub}>Taxes or fees may apply</Text>
                </View>
                <Text style={styles.estimateAmount}>{formatPrice(cartTotal)}</Text>
              </View>
            </View>
            <View style={styles.paymentNote}>
              <Text style={styles.paymentIcon}>i</Text>
              <Text style={styles.paymentText}>Your booking will be saved. Payment is not collected in this version.</Text>
            </View>
            {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
            <PrimaryButton disabled={isSubmitting} label={isSubmitting ? 'Submitting…' : 'Confirm booking'} onPress={confirmRequest} />
          </>
        ) : null}

        {step === 3 ? (
          <View style={styles.confirmation}>
            <BouncyCheck />
            <Text style={styles.eyebrow}>REQUEST SAVED</Text>
            <Text style={styles.confirmTitle}>Your booking request is saved.</Text>
            <Text style={styles.confirmText}>
              {lastBookingId ? `Booking reference: ${lastBookingId}. ` : ''}Your {cart.length === 1 ? cart[0].service.name.toLowerCase() : `${cart.length}-service`} request is pending on {formatDate(date)} at {time}.
            </Text>
            <View style={styles.confirmCard}>
              {cart.map((entry) => (
                <View key={entry.service.id} style={styles.confirmTop}>
                  <View style={[styles.reviewIcon, { backgroundColor: entry.service.color }]}>
                    <Text style={styles.serviceIconText}>{entry.service.icon}</Text>
                  </View>
                  <View>
                    <Text style={styles.reviewMain}>{entry.service.name}</Text>
                    <Text style={styles.reviewSub}>
                      {entry.people} {entry.people === 1 ? 'person' : 'people'} · {hours} {hours === 1 ? 'hour' : 'hours'}
                    </Text>
                  </View>
                </View>
              ))}
              <View style={styles.divider} />
              <Text style={styles.reviewLabel}>WHEN</Text>
              <Text style={styles.reviewValue}>{formatDate(date)} at {time}</Text>
              <Text style={[styles.reviewLabel, styles.confirmAddressLabel]}>WHERE</Text>
              <Text style={styles.reviewValue}>{address}</Text>
              <View style={styles.divider} />
              <View style={styles.totalRow}>
                <Text style={styles.totalTitle}>Estimated total</Text>
                <Text style={styles.estimateAmount}>{formatPrice(cartTotal)}</Text>
              </View>
            </View>
            {paymentMethod === 'UPI' && paymentStatusMessage !== 'Payment successful.' ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowPaymentScreen(true)}
                style={styles.payNowButton}
              >
                <Text style={styles.payNowButtonText}>Pay now</Text>
              </Pressable>
            ) : null}
            {paymentStatusMessage ? (
              <Text
                style={[
                  styles.paymentStatus,
                  paymentStatusMessage === 'Payment successful.'
                    ? styles.paymentStatusSuccess
                    : styles.paymentStatusError,
                ]}
              >
                {paymentStatusMessage}
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={() => setShowCustomerBookings(true)}
              style={styles.confirmationBookingsLink}
            >
              <Text style={styles.confirmationBookingsText}>
                View my bookings ›
              </Text>
            </Pressable>
            <PrimaryButton label="Start a new request" onPress={startAgain} />
            <Text style={styles.disclaimer}>Preview only · Nothing was sent or charged.</Text>
          </View>
        ) : null}
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function BouncyCheck() {
  const scale = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(scale, {
      toValue: 1,
      useNativeDriver: true,
      speed: 14,
      bounciness: 16,
    }).start();
  }, [scale]);

  return (
    <Animated.View style={[styles.successIcon, { transform: [{ scale }] }]}>
      <Text style={styles.successCheck}>✓</Text>
    </Animated.View>
  );
}

function Counter({
  label,
  value,
  minimum,
  maximum,
  onChange,
}: {
  label: string;
  value: number;
  minimum: number;
  maximum: number;
  onChange: (value: number) => void;
}) {
  return (
    <View style={styles.counterControls}>
      <Pressable
        accessibilityLabel={`Decrease ${label}`}
        accessibilityRole="button"
        accessibilityState={{ disabled: value <= minimum }}
        disabled={value <= minimum}
        onPress={() => onChange(value - 1)}
        style={[styles.counterButton, value <= minimum && styles.counterButtonDisabled]}
      >
        <Text style={styles.counterButtonText}>−</Text>
      </Pressable>
      <Text style={styles.counterValue}>{value}</Text>
      <Pressable
        accessibilityLabel={`Increase ${label}`}
        accessibilityRole="button"
        accessibilityState={{ disabled: value >= maximum }}
        disabled={value >= maximum}
        onPress={() => onChange(value + 1)}
        style={[styles.counterButton, value >= maximum && styles.counterButtonDisabled]}
      >
        <Text style={styles.counterButtonText}>+</Text>
      </Pressable>
    </View>
  );
}

function PrimaryButton({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <AnimatedPressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.primaryButton, disabled && styles.primaryButtonDisabled]}>
      <Text style={styles.primaryButtonText}>{label}</Text>
      <Text style={styles.primaryButtonArrow}>→</Text>
    </AnimatedPressable>
  );
}

function CategoryChip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.categoryChip, selected && styles.categoryChipSelected]}
    >
      <Text
        style={[
          styles.categoryChipText,
          selected && styles.categoryChipTextSelected,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f1f3f6' },
  authLoading: { alignItems: 'center', backgroundColor: '#f1f3f6', flex: 1, justifyContent: 'center' },
  authLoadingText: { color: '#67717e', fontSize: 13, marginTop: 14 },
  wrongAppScreen: { alignItems: 'center', backgroundColor: '#f1f3f6', flex: 1, justifyContent: 'center', padding: 28 },
  wrongAppTitle: { color: '#1b2837', fontSize: 20, fontWeight: '700', marginBottom: 10, textAlign: 'center' },
  wrongAppText: { color: '#67717e', fontSize: 13, lineHeight: 20, marginBottom: 22, textAlign: 'center' },
  wrongAppButton: { backgroundColor: '#1877f2', borderRadius: 12, minHeight: 48, justifyContent: 'center', paddingHorizontal: 24 },
  wrongAppButtonText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  myBookingsLink: { alignItems: 'center', alignSelf: 'flex-end', backgroundColor: '#1877f2', borderRadius: 11, justifyContent: 'center', marginBottom: 17, minHeight: 44, minWidth: 152, paddingHorizontal: 15 },
  myBookingsText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  confirmationBookingsLink: { alignSelf: 'center', marginBottom: 8, padding: 10 },
  confirmationBookingsText: { color: '#3d546f', fontSize: 12, fontWeight: '700' },
  content: { flexGrow: 1, paddingHorizontal: 21, paddingTop: 52, paddingBottom: 36 },
  topBar: { alignItems: 'center', flexDirection: 'row', marginBottom: 27 },
  brandMark: { alignItems: 'center', backgroundColor: '#1877f2', borderRadius: 11, height: 39, justifyContent: 'center', marginRight: 10, width: 39 },
  brandLetter: { color: '#fff', fontSize: 19, fontWeight: '700' },
  brandName: { color: '#192432', fontSize: 15, fontWeight: '700', letterSpacing: 0.1 },
  brandCaption: { color: '#848e9b', fontSize: 8, fontWeight: '700', letterSpacing: 1.3, marginTop: 3 },
  connectionBadge: { alignItems: 'center', backgroundColor: '#e5eaef', borderRadius: 20, flexDirection: 'row', marginLeft: 'auto', paddingHorizontal: 10, paddingVertical: 7 },
  signOutButton: { marginLeft: 8, paddingHorizontal: 4, paddingVertical: 6 },
  signOutText: { color: '#516277', fontSize: 9, fontWeight: '700' },
  connectionDot: { backgroundColor: '#667c97', borderRadius: 4, height: 7, marginRight: 6, width: 7 },
  connectionDotOffline: { backgroundColor: '#a44338' },
  connectionText: { color: '#4f5f73', fontSize: 9, fontWeight: '700', letterSpacing: 0.8 },
  backButton: { alignItems: 'center', backgroundColor: '#fff', borderColor: '#e3e7eb', borderRadius: 12, borderWidth: 1, height: 39, justifyContent: 'center', marginRight: 10, width: 39 },
  backArrow: { color: '#1877f2', fontSize: 31, lineHeight: 34, marginTop: -3 },
  progressRow: { flexDirection: 'row', gap: 12, marginBottom: 31 },
  progressItem: { flex: 1 },
  progressTrack: { backgroundColor: '#dee3e8', borderRadius: 5, height: 4, marginBottom: 8 },
  progressTrackActive: { backgroundColor: '#435a77' },
  progressLabel: { color: '#9aa2ac', fontSize: 10, fontWeight: '500' },
  progressLabelActive: { color: '#3a4f69', fontWeight: '700' },
  hero: {
    marginBottom: 25,
    paddingHorizontal: 20,
    paddingTop: 21,
    paddingBottom: 23,
    shadowColor: '#1b2b55',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 18,
    elevation: 5,
  },
  heroEyebrow: { color: 'rgba(255,255,255,0.78)', fontSize: 10, fontWeight: '700', letterSpacing: 1.35, marginBottom: 11 },
  heroTitle: { color: '#fff', fontSize: 31, fontWeight: '700', letterSpacing: -0.8, lineHeight: 38, marginBottom: 9 },
  heroSubtitle: { color: 'rgba(255,255,255,0.85)', fontSize: 13, lineHeight: 20 },
  eyebrow: { color: '#52657d', fontSize: 10, fontWeight: '700', letterSpacing: 1.35, marginBottom: 11 },
  title: { color: '#1b2837', fontSize: 31, fontWeight: '700', letterSpacing: -0.8, lineHeight: 38, marginBottom: 9 },
  subtitle: { color: '#67717e', fontSize: 13, lineHeight: 20, marginBottom: 21 },
  sectionHeading: { marginBottom: 13 },
  sectionTitle: { color: '#252d37', fontSize: 15, fontWeight: '700' },
  sectionHint: { color: '#838d99', fontSize: 11, marginTop: 4 },
  servicesLoader: { marginVertical: 22 },
  categoryList: { alignItems: 'center', flexDirection: 'row', gap: 8, paddingBottom: 13 },
  categoryChip: { alignItems: 'center', backgroundColor: '#fff', borderColor: '#d5dae0', borderRadius: 12, borderWidth: 1, justifyContent: 'center', minHeight: 42, paddingHorizontal: 14 },
  categoryChipSelected: { backgroundColor: '#1877f2', borderColor: '#1877f2' },
  categoryChipText: { color: '#434d59', fontSize: 12, fontWeight: '600' },
  categoryChipTextSelected: { color: '#fff' },
  serviceList: { gap: 10, marginBottom: 14 },
  serviceCard: {
    backgroundColor: '#fff',
    borderColor: '#e2e6ea',
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    shadowColor: '#2a3647',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 1,
  },
  serviceCardSelected: { borderColor: '#61758d', borderWidth: 1.5, backgroundColor: '#fbfcfd' },
  serviceCardTouchable: { alignItems: 'center', flexDirection: 'row' },
  serviceIcon: { alignItems: 'center', borderRadius: 13, height: 47, justifyContent: 'center', marginRight: 12, width: 47 },
  serviceIconText: { color: '#3b516c', fontSize: 23, fontWeight: '600' },
  serviceCopy: { flex: 1 },
  serviceName: { color: '#252d37', fontSize: 14, fontWeight: '700', marginBottom: 3 },
  serviceDetail: { color: '#798491', fontSize: 10, marginBottom: 7 },
  servicePrice: { color: '#3d546f', fontSize: 12, fontWeight: '700' },
  priceUnit: { color: '#8b94a0', fontSize: 9, fontWeight: '400' },
  checkbox: { alignItems: 'center', borderColor: '#c9ced4', borderRadius: 6, borderWidth: 1, height: 22, justifyContent: 'center', marginLeft: 8, width: 22 },
  checkboxSelected: { backgroundColor: '#4b627d', borderColor: '#4b627d' },
  checkboxMark: { color: '#fff', fontSize: 13, fontWeight: '700' },
  cartStepperRow: {
    alignItems: 'center',
    borderTopColor: '#edeff1',
    borderTopWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 12,
  },
  cartSummaryBar: {
    alignItems: 'center',
    backgroundColor: '#1877f2',
    borderRadius: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
    minHeight: 50,
    paddingHorizontal: 15,
  },
  cartSummaryText: { color: '#dbe3ec', fontSize: 12, fontWeight: '600' },
  cartSummaryAmount: { color: '#fff', fontSize: 15, fontWeight: '700' },
  cartLineRow: {
    alignItems: 'center',
    borderTopColor: '#edeff1',
    borderTopWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 59,
  },
  cartLineRowFirst: { borderTopWidth: 0 },
  cartLineCopy: { flex: 1 },
  trustNote: { alignItems: 'center', flexDirection: 'row', marginBottom: 14, paddingHorizontal: 3 },
  trustIcon: { alignItems: 'center', backgroundColor: '#e0e6ee', borderRadius: 10, color: '#4b627d', fontSize: 12, fontWeight: '700', height: 20, overflow: 'hidden', paddingTop: 3, textAlign: 'center', width: 20 },
  trustText: { color: '#717c8a', fontSize: 11, marginLeft: 8 },
  primaryButton: { alignItems: 'center', backgroundColor: '#1877f2', borderRadius: 14, flexDirection: 'row', justifyContent: 'center', marginTop: 7, minHeight: 53, paddingHorizontal: 18 },
  primaryButtonDisabled: { opacity: 0.7 },
  primaryButtonText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  primaryButtonArrow: { color: '#dbe3ec', fontSize: 19, marginLeft: 10 },
  disclaimer: { color: '#939ca6', fontSize: 10, lineHeight: 15, marginTop: 12, textAlign: 'center' },
  sectionCard: {
    backgroundColor: '#fff',
    borderColor: '#e3e7eb',
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 12,
    padding: 15,
    shadowColor: '#2a3647',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 1,
  },
  sectionCardHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  fieldLabel: { color: '#89939f', fontSize: 9, fontWeight: '700', letterSpacing: 1.1, marginBottom: 8 },
  selectedService: { color: '#27303c', fontSize: 14, fontWeight: '700' },
  editLink: { color: '#465d7a', fontSize: 11, fontWeight: '700' },
  ratePill: { alignSelf: 'flex-start', backgroundColor: '#e9eef4', borderRadius: 7, marginTop: 9, marginBottom: 4, paddingHorizontal: 9, paddingVertical: 6 },
  rateText: { color: '#526479', fontSize: 10, fontWeight: '600' },
  counterRow: { alignItems: 'center', borderTopColor: '#edeff1', borderTopWidth: 1, flexDirection: 'row', justifyContent: 'space-between', minHeight: 59 },
  paymentMethodRow: { flexDirection: 'row', gap: 9 },
  paymentMethodButton: {
    alignItems: 'center',
    backgroundColor: '#f9fafb',
    borderColor: '#e3e7eb',
    borderRadius: 10,
    borderWidth: 1,
    flex: 1,
    paddingVertical: 13,
  },
  paymentMethodButtonSelected: { backgroundColor: '#e9eef4', borderColor: '#637489' },
  paymentMethodText: { color: '#67717e', fontSize: 12, fontWeight: '600' },
  paymentMethodTextSelected: { color: '#3d546f' },
  payNowButton: {
    alignItems: 'center',
    backgroundColor: '#1877f2',
    borderRadius: 14,
    justifyContent: 'center',
    marginTop: 10,
    minHeight: 53,
  },
  payNowButtonText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  paymentStatus: {
    borderRadius: 10,
    fontSize: 12,
    marginTop: 10,
    padding: 11,
    textAlign: 'center',
  },
  paymentStatusSuccess: { backgroundColor: '#e6f0e7', color: '#2f6b43' },
  paymentStatusError: { backgroundColor: '#fff4f1', color: '#a44338' },
  counterCopy: { flex: 1 },
  counterLabel: { color: '#333b45', fontSize: 12, fontWeight: '600' },
  counterHint: { color: '#8b94a0', fontSize: 10, marginTop: 3 },
  counterControls: { alignItems: 'center', flexDirection: 'row', gap: 10 },
  counterButton: { alignItems: 'center', backgroundColor: '#e9eef4', borderRadius: 9, height: 31, justifyContent: 'center', width: 31 },
  counterButtonDisabled: { backgroundColor: '#f2f3f4', opacity: 0.7 },
  counterButtonText: { color: '#3d546f', fontSize: 19, lineHeight: 23 },
  counterValue: { color: '#27303c', fontSize: 13, fontWeight: '700', minWidth: 18, textAlign: 'center' },
  dateList: { gap: 8, paddingRight: 3 },
  dateCard: { alignItems: 'center', backgroundColor: '#f9fafb', borderColor: '#e3e7eb', borderRadius: 12, borderWidth: 1, minWidth: 66, paddingHorizontal: 9, paddingVertical: 10 },
  dateCardSelected: { backgroundColor: '#1877f2', borderColor: '#1877f2' },
  dateWeekday: { color: '#818b98', fontSize: 9, fontWeight: '600', marginBottom: 5 },
  dateDay: { color: '#333b45', fontSize: 11, fontWeight: '700' },
  dateTextSelected: { color: '#fff' },
  timeLabel: { marginTop: 18 },
  timeList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  timeChip: { alignItems: 'center', backgroundColor: '#f9fafb', borderColor: '#e3e7eb', borderRadius: 9, borderWidth: 1, minWidth: '30%', paddingHorizontal: 9, paddingVertical: 10 },
  timeChipSelected: { backgroundColor: '#e9eef4', borderColor: '#637489' },
  timeText: { color: '#67717e', fontSize: 10, fontWeight: '600' },
  timeTextSelected: { color: '#3d546f' },
  input: { backgroundColor: '#f9fafb', borderColor: '#e3e7eb', borderRadius: 10, borderWidth: 1, color: '#27303c', fontSize: 12, minHeight: 45, paddingHorizontal: 12 },
  phoneInput: { marginTop: 9 },
  addressChipList: { alignItems: 'center', flexDirection: 'row', gap: 8, paddingBottom: 9 },
  addressChip: {
    alignItems: 'center',
    backgroundColor: '#e9eef4',
    borderRadius: 10,
    flexDirection: 'row',
    gap: 7,
    maxWidth: 170,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  addressChipText: { color: '#32465e', fontSize: 11, fontWeight: '600', maxWidth: 130 },
  addressChipRemove: { color: '#687e98', fontSize: 14, fontWeight: '700' },
  saveAddressLink: { alignSelf: 'flex-start', marginTop: 9, paddingVertical: 4 },
  saveAddressText: { color: '#465d7a', fontSize: 11, fontWeight: '700' },
  addressSearchRow: { flexDirection: 'row', gap: 8 },
  addressSearchInput: { flex: 1 },
  addressSearchButton: {
    alignItems: 'center',
    backgroundColor: '#e9eef4',
    borderRadius: 10,
    justifyContent: 'center',
    minHeight: 45,
    paddingHorizontal: 14,
  },
  addressSearchButtonText: { color: '#3d546f', fontSize: 12, fontWeight: '700' },
  placeResultList: {
    backgroundColor: '#f9fafb',
    borderColor: '#e3e7eb',
    borderRadius: 10,
    borderWidth: 1,
    marginTop: 8,
    overflow: 'hidden',
  },
  placeResultItem: {
    borderTopColor: '#e3e7eb',
    borderTopWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  placeResultText: { color: '#333b45', fontSize: 12 },
  mapPreviewWrap: { marginTop: 10 },
  instructionLabel: { marginTop: 17 },
  optional: { color: '#a7aeb7', fontSize: 8, fontWeight: '500' },
  multilineInput: { minHeight: 67, paddingTop: 12, textAlignVertical: 'top' },
  estimateCard: { backgroundColor: '#e3e9f0', borderRadius: 14, marginBottom: 10, padding: 15 },
  estimateTop: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  estimateLabel: { color: '#516277', fontSize: 9, fontWeight: '700', letterSpacing: 1 },
  estimateFormula: { color: '#76818f', fontSize: 9, marginTop: 5 },
  estimateAmount: { color: '#22354d', fontSize: 19, fontWeight: '700' },
  estimateFootnote: { borderTopColor: '#d7dee7', borderTopWidth: 1, color: '#7f8996', fontSize: 9, marginTop: 11, paddingTop: 8 },
  error: { color: '#a44338', fontSize: 11, marginBottom: 5, textAlign: 'center' },
  reviewHeader: { alignItems: 'center', flexDirection: 'row' },
  reviewIcon: { alignItems: 'center', borderRadius: 11, height: 42, justifyContent: 'center', marginRight: 11, width: 42 },
  reviewServiceCopy: { flex: 1 },
  reviewMain: { color: '#27303c', fontSize: 13, fontWeight: '700', marginBottom: 4 },
  reviewSub: { color: '#7a8592', fontSize: 10, lineHeight: 16 },
  divider: { backgroundColor: '#eceef0', height: 1, marginVertical: 14 },
  reviewLine: { alignItems: 'flex-start', flexDirection: 'row', marginBottom: 18 },
  reviewIconLabel: { color: '#637182', fontSize: 17, textAlign: 'center', width: 28 },
  reviewLineCopy: { flex: 1, paddingRight: 5 },
  reviewLabel: { color: '#89939f', fontSize: 8, fontWeight: '700', letterSpacing: 0.9, marginBottom: 5 },
  reviewValue: { color: '#384049', fontSize: 11, lineHeight: 17 },
  notesBox: { backgroundColor: '#f5f6f8', borderRadius: 9, marginTop: -3, padding: 11 },
  totalRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  totalTitle: { color: '#27303c', fontSize: 13, fontWeight: '700', marginBottom: 4 },
  paymentNote: { alignItems: 'flex-start', backgroundColor: '#edeff2', borderRadius: 11, flexDirection: 'row', marginBottom: 11, padding: 12 },
  paymentIcon: { alignItems: 'center', backgroundColor: '#dde3ea', borderRadius: 8, color: '#516277', fontSize: 10, fontWeight: '700', height: 18, overflow: 'hidden', paddingTop: 2, textAlign: 'center', width: 18 },
  paymentText: { color: '#717c8a', flex: 1, fontSize: 10, lineHeight: 15, marginLeft: 9 },
  confirmation: { flex: 1, justifyContent: 'center', paddingBottom: 24, paddingTop: 30 },
  successIcon: { alignItems: 'center', backgroundColor: '#dee5ee', borderColor: '#ccd6e3', borderRadius: 30, borderWidth: 1, height: 60, justifyContent: 'center', marginBottom: 23, width: 60 },
  successCheck: { color: '#3d546f', fontSize: 28, fontWeight: '600' },
  confirmTitle: { color: '#1b2837', fontSize: 29, fontWeight: '700', letterSpacing: -0.7, marginBottom: 9 },
  confirmText: { color: '#67717e', fontSize: 13, lineHeight: 20, marginBottom: 21 },
  confirmCard: {
    backgroundColor: '#fff',
    borderColor: '#e3e7eb',
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 13,
    padding: 15,
    shadowColor: '#2a3647',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 1,
  },
  confirmTop: { alignItems: 'center', flexDirection: 'row' },
  confirmAddressLabel: { marginTop: 12 },
});
