import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHmac } from 'node:crypto';

export type RazorpayOrder = {
  id: string;
  amount: number;
  currency: string;
};

type RazorpayOrderResponse = {
  id?: unknown;
  amount?: unknown;
  currency?: unknown;
  error?: { description?: unknown };
};

@Injectable()
export class RazorpayService {
  private readonly logger = new Logger(RazorpayService.name);
  private readonly baseUrl = 'https://api.razorpay.com/v1';

  getKeyId(): string {
    return this.getConfiguration().keyId;
  }

  async createOrder(amountPaise: number, receipt: string): Promise<RazorpayOrder> {
    const { keyId, keySecret } = this.getConfiguration();

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/orders`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt,
          payment_capture: 1,
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      this.logger.error(
        'Could not reach Razorpay.',
        error instanceof Error ? error.stack : String(error),
      );
      throw new ServiceUnavailableException(
        'Payments are temporarily unavailable. Please try again.',
      );
    }

    let payload: RazorpayOrderResponse;
    try {
      payload = (await response.json()) as RazorpayOrderResponse;
    } catch {
      payload = {};
    }

    if (!response.ok || typeof payload.id !== 'string') {
      this.logger.error(
        `Razorpay order creation failed: ${typeof payload.error?.description === 'string' ? payload.error.description : response.status}`,
      );
      throw new ServiceUnavailableException(
        'Could not start the payment. Please try again.',
      );
    }

    return {
      id: payload.id,
      amount: Number(payload.amount),
      currency: typeof payload.currency === 'string' ? payload.currency : 'INR',
    };
  }

  verifyPaymentSignature(
    razorpayOrderId: string,
    razorpayPaymentId: string,
    razorpaySignature: string,
  ): boolean {
    const { keySecret } = this.getConfiguration();
    const expected = createHmac('sha256', keySecret)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest('hex');
    return expected === razorpaySignature;
  }

  private getConfiguration(): { keyId: string; keySecret: string } {
    const keyId = process.env.RAZORPAY_KEY_ID?.trim();
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();

    if (!keyId || !keySecret) {
      throw new ServiceUnavailableException(
        'Online payments are not configured. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to the API environment.',
      );
    }

    return { keyId, keySecret };
  }
}
