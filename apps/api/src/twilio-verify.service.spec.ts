import { ServiceUnavailableException } from '@nestjs/common';
import { TwilioVerifyService } from './twilio-verify.service.js';

describe('TwilioVerifyService', () => {
  let service: TwilioVerifyService;
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubEnv('TWILIO_ACCOUNT_SID', 'AC-test-sid');
    vi.stubEnv('TWILIO_AUTH_TOKEN', 'test-token');
    vi.stubEnv('TWILIO_VERIFY_SERVICE_SID', 'VA-test-service');
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    service = new TwilioVerifyService();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('sends an OTP over WhatsApp using the configured Verify service', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 'pending' }), { status: 201 }),
    );

    await expect(service.sendOtp('+919876543210')).resolves.toBeUndefined();

    const [requestUrl, requestInit] = fetchMock.mock.calls[0];
    expect(requestUrl).toBe(
      'https://verify.twilio.com/v2/Services/VA-test-service/Verifications',
    );
    expect(requestInit?.method).toBe('POST');
    expect(requestInit?.headers).toMatchObject({
      Authorization: `Basic ${Buffer.from('AC-test-sid:test-token').toString('base64')}`,
    });
    const body = requestInit?.body as URLSearchParams;
    expect(body.get('To')).toBe('+919876543210');
    expect(body.get('Channel')).toBe('whatsapp');
  });

  it('returns true when Twilio Verify approves the code', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 'approved' }), { status: 200 }),
    );

    await expect(
      service.verifyOtp('+919876543210', '123456'),
    ).resolves.toBe(true);
    const [requestUrl, requestInit] = fetchMock.mock.calls[0];
    expect(requestUrl).toBe(
      'https://verify.twilio.com/v2/Services/VA-test-service/VerificationCheck',
    );
    const body = requestInit?.body as URLSearchParams;
    expect(body.get('Code')).toBe('123456');
  });

  it('returns false when Twilio Verify reports the code is still pending', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ status: 'pending' }), { status: 200 }),
    );

    await expect(
      service.verifyOtp('+919876543210', '000000'),
    ).resolves.toBe(false);
  });

  it('reports missing Twilio configuration instead of pretending to send', async () => {
    vi.stubEnv('TWILIO_ACCOUNT_SID', '');

    await expect(service.sendOtp('+919876543210')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
