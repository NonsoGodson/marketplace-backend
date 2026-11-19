import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PayoutProvider } from '@prisma/client';

export class RejectOnboardingDto {
  @IsString()
  @MaxLength(500)
  reason: string;
}

export class RegisterPayoutAccountDto {
  @IsEnum(PayoutProvider)
  provider: PayoutProvider;

  // The opaque account/token id returned by the provider's own onboarding
  // flow (e.g. a Stripe Connect account id) — never a raw bank account number.
  @IsString()
  externalAccountId: string;
}
