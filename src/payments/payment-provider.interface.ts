import { PayoutProvider } from '@prisma/client';

/**
 * Every payment provider (Paystack today; Stripe Connect or others later)
 * implements this. Nothing outside src/payments/ is allowed to talk to a
 * provider's API directly — OrdersService and BookingsService only ever see
 * this interface, which is what lets a provider be swapped by changing one
 * line in PaymentsModule.
 *
 * The flow it models is the redirect-to-hosted-checkout one: we initialize a
 * payment, send the buyer to `authorizationUrl`, and learn the outcome from a
 * signed webhook (authoritative) and/or by verifying the reference when the
 * buyer returns (so it also works without a public webhook URL in dev).
 */
export interface InitializePaymentInput {
  /** Our unique id for this payment attempt. Providers reject duplicates. */
  reference: string;
  customerEmail: string;
  amount: number; // major currency unit (naira, not kobo) — the provider converts
  currency: string;
  metadata?: Record<string, unknown>;
}

export interface InitializedPayment {
  reference: string;
  /** Where to send the buyer to actually pay. */
  authorizationUrl: string;
}

export interface VerifiedPayment {
  status: 'success' | 'pending' | 'failed' | 'abandoned' | 'unknown';
  amountMinor: number; // e.g. kobo — compared against what we expected to charge
  currency: string;
}

export interface PaymentWebhookEvent {
  type: 'payment_succeeded';
  reference: string;
  amountMinor: number;
  currency: string;
}

export interface RefundInput {
  reference: string; // the reference the payment was made with
  amount?: number; // major units; omit for a full refund
}

export interface PaymentProvider {
  /** Recorded on each Payment row so we always know which provider took it. */
  readonly name: PayoutProvider;

  initializePayment(input: InitializePaymentInput): Promise<InitializedPayment>;

  /** Asks the provider what actually happened to this reference. */
  verifyPayment(reference: string): Promise<VerifiedPayment>;

  refund(input: RefundInput): Promise<{ success: boolean }>;

  /**
   * Checks the webhook's signature and returns the event we care about, or
   * null for event types we ignore. Throws if the signature is missing or
   * wrong — never trust an unsigned payload to mark an order as paid.
   */
  parseWebhookEvent(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>,
  ): PaymentWebhookEvent | null;
}

export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');
