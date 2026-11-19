import {
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Post,
  Query,
  RawBodyRequest,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Request } from 'express';
import { OrdersService } from '../orders/orders.service';
import { BookingsService } from '../bookings/bookings.service';
import { PAYMENT_PROVIDER, PaymentProvider } from './payment-provider.interface';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';

@Controller('payments')
export class PaymentsController {
  constructor(
    @Inject(PAYMENT_PROVIDER) private paymentProvider: PaymentProvider,
    private ordersService: OrdersService,
    private bookingsService: BookingsService,
  ) {}

  // The provider calls this when a payment succeeds. It is the authoritative
  // signal: the signature is checked over the exact raw bytes before anything
  // is trusted. Not throttled — providers legitimately retry in bursts — and
  // it always answers 200 for events we don't act on, so they stop retrying.
  @SkipThrottle()
  @Post('webhook')
  @HttpCode(200)
  async handleWebhook(@Req() req: RawBodyRequest<Request>) {
    if (!req.rawBody) throw new BadRequestException('Missing request body');

    // Throws on a missing or invalid signature.
    const event = this.paymentProvider.parseWebhookEvent(req.rawBody, req.headers);
    if (!event) return { received: true };

    const paid = { amountMinor: event.amountMinor, currency: event.currency };
    // A reference belongs to either a booking or an order — bookings first
    // (the narrower table), then orders. Unknown references (e.g. another
    // product sharing the same provider account) are acknowledged and ignored.
    const result =
      (await this.bookingsService.handlePaymentResult(event.reference, true, paid)) ??
      (await this.ordersService.handlePaymentResult(event.reference, true, paid));
    return result ?? { received: true, ignored: true };
  }

  // The buyer's browser lands back on the site after paying; the frontend
  // calls this so the order/booking updates immediately even if the webhook
  // hasn't arrived yet (or can't reach a local dev machine).
  @UseGuards(JwtAuthGuard)
  @Get('verify')
  async verify(@CurrentUser() user: { id: string }, @Query('reference') reference?: string) {
    if (!reference) throw new BadRequestException('reference is required');

    const result =
      (await this.bookingsService.verifyAndApply(reference, user.id)) ??
      (await this.ordersService.verifyAndApply(reference, user.id));
    if (!result) throw new NotFoundException('Payment not found');
    return result;
  }
}
