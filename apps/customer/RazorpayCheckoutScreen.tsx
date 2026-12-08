import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { apiBaseUrl, authClient, fetchJson } from '@task-platform/mobile-shared';

type RazorpayCheckoutScreenProps = {
  orderId: string;
  onSuccess: () => void;
  onCancel: (message?: string) => void;
};

type PaymentOrderResponse = {
  razorpayOrderId: string;
  amountPaise: number;
  currency: string;
  keyId: string;
};

type CheckoutMessage = {
  type: 'success' | 'cancelled' | 'failed';
  razorpay_order_id?: string;
  razorpay_payment_id?: string;
  razorpay_signature?: string;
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

// A WebView-hosted Razorpay Checkout instead of their native SDK -- the
// native SDK needs an EAS dev-client build, which would break Expo Go
// compatibility the same way react-native-maps would have. react-native-webview
// stays Expo-Go-compatible.
function buildCheckoutHtml(order: PaymentOrderResponse) {
  const options = {
    key: order.keyId,
    amount: order.amountPaise,
    currency: order.currency,
    order_id: order.razorpayOrderId,
    name: 'Taskly',
    description: 'Booking payment',
    theme: { color: '#1877f2' },
  };

  return `<!DOCTYPE html>
<html>
<head><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
<body style="margin:0;background:#f5f6f8;">
<script src="https://checkout.razorpay.com/v1/checkout.js"></script>
<script>
  var rzp = new Razorpay(Object.assign({}, ${JSON.stringify(options)}, {
    handler: function (response) {
      window.ReactNativeWebView.postMessage(JSON.stringify(Object.assign({ type: 'success' }, response)));
    },
    modal: {
      ondismiss: function () {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'cancelled' }));
      }
    }
  }));
  rzp.on('payment.failed', function () {
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'failed' }));
  });
  rzp.open();
</script>
</body>
</html>`;
}

export default function RazorpayCheckoutScreen({
  orderId,
  onSuccess,
  onCancel,
}: RazorpayCheckoutScreenProps) {
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let isMounted = true;
    authenticatedFetch<PaymentOrderResponse>(
      `${apiBaseUrl}/customer/orders/${encodeURIComponent(orderId)}/payment-order`,
      { method: 'POST' },
    )
      .then((order) => {
        if (isMounted) setHtml(buildCheckoutHtml(order));
      })
      .catch((loadError) => {
        if (isMounted) {
          setError(
            loadError instanceof Error ? loadError.message : 'Could not start the payment.',
          );
        }
      });
    return () => {
      isMounted = false;
    };
  }, [orderId]);

  const verifyAndFinish = async (data: CheckoutMessage) => {
    try {
      await authenticatedFetch(
        `${apiBaseUrl}/customer/orders/${encodeURIComponent(orderId)}/payment-verify`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            razorpayOrderId: data.razorpay_order_id,
            razorpayPaymentId: data.razorpay_payment_id,
            razorpaySignature: data.razorpay_signature,
          }),
        },
      );
      onSuccess();
    } catch (verifyError) {
      onCancel(
        verifyError instanceof Error ? verifyError.message : 'Could not confirm your payment.',
      );
    }
  };

  const handleMessage = (event: WebViewMessageEvent) => {
    let data: CheckoutMessage;
    try {
      data = JSON.parse(event.nativeEvent.data) as CheckoutMessage;
    } catch {
      onCancel('Something went wrong during payment. Please try again.');
      return;
    }

    if (
      data.type === 'success' &&
      data.razorpay_order_id &&
      data.razorpay_payment_id &&
      data.razorpay_signature
    ) {
      void verifyAndFinish(data);
    } else if (data.type === 'cancelled') {
      onCancel();
    } else {
      onCancel('The payment could not be completed. Please try again.');
    }
  };

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>{error}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => onCancel()}
          style={styles.backButton}
        >
          <Text style={styles.backButtonText}>Go back</Text>
        </Pressable>
      </View>
    );
  }

  if (!html) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color="#1877f2" />
      </View>
    );
  }

  return (
    <WebView
      onMessage={handleMessage}
      originWhitelist={['*']}
      source={{ html }}
      style={styles.webview}
    />
  );
}

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    backgroundColor: '#f5f6f8',
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  errorText: { color: '#a44338', fontSize: 13, textAlign: 'center', marginBottom: 18 },
  backButton: {
    alignItems: 'center',
    backgroundColor: '#1877f2',
    borderRadius: 12,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 24,
  },
  backButtonText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  webview: { flex: 1 },
});
