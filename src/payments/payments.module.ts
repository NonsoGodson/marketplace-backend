import { Module } from '@nestjs/common';
import { PAYMENT_PROVIDER } from './payment-provider.interface';
import { PaystackProvider } from './paystack.provider';

@Module({
  // To switch providers: write another class implementing PaymentProvider and
  // change only this one line — nothing else in the app names a provider.
  providers: [{ provide: PAYMENT_PROVIDER, useClass: PaystackProvider }],
  exports: [PAYMENT_PROVIDER],
})
export class PaymentsModule {}
