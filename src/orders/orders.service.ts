import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  ForbiddenException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { PAYMENT_PROVIDER, PaymentProvider } from '../payments/payment-provider.interface';
import { PLATFORM_COMMISSION_RATE } from '../common/constants/commission';
import { UpdateSellerOrderStatusDto } from './dto/update-seller-order-status.dto';
import { FraudCheckService } from '../fraud/fraud-check.service';
import { toMinorUnits } from '../payments/money';

@Injectable()
export class OrdersService {
  constructor(
    private prisma: PrismaService,
    @Inject(PAYMENT_PROVIDER) private paymentProvider: PaymentProvider,
    private fraudCheckService: FraudCheckService,
  ) {}

  // Turns the buyer's cart into: one Order, one SellerOrder per distinct
  // store in the cart, one OrderItem per line — then starts a single payment
  // for the whole cart. The buyer pays once; the per-seller SellerOrders (with
  // their commission/payout figures) record who is owed what. Actually paying
  // sellers out is a separate step that isn't built yet.
  async checkout(userId: string) {
    const cart = await this.prisma.cart.findUnique({
      where: { userId },
      include: { items: { include: { product: { include: { store: true } }, variant: true } } },
    });
    if (!cart || cart.items.length === 0) throw new BadRequestException('Cart is empty');

    // Re-validate everything at checkout time — prices/stock/status may have
    // changed since items were added.
    for (const item of cart.items) {
      if (item.product.status !== 'PUBLISHED') {
        throw new BadRequestException(`"${item.product.title}" is no longer available`);
      }
      const stock = item.variant ? item.variant.stockQuantity : item.product.stockQuantity;
      if (stock < item.quantity) {
        throw new BadRequestException(`Not enough stock for "${item.product.title}"`);
      }
    }

    const byStore = new Map<string, typeof cart.items>();
    for (const item of cart.items) {
      const storeId = item.product.storeId;
      if (!byStore.has(storeId)) byStore.set(storeId, []);
      byStore.get(storeId)!.push(item);
    }

    let totalAmount = 0;
    const sellerOrderInputs: {
      storeId: string;
      subtotal: number;
      commissionAmount: number;
      payoutAmount: number;
      items: {
        productId: string;
        variantId: string | null;
        titleSnapshot: string;
        priceSnapshot: number;
        quantity: number;
        lineTotal: number;
      }[];
    }[] = [];

    for (const [storeId, items] of byStore) {
      let subtotal = 0;
      const orderItems = items.map((item) => {
        const unitPrice = item.variant?.priceOverride
          ? Number(item.variant.priceOverride)
          : Number(item.product.price);
        const lineTotal = unitPrice * item.quantity;
        subtotal += lineTotal;
        return {
          productId: item.productId,
          variantId: item.variantId,
          titleSnapshot: item.product.title,
          priceSnapshot: unitPrice,
          quantity: item.quantity,
          lineTotal,
        };
      });
      const commissionAmount = Math.round(subtotal * PLATFORM_COMMISSION_RATE * 100) / 100;
      const payoutAmount = subtotal - commissionAmount;
      totalAmount += subtotal;
      sellerOrderInputs.push({ storeId, subtotal, commissionAmount, payoutAmount, items: orderItems });
    }

    const order = await this.prisma.$transaction(async (tx) => {
      const created = await tx.order.create({
        data: {
          buyerId: userId,
          totalAmount,
          sellerOrders: {
            create: sellerOrderInputs.map((so) => ({
              storeId: so.storeId,
              subtotal: so.subtotal,
              commissionAmount: so.commissionAmount,
              payoutAmount: so.payoutAmount,
              items: { create: so.items },
            })),
          },
        },
        include: { sellerOrders: { include: { items: true } } },
      });

      // Decrement stock now to prevent overselling while payment is pending.
      // If payment ultimately fails, the webhook handler restores it (see below).
      for (const item of cart.items) {
        if (item.variantId) {
          await tx.productVariant.update({
            where: { id: item.variantId },
            data: { stockQuantity: { decrement: item.quantity } },
          });
        } else {
          await tx.product.update({
            where: { id: item.productId },
            data: { stockQuantity: { decrement: item.quantity } },
          });
        }
      }

      await tx.cartItem.deleteMany({ where: { cartId: cart.id } });

      return created;
    });

    const buyer = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } });

    let initialized;
    try {
      initialized = await this.paymentProvider.initializePayment({
        reference: order.id,
        customerEmail: buyer!.email,
        amount: totalAmount,
        currency: 'NGN',
        metadata: { kind: 'order', orderId: order.id },
      });
    } catch (err) {
      // The order exists and stock is already decremented. If we can't even
      // start a payment, undo all of it and put the buyer's cart back, so a
      // provider outage never leaves phantom orders or locked-up inventory.
      await this.cancelAndRestock(order.id, { restoreCartForUserId: userId });
      if (err instanceof ServiceUnavailableException) throw err;
      throw new ServiceUnavailableException(
        'We could not start the payment. Your cart has been restored — please try again.',
      );
    }

    // Fraud hook — currently always passes (see FraudCheckService), but the
    // wiring is real: a flagged order is audit-logged for review rather than
    // silently allowed through. A stricter future implementation could hold
    // the order instead of just logging; not done here since blocking a
    // legitimate buyer on a false positive is its own cost worth deciding on.
    const fraudResult = await this.fraudCheckService.evaluate({ userId, amount: totalAmount, context: 'checkout' });
    if (fraudResult.flagged) {
      await this.prisma.auditLog.create({
        data: { userId, action: 'fraud.flagged', metadata: { orderId: order.id, reason: fraudResult.reason } },
      });
    }

    const payment = await this.prisma.payment.create({
      data: {
        orderId: order.id,
        provider: this.paymentProvider.name,
        externalPaymentId: initialized.reference,
        amount: totalAmount,
        currency: 'NGN',
      },
    });

    return { order, authorizationUrl: initialized.authorizationUrl, paymentId: payment.id };
  }

  // Called by Trust & Safety (dispute resolution) or an admin directly.
  // Amount omitted = full refund. Marks Payment/Order refunded but does NOT
  // auto-reverse SellerOrder.payoutAmount/commission — that ledger correction
  // is a seller-payouts-accounting concern, intentionally left for whoever
  // builds the real payout reconciliation job rather than guessed at here.
  async refundOrder(orderId: string, amount?: number) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: { payment: true } });
    if (!order || !order.payment) throw new NotFoundException('Order or payment not found');
    if (order.payment.status !== 'SUCCEEDED' && order.payment.status !== 'PARTIALLY_REFUNDED') {
      throw new BadRequestException('Only a successfully paid order can be refunded');
    }

    await this.paymentProvider.refund({ reference: order.payment.externalPaymentId, amount });

    const isFull = amount === undefined || amount >= Number(order.payment.amount);
    await this.prisma.$transaction([
      this.prisma.payment.update({
        where: { id: order.payment.id },
        data: { status: isFull ? 'REFUNDED' : 'PARTIALLY_REFUNDED' },
      }),
      this.prisma.order.update({ where: { id: orderId }, data: { status: isFull ? 'CANCELLED' : order.status } }),
    ]);

    return { refunded: true, full: isFull };
  }

  async findMineForBuyer(userId: string) {
    return this.prisma.order.findMany({
      where: { buyerId: userId },
      orderBy: { createdAt: 'desc' },
      include: { sellerOrders: { include: { items: true, store: { select: { businessName: true } } } }, payment: true },
    });
  }

  async findOneForBuyer(userId: string, orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { sellerOrders: { include: { items: true } }, payment: true },
    });
    if (!order || order.buyerId !== userId) throw new NotFoundException('Order not found');
    return order;
  }

  async findMineForSeller(userId: string) {
    const store = await this.prisma.store.findUnique({ where: { ownerId: userId } });
    if (!store) return [];
    return this.prisma.sellerOrder.findMany({
      where: { storeId: store.id },
      orderBy: { createdAt: 'desc' },
      include: { items: true, order: { select: { id: true, status: true, createdAt: true } } },
    });
  }

  async updateSellerOrderStatus(userId: string, sellerOrderId: string, dto: UpdateSellerOrderStatusDto) {
    const sellerOrder = await this.prisma.sellerOrder.findUnique({
      where: { id: sellerOrderId },
      include: { store: true },
    });
    if (!sellerOrder) throw new NotFoundException('Fulfilment order not found');
    if (sellerOrder.store.ownerId !== userId) {
      throw new ForbiddenException('You do not own this fulfilment order');
    }
    return this.prisma.sellerOrder.update({ where: { id: sellerOrderId }, data: { status: dto.status } });
  }

  // Undoes an order that will never be paid: cancels it and its fulfilments,
  // puts stock back, and (if asked) restores the buyer's cart. Safe to call
  // twice — an already-cancelled order is left alone so stock is never
  // restored more than once.
  private async cancelAndRestock(
    orderId: string,
    opts: { paymentId?: string; restoreCartForUserId?: string } = {},
  ) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { sellerOrders: { include: { items: true } } },
    });
    if (!order || order.status === 'CANCELLED') return;

    await this.prisma.$transaction(async (tx) => {
      if (opts.paymentId) {
        await tx.payment.update({ where: { id: opts.paymentId }, data: { status: 'FAILED' } });
      }
      await tx.order.update({ where: { id: orderId }, data: { status: 'CANCELLED' } });
      for (const so of order.sellerOrders) {
        await tx.sellerOrder.update({ where: { id: so.id }, data: { status: 'CANCELLED' } });
        for (const item of so.items) {
          if (item.variantId) {
            await tx.productVariant.update({
              where: { id: item.variantId },
              data: { stockQuantity: { increment: item.quantity } },
            });
          } else {
            await tx.product.update({
              where: { id: item.productId },
              data: { stockQuantity: { increment: item.quantity } },
            });
          }
        }
      }
      if (opts.restoreCartForUserId) {
        const cart = await tx.cart.upsert({
          where: { userId: opts.restoreCartForUserId },
          create: { userId: opts.restoreCartForUserId },
          update: {},
        });
        await tx.cartItem.createMany({
          data: order.sellerOrders.flatMap((so) =>
            so.items.map((i) => ({
              cartId: cart.id,
              productId: i.productId,
              variantId: i.variantId,
              quantity: i.quantity,
            })),
          ),
          skipDuplicates: true,
        });
      }
    });
  }

  // Applies a payment outcome reported by the provider. Returns null if the
  // reference isn't an order payment at all (the caller then tries bookings).
  // Idempotent: providers retry webhooks, and the buyer's return visit can
  // race the webhook, so anything already settled is ignored.
  async handlePaymentResult(
    externalPaymentId: string,
    succeeded: boolean,
    paid?: { amountMinor: number; currency: string },
  ) {
    const payment = await this.prisma.payment.findFirst({ where: { externalPaymentId } });
    if (!payment) return null;
    if (payment.status !== 'PENDING') return { received: true, ignored: true };

    if (succeeded) {
      // Never mark an order paid on an amount or currency we didn't ask for —
      // guards against an underpayment being reported as success.
      const expectedMinor = toMinorUnits(payment.amount, payment.currency);
      if (paid && (paid.amountMinor !== expectedMinor || paid.currency.toUpperCase() !== payment.currency.toUpperCase())) {
        await this.prisma.auditLog.create({
          data: {
            action: 'payment.amount_mismatch',
            metadata: { paymentId: payment.id, expectedMinor, paid },
          },
        });
        return { received: true, ignored: true };
      }
      await this.prisma.$transaction([
        this.prisma.payment.update({ where: { id: payment.id }, data: { status: 'SUCCEEDED' } }),
        this.prisma.order.update({ where: { id: payment.orderId }, data: { status: 'PAID' } }),
      ]);
    } else {
      await this.cancelAndRestock(payment.orderId, { paymentId: payment.id });
    }
    return { received: true };
  }

  // Called when the buyer returns from the provider's checkout page: asks the
  // provider directly what happened instead of waiting on a webhook, so the
  // order updates even when no public webhook URL is reachable (local dev).
  async verifyAndApply(reference: string, userId: string) {
    const payment = await this.prisma.payment.findFirst({
      where: { externalPaymentId: reference },
      include: { order: true },
    });
    if (!payment) return null;
    if (payment.order.buyerId !== userId) throw new ForbiddenException('Not your payment');

    if (payment.status === 'PENDING') {
      const result = await this.paymentProvider.verifyPayment(reference);
      // Only success is acted on. "failed" can just be one declined card on a
      // checkout page the buyer is still free to retry, so it must not cancel the order.
      if (result.status === 'success') {
        await this.handlePaymentResult(reference, true, { amountMinor: result.amountMinor, currency: result.currency });
      }
    }

    const fresh = await this.prisma.order.findUnique({ where: { id: payment.orderId } });
    return { kind: 'order' as const, id: payment.orderId, status: fresh!.status };
  }
}
