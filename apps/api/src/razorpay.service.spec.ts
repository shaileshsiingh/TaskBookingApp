import { ServiceUnavailableException } from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { RazorpayService } from './razorpay.service.js';

describe('RazorpayService', () => {
  let service: RazorpayService;
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_abc123');
    vi.stubEnv('RAZORPAY_KEY_SECRET', 'test-secret');
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    service = new RazorpayService();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('creates an order using the configured key pair', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ id: 'order_abc', amount: 50000, currency: 'INR' }),
        { status: 200 },
      ),
    );

    const order = await service.createOrder(50000, 'order-123');

    expect(order).toEqual({ id: 'order_abc', amount: 50000, currency: 'INR' });
    const [requestUrl, requestInit] = fetchMock.mock.calls[0];
    expect(requestUrl).toBe('https://api.razorpay.com/v1/orders');
    expect(requestInit?.headers).toMatchObject({
      Authorization: `Basic ${Buffer.from('rzp_test_abc123:test-secret').toString('base64')}`,
    });
    const body = JSON.parse(requestInit?.body as string);
    expect(body).toMatchObject({ amount: 50000, currency: 'INR', receipt: 'order-123' });
  });

  it('throws when Razorpay rejects the order request', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { description: 'bad request' } }), { status: 400 }),
    );

    await expect(service.createOrder(50000, 'order-123')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('reports missing configuration instead of pretending to charge', async () => {
    vi.stubEnv('RAZORPAY_KEY_ID', '');

    await expect(service.createOrder(50000, 'order-123')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('verifies a correctly signed payment', () => {
    const signature = createHmac('sha256', 'test-secret')
      .update('order_abc|pay_xyz')
      .digest('hex');

    expect(service.verifyPaymentSignature('order_abc', 'pay_xyz', signature)).toBe(true);
  });

  it('rejects a tampered or incorrect signature', () => {
    expect(service.verifyPaymentSignature('order_abc', 'pay_xyz', 'not-the-real-signature')).toBe(
      false,
    );
  });
});
