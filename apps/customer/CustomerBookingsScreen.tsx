import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import {
  AnimatedPressable,
  apiBaseUrl,
  authClient,
  connectRealtime,
  FadeInUp,
  fetchJson,
  Skeleton,
} from '@task-platform/mobile-shared';

type ProviderReview = {
  rating: number;
  comment: string | null;
} | null;

type CustomerAssignment = {
  id: string;
  providerName: string;
  status: string;
  customerConfirmed: boolean;
  review: ProviderReview;
  startOtp?: string;
};

type CustomerRequirement = {
  id: string;
  serviceName: string;
  people: number;
  status: string;
  assignments: CustomerAssignment[];
};

type CustomerBooking = {
  id: string;
  hours: number;
  date: string;
  time: string;
  address: string;
  instructions?: string;
  estimatedTotal: number;
  status: string;
  disputeReason?: string;
  resolutionNote?: string;
  refundAmount?: number;
  requirements: CustomerRequirement[];
};

const uncancellableStatuses = new Set([
  'completed',
  'cancelled',
  'partially_completed',
  'disputed',
  'refunded',
  'failed',
]);

type CustomerBookingsScreenProps = {
  error: string;
  name: string;
  onBack: () => void;
};

const orderStatusLabels: Record<string, string> = {
  pending: 'Finding providers',
  confirmed: 'Confirmed',
  partially_assigned: 'Partly assigned',
  assigned: 'Provider assigned',
  accepted: 'Accepted',
  on_the_way: 'On the way',
  arrived: 'Arrived',
  in_progress: 'In progress',
  partially_completed: 'Partly completed',
  completed: 'Completed',
  cancelled: 'Cancelled',
  failed: 'Needs attention',
  reassignment_required: 'Finding a replacement',
  disputed: 'Under review',
  refunded: 'Refunded',
};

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

export default function CustomerBookingsScreen({
  error: authError,
  name,
  onBack,
}: CustomerBookingsScreenProps) {
  const [bookings, setBookings] = useState<CustomerBooking[]>([]);
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [comments, setComments] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [disputeReasons, setDisputeReasons] = useState<Record<string, string>>({});
  const [submittingDisputeId, setSubmittingDisputeId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDrafts, setEditDrafts] = useState<
    Record<string, { date: string; time: string; address: string }>
  >({});
  const [savingEditId, setSavingEditId] = useState<string | null>(null);
  const [error, setError] = useState(authError);
  const syncPulse = useRef(new Animated.Value(0)).current;

  const flashSyncIndicator = useCallback(() => {
    syncPulse.setValue(1);
    Animated.timing(syncPulse, {
      toValue: 0,
      duration: 1200,
      delay: 500,
      useNativeDriver: true,
    }).start();
  }, [syncPulse]);

  const loadBookings = useCallback(async (refresh = false) => {
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);
    setError('');
    try {
      setBookings(
        await authenticatedFetch<CustomerBooking[]>(
          `${apiBaseUrl}/customer/bookings`,
        ),
      );
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'Could not load your bookings.',
      );
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  useEffect(() => {
    let isMounted = true;
    let disconnect: (() => void) | undefined;

    void connectRealtime(() => {
      void loadBookings(true);
      flashSyncIndicator();
    }).then((cleanup) => {
      if (isMounted) disconnect = cleanup;
      else cleanup();
    });

    return () => {
      isMounted = false;
      disconnect?.();
    };
  }, [loadBookings, flashSyncIndicator]);

  const updateAssignment = async (
    assignmentId: string,
    action: 'confirm' | 'review',
  ) => {
    setUpdatingId(assignmentId);
    setError('');
    try {
      if (action === 'confirm') {
        await authenticatedFetch(
          `${apiBaseUrl}/customer/assignments/${encodeURIComponent(assignmentId)}/confirmation`,
          { method: 'PATCH' },
        );
      } else {
        const rating = ratings[assignmentId];
        if (!rating) {
          setError('Choose a star rating before submitting.');
          return;
        }
        await authenticatedFetch(
          `${apiBaseUrl}/customer/assignments/${encodeURIComponent(assignmentId)}/review`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              rating,
              comment: comments[assignmentId] ?? '',
            }),
          },
        );
      }
      await loadBookings(true);
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : 'Could not update this booking. Please try again.',
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const cancelBooking = (bookingId: string) => {
    Alert.alert(
      'Cancel this booking?',
      'A cancellation fee may apply if the scheduled time is close.',
      [
        { text: 'Keep booking', style: 'cancel' },
        {
          text: 'Cancel booking',
          style: 'destructive',
          onPress: () => void performCancellation(bookingId),
        },
      ],
    );
  };

  const performCancellation = async (bookingId: string) => {
    setCancellingId(bookingId);
    setError('');
    try {
      await authenticatedFetch(
        `${apiBaseUrl}/customer/orders/${encodeURIComponent(bookingId)}/cancellation`,
        { method: 'PATCH' },
      );
      await loadBookings(true);
    } catch (cancelError) {
      setError(
        cancelError instanceof Error
          ? cancelError.message
          : 'Could not cancel this booking. Please try again.',
      );
    } finally {
      setCancellingId(null);
    }
  };

  const openEdit = (booking: CustomerBooking) => {
    setEditDrafts((current) => ({
      ...current,
      [booking.id]: { date: booking.date, time: booking.time, address: booking.address },
    }));
    setEditingId(booking.id);
    setError('');
  };

  const submitBookingEdit = async (bookingId: string) => {
    const draft = editDrafts[bookingId];
    if (!draft) return;
    if (!draft.date.trim() || !draft.time.trim() || !draft.address.trim()) {
      setError('Date, time, and address are all required.');
      return;
    }
    setSavingEditId(bookingId);
    setError('');
    try {
      await authenticatedFetch(
        `${apiBaseUrl}/customer/orders/${encodeURIComponent(bookingId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            date: draft.date.trim(),
            time: draft.time.trim(),
            address: draft.address.trim(),
          }),
        },
      );
      setEditingId(null);
      await loadBookings(true);
    } catch (editError) {
      setError(
        editError instanceof Error
          ? editError.message
          : 'Could not update this booking. Please try again.',
      );
    } finally {
      setSavingEditId(null);
    }
  };

  const submitDispute = async (bookingId: string) => {
    const reason = (disputeReasons[bookingId] ?? '').trim();
    if (!reason) {
      setError('Describe the issue before submitting.');
      return;
    }
    setSubmittingDisputeId(bookingId);
    setError('');
    try {
      await authenticatedFetch(
        `${apiBaseUrl}/customer/orders/${encodeURIComponent(bookingId)}/dispute`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason }),
        },
      );
      setReportingId(null);
      setDisputeReasons((current) => {
        const { [bookingId]: _removed, ...rest } = current;
        return rest;
      });
      await loadBookings(true);
    } catch (disputeError) {
      setError(
        disputeError instanceof Error
          ? disputeError.message
          : 'Could not submit your report. Please try again.',
      );
    } finally {
      setSubmittingDisputeId(null);
    }
  };

  return (
    <View style={styles.screen}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Pressable
            accessibilityLabel="Back to services"
            accessibilityRole="button"
            onPress={onBack}
            style={styles.backButton}
          >
            <Text style={styles.backArrow}>‹</Text>
          </Pressable>
          <View style={styles.headerCopy}>
            <Text style={styles.brandName}>Taskly</Text>
            <Text style={styles.eyebrow}>YOUR BOOKINGS</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={isRefreshing || isLoading}
            onPress={() => void loadBookings(true)}
          >
            <Text style={styles.refresh}>
              {isRefreshing ? 'Refreshing…' : 'Refresh'}
            </Text>
          </Pressable>
        </View>

        <Text style={styles.title}>Your bookings, {name}.</Text>
        <Text style={styles.subtitle}>
          Follow provider updates and confirm each job when it is complete.
        </Text>
        <Animated.View
          pointerEvents="none"
          style={[styles.syncBadge, { opacity: syncPulse }]}
        >
          <Text style={styles.syncBadgeText}>● Updated just now</Text>
        </Animated.View>

        {authError ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {authError}
          </Text>
        ) : null}
        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}

        {isLoading ? (
          <>
            {[0, 1, 2].map((key) => (
              <View key={key} style={styles.bookingCard}>
                <Skeleton width="55%" height={13} />
                <Skeleton width="40%" height={11} style={{ marginTop: 10 }} />
                <Skeleton width="90%" height={11} style={{ marginTop: 14 }} />
              </View>
            ))}
          </>
        ) : bookings.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No bookings yet</Text>
            <Text style={styles.emptyText}>
              Your confirmed service requests will appear here.
            </Text>
          </View>
        ) : (
          bookings.map((booking, index) => (
            <FadeInUp key={booking.id} delay={Math.min(index, 6) * 60}>
            <View style={styles.bookingCard}>
              <View style={styles.bookingTop}>
                <View style={styles.bookingTitleCopy}>
                  <Text style={styles.bookingDate}>
                    {booking.date} · {booking.time}
                  </Text>
                </View>
                <Text style={styles.orderStatus}>
                  {orderStatusLabels[booking.status] ?? booking.status}
                </Text>
              </View>
              <Text style={styles.detail}>
                {booking.hours} {booking.hours === 1 ? 'hour' : 'hours'}
                {' · '}₹{booking.estimatedTotal.toLocaleString('en-IN')}
              </Text>
              <Text style={styles.address}>{booking.address}</Text>
              {booking.instructions ? (
                <Text style={styles.instructions}>
                  Note: {booking.instructions}
                </Text>
              ) : null}

              {booking.requirements.map((requirement) => (
                <View key={requirement.id}>
                  <View style={styles.divider} />
                  <View style={styles.bookingTop}>
                    <View style={styles.bookingTitleCopy}>
                      <Text style={styles.serviceName}>
                        {requirement.serviceName} · {requirement.people}{' '}
                        {requirement.people === 1 ? 'provider' : 'providers'}
                      </Text>
                    </View>
                    <Text style={styles.orderStatus}>
                      {orderStatusLabels[requirement.status] ?? requirement.status}
                    </Text>
                  </View>
                  <Text style={styles.sectionTitle}>Provider progress</Text>
                  {requirement.assignments.length === 0 ? (
                    <Text style={styles.emptyText}>
                      No provider has been assigned yet. Refresh to check for updates.
                    </Text>
                  ) : (
                    requirement.assignments.map((assignment) => (
                      <View key={assignment.id} style={styles.assignment}>
                        <View style={styles.assignmentHeader}>
                          <View style={styles.assignmentCopy}>
                            <Text style={styles.providerName}>
                              {assignment.providerName}
                            </Text>
                            <Text style={styles.assignmentStatus}>
                              {assignment.status.replaceAll('_', ' ')}
                              {assignment.customerConfirmed
                                ? ' · confirmed by you'
                                : ''}
                            </Text>
                          </View>
                        </View>

                        {assignment.status === 'arrived' && assignment.startOtp ? (
                          <View style={styles.otpBox}>
                            <Text style={styles.otpLabel}>
                              Share this code with your provider to start the job
                            </Text>
                            <Text style={styles.otpValue}>{assignment.startOtp}</Text>
                          </View>
                        ) : null}

                        {assignment.status === 'completed' &&
                        !assignment.customerConfirmed ? (
                          <ActionButton
                            disabled={updatingId === assignment.id}
                            label={
                              updatingId === assignment.id
                                ? 'Please wait…'
                                : 'Confirm job completion'
                            }
                            onPress={() =>
                              void updateAssignment(assignment.id, 'confirm')
                            }
                          />
                        ) : null}

                        {assignment.customerConfirmed && !assignment.review ? (
                          <View style={styles.reviewBox}>
                            <Text style={styles.reviewPrompt}>Rate this provider</Text>
                            <View style={styles.stars}>
                              {[1, 2, 3, 4, 5].map((rating) => {
                                const selected =
                                  (ratings[assignment.id] ?? 0) >= rating;
                                return (
                                  <Pressable
                                    accessibilityLabel={`${rating} star${rating === 1 ? '' : 's'}`}
                                    accessibilityRole="button"
                                    accessibilityState={{
                                      selected: ratings[assignment.id] === rating,
                                    }}
                                    key={rating}
                                    onPress={() =>
                                      setRatings((current) => ({
                                        ...current,
                                        [assignment.id]: rating,
                                      }))
                                    }
                                  >
                                    <Text
                                      style={[
                                        styles.star,
                                        selected && styles.selectedStar,
                                      ]}
                                    >
                                      ★
                                    </Text>
                                  </Pressable>
                                );
                              })}
                            </View>
                            <TextInput
                              accessibilityLabel="Optional review comment"
                              maxLength={500}
                              multiline
                              onChangeText={(comment) =>
                                setComments((current) => ({
                                  ...current,
                                  [assignment.id]: comment,
                                }))
                              }
                              placeholder="Optional comment"
                              placeholderTextColor="#959ea8"
                              style={styles.commentInput}
                              value={comments[assignment.id] ?? ''}
                            />
                            <ActionButton
                              disabled={updatingId === assignment.id}
                              label={
                                updatingId === assignment.id
                                  ? 'Please wait…'
                                  : 'Submit rating'
                              }
                              onPress={() =>
                                void updateAssignment(assignment.id, 'review')
                              }
                            />
                          </View>
                        ) : null}

                        {assignment.review ? (
                          <View style={styles.reviewSubmitted}>
                            <Text style={styles.submittedStars}>
                              {'★'.repeat(assignment.review.rating)}
                              {'☆'.repeat(5 - assignment.review.rating)}
                            </Text>
                            {assignment.review.comment ? (
                              <Text style={styles.instructions}>
                                {assignment.review.comment}
                              </Text>
                            ) : (
                              <Text style={styles.assignmentStatus}>
                                Your rating was submitted.
                              </Text>
                            )}
                          </View>
                        ) : null}
                      </View>
                    ))
                  )}
                </View>
              ))}

              {!uncancellableStatuses.has(booking.status) ? (
                editingId === booking.id ? (
                  <View style={styles.editForm}>
                    <Text style={styles.fieldLabel}>DATE</Text>
                    <TextInput
                      accessibilityLabel="New date"
                      onChangeText={(value) =>
                        setEditDrafts((current) => ({
                          ...current,
                          [booking.id]: { ...current[booking.id], date: value },
                        }))
                      }
                      placeholder="YYYY-MM-DD"
                      placeholderTextColor="#959ea8"
                      style={styles.editInput}
                      value={editDrafts[booking.id]?.date ?? ''}
                    />
                    <Text style={styles.fieldLabel}>TIME</Text>
                    <TextInput
                      accessibilityLabel="New time"
                      onChangeText={(value) =>
                        setEditDrafts((current) => ({
                          ...current,
                          [booking.id]: { ...current[booking.id], time: value },
                        }))
                      }
                      placeholder="e.g. 10:00 AM"
                      placeholderTextColor="#959ea8"
                      style={styles.editInput}
                      value={editDrafts[booking.id]?.time ?? ''}
                    />
                    <Text style={styles.fieldLabel}>ADDRESS</Text>
                    <TextInput
                      accessibilityLabel="New address"
                      onChangeText={(value) =>
                        setEditDrafts((current) => ({
                          ...current,
                          [booking.id]: { ...current[booking.id], address: value },
                        }))
                      }
                      placeholder="Service address"
                      placeholderTextColor="#959ea8"
                      style={styles.editInput}
                      value={editDrafts[booking.id]?.address ?? ''}
                    />
                    <View style={styles.disputeFormActions}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setEditingId(null)}
                        style={styles.disputeCancelButton}
                      >
                        <Text style={styles.disputeCancelText}>Never mind</Text>
                      </Pressable>
                      <ActionButton
                        disabled={savingEditId === booking.id}
                        label={savingEditId === booking.id ? 'Saving…' : 'Save changes'}
                        onPress={() => void submitBookingEdit(booking.id)}
                      />
                    </View>
                  </View>
                ) : (
                  <View style={styles.bookingActionsRow}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => openEdit(booking)}
                      style={styles.editButton}
                    >
                      <Text style={styles.editButtonText}>Edit date, time, or address</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      disabled={cancellingId === booking.id}
                      onPress={() => cancelBooking(booking.id)}
                      style={styles.cancelButton}
                    >
                      <Text style={styles.cancelText}>
                        {cancellingId === booking.id
                          ? 'Cancelling…'
                          : 'Cancel booking'}
                      </Text>
                    </Pressable>
                  </View>
                )
              ) : null}

              {booking.status === 'disputed' && booking.disputeReason ? (
                <View style={styles.disputeBox}>
                  <Text style={styles.disputeLabel}>ISSUE REPORTED</Text>
                  <Text style={styles.disputeText}>{booking.disputeReason}</Text>
                  <Text style={styles.disputeStatus}>Our team is reviewing this.</Text>
                </View>
              ) : null}

              {booking.status === 'refunded' ? (
                <View style={styles.disputeBox}>
                  <Text style={styles.disputeLabel}>REFUNDED</Text>
                  {booking.refundAmount ? (
                    <Text style={styles.disputeText}>
                      ₹{booking.refundAmount.toLocaleString('en-IN')} was refunded.
                    </Text>
                  ) : null}
                  {booking.resolutionNote ? (
                    <Text style={styles.disputeStatus}>{booking.resolutionNote}</Text>
                  ) : null}
                </View>
              ) : null}

              {booking.status === 'completed' ? (
                reportingId === booking.id ? (
                  <View style={styles.disputeForm}>
                    <TextInput
                      accessibilityLabel="Describe the issue"
                      maxLength={500}
                      multiline
                      onChangeText={(value) =>
                        setDisputeReasons((current) => ({ ...current, [booking.id]: value }))
                      }
                      placeholder="What went wrong?"
                      placeholderTextColor="#959ea8"
                      style={styles.disputeInput}
                      value={disputeReasons[booking.id] ?? ''}
                    />
                    <View style={styles.disputeFormActions}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setReportingId(null)}
                        style={styles.disputeCancelButton}
                      >
                        <Text style={styles.disputeCancelText}>Never mind</Text>
                      </Pressable>
                      <ActionButton
                        disabled={submittingDisputeId === booking.id}
                        label={
                          submittingDisputeId === booking.id
                            ? 'Submitting…'
                            : 'Submit report'
                        }
                        onPress={() => void submitDispute(booking.id)}
                      />
                    </View>
                  </View>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setReportingId(booking.id)}
                    style={styles.reportButton}
                  >
                    <Text style={styles.reportText}>Report an issue</Text>
                  </Pressable>
                )
              ) : null}
            </View>
            </FadeInUp>
          ))
        )}
      </ScrollView>
    </View>
  );
}

function ActionButton({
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
      style={[styles.actionButton, disabled && styles.disabled]}
    >
      <Text style={styles.actionText}>{label}</Text>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: '#f5f6f8', flex: 1 },
  content: { padding: 22, paddingBottom: 40, paddingTop: 56 },
  header: { alignItems: 'center', flexDirection: 'row', gap: 11 },
  backButton: {
    alignItems: 'center',
    backgroundColor: '#e4eaf2',
    borderRadius: 12,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  backArrow: { color: '#1877f2', fontSize: 29, lineHeight: 32 },
  headerCopy: { flex: 1 },
  brandName: { color: '#1877f2', fontSize: 16, fontWeight: '700' },
  eyebrow: {
    color: '#6a7684',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1,
    marginTop: 3,
  },
  refresh: { color: '#3d546f', fontSize: 12, fontWeight: '700' },
  title: {
    color: '#1b2837',
    fontSize: 27,
    fontWeight: '700',
    letterSpacing: -0.6,
    marginTop: 32,
  },
  subtitle: { color: '#67717e', fontSize: 12, lineHeight: 18, marginTop: 7 },
  syncBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#e6f0e7',
    borderRadius: 20,
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  syncBadgeText: { color: '#2f6b43', fontSize: 10, fontWeight: '700' },
  error: {
    backgroundColor: '#fff4f1',
    borderRadius: 10,
    color: '#a44338',
    fontSize: 12,
    lineHeight: 17,
    marginTop: 12,
    padding: 12,
  },
  emptyCard: {
    backgroundColor: '#fff',
    borderColor: '#e3e7eb',
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 23,
    padding: 18,
  },
  emptyTitle: { color: '#22354d', fontSize: 14, fontWeight: '700' },
  emptyText: { color: '#67717e', fontSize: 11, lineHeight: 17, marginTop: 7 },
  bookingCard: {
    backgroundColor: '#fff',
    borderColor: '#e3e7eb',
    borderRadius: 14,
    borderWidth: 1,
    marginTop: 17,
    padding: 15,
    shadowColor: '#2a3647',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 1,
  },
  bookingTop: { alignItems: 'flex-start', flexDirection: 'row', gap: 8 },
  bookingTitleCopy: { flex: 1 },
  serviceName: { color: '#22354d', fontSize: 15, fontWeight: '700' },
  bookingDate: { color: '#67717e', fontSize: 11, marginTop: 5 },
  orderStatus: {
    backgroundColor: '#e9eef4',
    borderRadius: 20,
    color: '#3d546f',
    fontSize: 9,
    fontWeight: '700',
    overflow: 'hidden',
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  detail: { color: '#67717e', fontSize: 11, marginTop: 13 },
  address: { color: '#27303c', fontSize: 12, lineHeight: 18, marginTop: 6 },
  instructions: { color: '#67717e', fontSize: 11, lineHeight: 17, marginTop: 7 },
  divider: { backgroundColor: '#eceef0', height: 1, marginVertical: 14 },
  sectionTitle: { color: '#22354d', fontSize: 12, fontWeight: '700' },
  assignment: {
    borderTopColor: '#eceef0',
    borderTopWidth: 1,
    marginTop: 12,
    paddingTop: 12,
  },
  assignmentHeader: { alignItems: 'center', flexDirection: 'row' },
  assignmentCopy: { flex: 1 },
  providerName: { color: '#27303c', fontSize: 12, fontWeight: '700' },
  assignmentStatus: {
    color: '#67717e',
    fontSize: 10,
    marginTop: 4,
    textTransform: 'capitalize',
  },
  actionButton: {
    alignItems: 'center',
    backgroundColor: '#1877f2',
    borderRadius: 10,
    justifyContent: 'center',
    marginTop: 11,
    minHeight: 42,
    paddingHorizontal: 12,
  },
  actionText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  disabled: { opacity: 0.55 },
  otpBox: {
    alignItems: 'center',
    backgroundColor: '#e9eef4',
    borderRadius: 10,
    marginTop: 11,
    padding: 12,
  },
  otpLabel: { color: '#526479', fontSize: 10, textAlign: 'center' },
  otpValue: {
    color: '#1877f2',
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: 6,
    marginTop: 6,
  },
  bookingActionsRow: { flexDirection: 'row', gap: 10, marginTop: 15 },
  cancelButton: {
    alignItems: 'center',
    borderColor: '#e7c4ba',
    borderRadius: 10,
    borderWidth: 1,
    flex: 1,
    minHeight: 42,
    justifyContent: 'center',
  },
  cancelText: { color: '#a44338', fontSize: 12, fontWeight: '700' },
  editButton: {
    alignItems: 'center',
    backgroundColor: '#e9eef4',
    borderRadius: 10,
    flex: 1,
    justifyContent: 'center',
    minHeight: 42,
  },
  editButtonText: { color: '#3d546f', fontSize: 12, fontWeight: '700' },
  editForm: {
    backgroundColor: '#f5f6f8',
    borderRadius: 11,
    marginTop: 15,
    padding: 12,
  },
  fieldLabel: {
    color: '#89939f',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1,
    marginBottom: 6,
  },
  editInput: {
    backgroundColor: '#fff',
    borderColor: '#e3e7eb',
    borderRadius: 9,
    borderWidth: 1,
    color: '#27303c',
    fontSize: 12,
    marginBottom: 8,
    minHeight: 42,
    paddingHorizontal: 10,
  },
  reportButton: {
    alignItems: 'center',
    marginTop: 10,
    paddingVertical: 10,
  },
  reportText: { color: '#67717e', fontSize: 11, fontWeight: '700', textDecorationLine: 'underline' },
  disputeForm: {
    backgroundColor: '#f5f6f8',
    borderRadius: 11,
    marginTop: 12,
    padding: 12,
  },
  disputeInput: {
    backgroundColor: '#fff',
    borderColor: '#e3e7eb',
    borderRadius: 9,
    borderWidth: 1,
    color: '#27303c',
    fontSize: 11,
    minHeight: 70,
    padding: 10,
    textAlignVertical: 'top',
  },
  disputeFormActions: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
  },
  disputeCancelButton: { paddingHorizontal: 4, paddingVertical: 12 },
  disputeCancelText: { color: '#67717e', fontSize: 11, fontWeight: '700' },
  disputeBox: {
    backgroundColor: '#fff7ea',
    borderRadius: 10,
    marginTop: 12,
    padding: 12,
  },
  disputeLabel: { color: '#8a6113', fontSize: 9, fontWeight: '700', letterSpacing: 0.8 },
  disputeText: { color: '#5c4a26', fontSize: 11, lineHeight: 17, marginTop: 5 },
  disputeStatus: { color: '#8a7b57', fontSize: 10, marginTop: 5 },
  reviewBox: {
    backgroundColor: '#f5f6f8',
    borderRadius: 11,
    marginTop: 11,
    padding: 12,
  },
  reviewPrompt: { color: '#22354d', fontSize: 11, fontWeight: '700' },
  stars: { flexDirection: 'row', gap: 6, marginTop: 8 },
  star: { color: '#c7cec4', fontSize: 29 },
  selectedStar: { color: '#d89b20' },
  commentInput: {
    backgroundColor: '#fff',
    borderColor: '#e3e7eb',
    borderRadius: 9,
    borderWidth: 1,
    color: '#27303c',
    fontSize: 11,
    minHeight: 60,
    marginTop: 8,
    padding: 10,
    textAlignVertical: 'top',
  },
  reviewSubmitted: {
    backgroundColor: '#f5f6f8',
    borderRadius: 10,
    marginTop: 10,
    padding: 10,
  },
  submittedStars: { color: '#d89b20', fontSize: 16 },
});
