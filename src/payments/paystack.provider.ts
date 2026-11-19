import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'crypto';
import {
  InitializedPayment,
  InitializePaymentInput,
  PaymentProvider,
  PaymentWebhookEvent,
  RefundInput,
  VerifiedPayment,
} from './payment-provider.interface';
import { toMinorUnits } from './money';

/**
 * Paystack, via its REST API (https://paystack.com/docs/api). Chosen over
 * Stripe because Stripe doesn't onboard Nigeria-registered businesses
 * directly; Paystack does, and settles in NGN.
 *
 * SCOPE: this collects payments and issues refunds. All money lands in the
 * platform's own Paystack balance — paying sellers out (Paystack subaccounts
 * / transfers) is a separate piece of work, not done here.
 *
 * Uses Node's built-in fetch (Node 18+); no SDK dependency.
 */
@Injectable()
export class PaystackProvider implements PaymentProvider {
  readonly name = 'PAYSTACK' as const;

  private readonly logger = new Logger(PaystackProvider.name);
  private readonly baseUrl = 'https://api.paystack.co';

  constructor(private config: ConfigService) {}

  private get secretKey(): string {
    const key = this.config.get<string>('PAYSTACK_SECRET_KEY');
    if (!key) {
      this.logger.error('PAYSTACK_SECRET_KEY is not set');
      // Generic message on purpose: the buyer can't fix this and shouldn't see config details.
      throw new ServiceUnavailableException('Payments are temporarily unavailable.');
    }
    return key;
  }

  // Every Paystack response is { status: boolean, message: string, data }.
  // Provider-side detail goes to our logs, not back to the buyer.
  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    // Read the key before the try block: a missing key is a configuration
    // problem and must not be reported as a network failure.
    const secretKey = this.secretKey;
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
          ...(init.headers ?? {}),
        },
      });
    } catch (err) {
      this.logger.error(`Paystack request to ${path} failed: ${(err as Error).message}`);
      throw new BadGatewayException('Could not reach the payment provider.');
    }

    const body = (await res.json().catch(() => null)) as { status?: boolean; message?: string; data?: T } | null;
    if (!res.ok || !body?.status) {
      this.logger.error(`Paystack ${path} responded ${res.status}: ${body?.message ?? 'no message'}`);
      throw new BadGatewayException('The payment provider rejected the request.');
    }
    return body.data as T;
  }

  async initializePayment(input: InitializePaymentInput): Promise<InitializedPayment> {
    const data = await this.call<{ authorization_url: string; reference: string }>('/transaction/initialize', {
      method: 'POST',
      body: JSON.stringify({
        email: input.customerEmail,
        amount: toMinorUnits(input.amount, input.currency),
        currency: input.currency,
        reference: input.reference,
        // Where Paystack sends the buyer back after they pay (or give up).
        callback_url: this.config.get<string>('PAYMENT_CALLBACK_URL'),
        metadata: input.metadata,
      }),
    });
    return { reference: data.reference, authorizationUrl: data.authorization_url };
  }

  async verifyPayment(reference: string): Promise<VerifiedPayment> {
    const data = await this.call<{ status: string; amount: number; currency: string }>(
      `/transaction/verify/${encodeURIComponent(reference)}`,
    );

    const status: VerifiedPayment['status'] =
      data.status === 'success'
        ? 'success'
        : data.status === 'failed'
        ? 'failed'
        : data.status === 'abandoned'
        ? 'abandoned'
        : ['pending', 'ongoing', 'processing', 'queued'].includes(data.status)
        ? 'pending'
        : 'unknown';

    return { status, amountMinor: data.amount, currency: data.currency };
  }

  async refund(input: RefundInput): Promise<{ success: boolean }> {
    // Paystack processes refunds asynchronously ("queued"), so success here
    // means "accepted", not "money has landed back with the buyer".
    await this.call('/refund', {
      method: 'POST',
      body: JSON.stringify({
        transaction: input.reference,
        ...(input.amount !== undefined ? { amount: toMinorUnits(input.amount) } : {}),
      }),
    });
    return { success: true };
  }

  parseWebhookEvent(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>,
  ): PaymentWebhookEvent | null {
    const signature = headers['x-paystack-signature'];
    if (typeof signature !== 'string' || !signature) {
      throw new BadRequestException('Missing webhook signature');
    }

    // Paystack signs the raw body with an HMAC-SHA512 keyed by the secret key.
    const expected = createHmac('sha512', this.secretKey).update(rawBody).digest();
    const provided = Buffer.from(signature, 'hex');
    if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
      throw new BadRequestException('Invalid webhook signature');
    }

    let event: { event?: string; data?: { reference?: string; amount?: number; currency?: string } };
    try {
      event = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new BadRequestException('Malformed webhook body');
    }

    if (event.event === 'charge.success' && event.data?.reference) {
      return {
        type: 'payment_succeeded',
        reference: event.data.reference,
        amountMinor: event.data.amount ?? 0,
        currency: event.data.currency ?? '',
      };
    }
    return null; // an event type we don't act on
  }
}
