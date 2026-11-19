import { Injectable } from '@nestjs/common';

export interface FraudCheckInput {
  userId: string;
  amount: number;
  context: 'checkout' | 'booking';
}

export interface FraudCheckResult {
  flagged: boolean;
  reason?: string;
}

/**
 * Deliberately a no-op today — this is a hook, not a fraud engine. Real
 * rules (velocity checks, new-account + high-value order, mismatched
 * billing/shipping geography, etc.) or a third-party service (e.g. Stripe
 * Radar, Sift) plug in here later by editing only this class. Every caller
 * already goes through this interface, so nothing else needs to change when
 * real logic is added.
 */
@Injectable()
export class FraudCheckService {
  async evaluate(input: FraudCheckInput): Promise<FraudCheckResult> {
    return { flagged: false };
  }
}
