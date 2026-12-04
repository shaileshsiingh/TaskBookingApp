import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

type TwilioVerificationResponse = {
  status?: unknown;
};

type TwilioCheckResponse = {
  status?: unknown;
};

@Injectable()
export class TwilioVerifyService {
  private readonly logger = new Logger(TwilioVerifyService.name);

  async sendOtp(phoneNumber: string): Promise<void> {
    const { accountSid, authToken, serviceSid } = this.getConfiguration();
    const response = await this.request(
      `https://verify.twilio.com/v2/Services/${serviceSid}/Verifications`,
      accountSid,
      authToken,
      new URLSearchParams({ To: phoneNumber, Channel: 'whatsapp' }),
    );
    const payload = await this.readResponse<TwilioVerificationResponse>(response);

    if (!response.ok || payload.status === 'failed' || payload.status === 'canceled') {
      this.logger.error('Twilio Verify rejected a WhatsApp OTP send request.');
      throw new ServiceUnavailableException(
        'Could not send a verification code. Please try again later.',
      );
    }
  }

  async verifyOtp(phoneNumber: string, code: string): Promise<boolean> {
    const { accountSid, authToken, serviceSid } = this.getConfiguration();
    const response = await this.request(
      `https://verify.twilio.com/v2/Services/${serviceSid}/VerificationCheck`,
      accountSid,
      authToken,
      new URLSearchParams({ To: phoneNumber, Code: code }),
    );
    const payload = await this.readResponse<TwilioCheckResponse>(response);

    if (response.status === 401 || response.status === 403 || response.status >= 500) {
      this.logger.error(`Twilio Verify check failed with HTTP ${response.status}.`);
      throw new ServiceUnavailableException(
        'Phone verification is temporarily unavailable. Please try again.',
      );
    }

    return response.ok && payload.status === 'approved';
  }

  private getConfiguration(): {
    accountSid: string;
    authToken: string;
    serviceSid: string;
  } {
    const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim();
    const authToken = process.env.TWILIO_AUTH_TOKEN?.trim();
    const serviceSid = process.env.TWILIO_VERIFY_SERVICE_SID?.trim();

    if (!accountSid || !authToken || !serviceSid) {
      throw new ServiceUnavailableException(
        'WhatsApp sign-in is not configured. Add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_VERIFY_SERVICE_SID to the API environment.',
      );
    }

    return { accountSid, authToken, serviceSid };
  }

  private async request(
    url: string,
    accountSid: string,
    authToken: string,
    body: URLSearchParams,
  ): Promise<Response> {
    try {
      return await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
          'content-type': 'application/x-www-form-urlencoded',
        },
        body,
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      this.logger.error(
        'Could not reach Twilio Verify.',
        error instanceof Error ? error.stack : String(error),
      );
      throw new ServiceUnavailableException(
        'Phone verification is temporarily unavailable. Please try again.',
      );
    }
  }

  private async readResponse<T>(response: Response): Promise<T> {
    try {
      const payload: unknown = await response.json();
      if (typeof payload !== 'object' || payload === null) {
        throw new Error('Twilio Verify returned a non-object response.');
      }
      return payload as T;
    } catch (error) {
      this.logger.error(
        'Twilio Verify returned an unreadable response.',
        error instanceof Error ? error.stack : String(error),
      );
      throw new ServiceUnavailableException(
        'Phone verification is temporarily unavailable. Please try again.',
      );
    }
  }
}
