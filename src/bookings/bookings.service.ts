import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { PAYMENT_PROVIDER, PaymentProvider } from '../payments/payment-provider.interface';
import { PLATFORM_COMMISSION_RATE } from '../common/constants/commission';
import { CreateBookingDto } from './dto/create-booking.dto';
import { UpdateBookingStatusDto } from './dto/update-booking-status.dto';
import { FraudCheckService } from '../fraud/fraud-check.service';
import { toMinorUnits } from '../payments/money';

@Injectable()
export class BookingsService {
  constructor(
    private prisma: PrismaService,
    @Inject(PAYMENT_PROVIDER) private paymentProvider: PaymentProvider,
    private fraudCheckService: FraudCheckService,
  ) {}

  private toMinutes(hhmm: string): number {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  }

  private async assertWithinAvailability(serviceId: string, start: Date, end: Date) {
    const windows = await this.prisma.serviceAvailability.findMany({ where: { serviceId } });
    if (windows.length === 0) return; // no availability configured yet = not restricted (documented gap, see README)

    const dayOfWeek = start.getDay();
    const startMin = start.getHours() * 60 + start.getMinutes();
    const endMin = startMin + (end.getTime() - start.getTime()) / 60000;

    const fits = windows.some(
      (w) =>
        w.dayOfWeek === dayOfWeek &&
        startMin >= this.toMinutes(w.startTime) &&
        endMin <= this.toMinutes(w.endTime),
    );
    if (!fits) throw new BadRequestException('Requested time is outside the seller\'s available hours');
  }

  private async assertNoOverlap(storeId: string, start: Date, end: Date) {
    // Seller-wide check: a conflict on ANY of the seller's services blocks
    // this slot, not just the same service — this is the fix for the
    // cross-service double-booking gap flagged in the Services & Bookings step.
    const conflict = await this.prisma.booking.findFirst({
      where: {
        storeId,
        status: { in: ['PENDING', 'CONFIRMED'] },
        scheduledStart: { lt: end },
        scheduledEnd: { gt: start },
      },
    });
    if (conflict) throw new BadRequestException('That time slot is no longer available');
  }

  async create(userId: string, dto: CreateBookingDto) {
    const service = await this.prisma.service.findUnique({ where: { id: dto.serviceId }, include: { store: true } });
    if (!service || service.status !== 'PUBLISHED') throw new NotFoundException('Service not available');

    const start = new Date(dto.scheduledStart);
    if (start.getTime() < Date.now()) throw new BadRequestException('Cannot book a time in the past');
    const end = new Date(start.getTime() + service.durationMinutes * 60000);

    await this.assertWithinAvailability(service.id, start, end);
    await this.assertNoOverlap(service.storeId, start, end);

    const price =
      service.pricingModel === 'HOURLY'
        ? Number(service.price) * (service.durationMinutes / 60)
        : Number(service.price);
    const commissionAmount = Math.round(price * PLATFORM_COMMISSION_RATE * 100) / 100;
    const payoutAmount = price - commissionAmount;

    const booking = await this.prisma.booking.create({
      data: {
        serviceId: service.id,
        buyerId: userId,
        storeId: service.storeId,
        scheduledStart: start,
        scheduledEnd: end,
        priceSnapshot: price,
        commissionAmount,
        payoutAmount,
        customerNotes: dto.customerNotes,
      },
    });

    const buyer = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } });

    let initialized;
    try {
      initialized = await this.paymentProvider.initializePayment({
        reference: booking.id,
        customerEmail: buyer!.email,
        amount: price,
        currency: service.currency,
        metadata: { kind: 'booking', bookingId: booking.id },
      });
    } catch (err) {
      // No payment could be started, so release the time slot straight away
      // (CANCELLED bookings don't count towards the overlap check).
      await this.prisma.booking.update({ where: { id: booking.id }, data: { status: 'CANCELLED' } });
      if (err instanceof ServiceUnavailableException) throw err;
      throw new ServiceUnavailableException('We could not start the payment. Please try again.');
    }

    const payment = await this.prisma.bookingPayment.create({
      data: {
        bookingId: booking.id,
        provider: this.paymentProvider.name,
        externalPaymentId: initialized.reference,
        amount: price,
        currency: service.currency,
      },
    });

    const fraudResult = await this.fraudCheckService.evaluate({ userId, amount: price, context: 'booking' });
    if (fraudResult.flagged) {
      await this.prisma.auditLog.create({
        data: { userId, action: 'fraud.flagged', metadata: { bookingId: booking.id, reason: fraudResult.reason } },
      });
    }

    return { booking, authorizationUrl: initialized.authorizationUrl, paymentId: payment.id };
  }

  // Called by Trust & Safety (dispute resolution) or an admin directly.
  async refundBooking(bookingId: string, amount?: number) {
    const booking = await this.prisma.booking.findUnique({ where: { id: bookingId }, include: { payment: true } });
    if (!booking || !booking.payment) throw new NotFoundException('Booking or payment not found');
    if (booking.payment.status !== 'SUCCEEDED' && booking.payment.status !== 'PARTIALLY_REFUNDED') {
      throw new BadRequestException('Only a successfully paid booking can be refunded');
    }

    await this.paymentProvider.refund({ reference: booking.payment.externalPaymentId, amount });

    const isFull = amount === undefined || amount >= Number(booking.payment.amount);
    await this.prisma.$transaction([
      this.prisma.bookingPayment.update({
        where: { id: booking.payment.id },
        data: { status: isFull ? 'REFUNDED' : 'PARTIALLY_REFUNDED' },
      }),
      this.prisma.booking.update({ where: { id: bookingId }, data: { status: isFull ? 'CANCELLED' : booking.status } }),
    ]);

    return { refunded: true, full: isFull };
  }

  async findMineForBuyer(userId: string) {
    return this.prisma.booking.findMany({
      where: { buyerId: userId },
      orderBy: { scheduledStart: 'desc' },
      include: { service: { select: { title: true } }, payment: true },
    });
  }

  async findMineForSeller(userId: string) {
    const store = await this.prisma.store.findUnique({ where: { ownerId: userId } });
    if (!store) return [];
    return this.prisma.booking.findMany({
      where: { storeId: store.id },
      orderBy: { scheduledStart: 'asc' },
      include: { service: { select: { title: true } }, buyer: { select: { firstName: true, lastName: true, email: true } } },
    });
  }

  async updateStatus(userId: string, bookingId: string, dto: UpdateBookingStatusDto) {
    const booking = await this.prisma.booking.findUnique({ where: { id: bookingId }, include: { service: { include: { store: true } } } });
    if (!booking) throw new NotFoundException('Booking not found');

    const isSeller = booking.service.store.ownerId === userId;
    const isBuyer = booking.buyerId === userId;
    if (!isSeller && !isBuyer) throw new ForbiddenException('Not your booking');

    // Buyers may only cancel; sellers can confirm, complete, or cancel.
    if (isBuyer && !isSeller && dto.status !== 'CANCELLED') {
      throw new ForbiddenException('Buyers can only cancel a booking');
    }

    return this.prisma.booking.update({ where: { id: bookingId }, data: { status: dto.status } });
  }

  // Applies a payment outcome reported by the provider. Returns null if the
  // reference isn't a booking payment (the caller then tries orders).
  // Idempotent and amount-checked, same reasoning as OrdersService.
  async handlePaymentResult(
    externalPaymentId: string,
    succeeded: boolean,
    paid?: { amountMinor: number; currency: string },
  ) {
    const payment = await this.prisma.bookingPayment.findFirst({ where: { externalPaymentId } });
    if (!payment) return null;
    if (payment.status !== 'PENDING') return { received: true, ignored: true };

    if (succeeded) {
      const expectedMinor = toMinorUnits(payment.amount, payment.currency);
      if (paid && (paid.amountMinor !== expectedMinor || paid.currency.toUpperCase() !== payment.currency.toUpperCase())) {
        await this.prisma.auditLog.create({
          data: { action: 'payment.amount_mismatch', metadata: { bookingPaymentId: payment.id, expectedMinor, paid } },
        });
        return { received: true, ignored: true };
      }
      await this.prisma.$transaction([
        this.prisma.bookingPayment.update({ where: { id: payment.id }, data: { status: 'SUCCEEDED' } }),
        this.prisma.booking.update({ where: { id: payment.bookingId }, data: { status: 'CONFIRMED' } }),
      ]);
    } else {
      await this.prisma.$transaction([
        this.prisma.bookingPayment.update({ where: { id: payment.id }, data: { status: 'FAILED' } }),
        this.prisma.booking.update({ where: { id: payment.bookingId }, data: { status: 'CANCELLED' } }),
      ]);
    }
    return { received: true };
  }

  // Buyer-return counterpart to the webhook — see OrdersService.verifyAndApply.
  async verifyAndApply(reference: string, userId: string) {
    const payment = await this.prisma.bookingPayment.findFirst({
      where: { externalPaymentId: reference },
      include: { booking: true },
    });
    if (!payment) return null;
    if (payment.booking.buyerId !== userId) throw new ForbiddenException('Not your payment');

    if (payment.status === 'PENDING') {
      const result = await this.paymentProvider.verifyPayment(reference);
      if (result.status === 'success') {
        await this.handlePaymentResult(reference, true, { amountMinor: result.amountMinor, currency: result.currency });
      }
    }

    const fresh = await this.prisma.booking.findUnique({ where: { id: payment.bookingId } });
    return { kind: 'booking' as const, id: payment.bookingId, status: fresh!.status };
  }
}
