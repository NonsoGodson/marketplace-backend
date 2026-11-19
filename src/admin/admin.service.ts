import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { SuspendUserDto } from './dto/suspend-user.dto';
import { OrdersService } from '../orders/orders.service';
import { BookingsService } from '../bookings/bookings.service';

@Injectable()
export class AdminService {
  constructor(
    private prisma: PrismaService,
    private ordersService: OrdersService,
    private bookingsService: BookingsService,
  ) {}

  // --- Analytics ---
  // Numbers a Support Admin can also read (they're operational, not
  // financial-controls-restricted) — role gating between ADMIN and
  // SUPPORT_ADMIN happens at the controller level per-route, not here.
  async getAnalyticsSummary(sinceDays = 30) {
    const since = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000);

    const [
      totalUsers,
      newRegistrations,
      activeSellers,
      pendingSellerApplications,
      publishedProducts,
      publishedServices,
      totalOrders,
      totalBookings,
      orderAgg,
      bookingAgg,
      openReportsCount,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { createdAt: { gte: since } } }),
      this.prisma.store.count({ where: { status: 'ACTIVE' } }),
      this.prisma.store.count({ where: { verificationStatus: 'PENDING_REVIEW' } }),
      this.prisma.product.count({ where: { status: 'PUBLISHED' } }),
      this.prisma.service.count({ where: { status: 'PUBLISHED' } }),
      this.prisma.order.count(),
      this.prisma.booking.count(),
      this.prisma.sellerOrder.aggregate({
        where: { status: { not: 'CANCELLED' } },
        _sum: { subtotal: true, commissionAmount: true, payoutAmount: true },
      }),
      this.prisma.booking.aggregate({
        where: { status: { not: 'CANCELLED' } },
        _sum: { priceSnapshot: true, commissionAmount: true, payoutAmount: true },
      }),
      this.prisma.report.count({ where: { status: { in: ['OPEN', 'UNDER_REVIEW'] } } }),
    ]);

    const [refundedOrders, refundedBookings, openDisputes] = await Promise.all([
      this.prisma.payment.count({ where: { status: { in: ['REFUNDED', 'PARTIALLY_REFUNDED'] } } }),
      this.prisma.bookingPayment.count({ where: { status: { in: ['REFUNDED', 'PARTIALLY_REFUNDED'] } } }),
      this.prisma.dispute.count({ where: { status: { in: ['OPEN', 'UNDER_REVIEW'] } } }),
    ]);

    const grossTransactionValue =
      Number(orderAgg._sum.subtotal ?? 0) + Number(bookingAgg._sum.priceSnapshot ?? 0);
    const platformRevenue =
      Number(orderAgg._sum.commissionAmount ?? 0) + Number(bookingAgg._sum.commissionAmount ?? 0);
    const sellerPayouts =
      Number(orderAgg._sum.payoutAmount ?? 0) + Number(bookingAgg._sum.payoutAmount ?? 0);

    return {
      users: { total: totalUsers, newInPeriod: newRegistrations, periodDays: sinceDays },
      sellers: { active: activeSellers, pendingApplications: pendingSellerApplications },
      listings: { publishedProducts, publishedServices },
      transactions: { totalOrders, totalBookings, grossTransactionValue, platformRevenue, sellerPayouts },
      trustAndSafety: {
        openReports: openReportsCount,
        openDisputes,
        refundedOrders,
        refundedBookings,
      },
    };
  }

  // --- Users ---
  async listUsers(params: { role?: string; status?: string; q?: string }) {
    return this.prisma.user.findMany({
      where: {
        role: params.role as any,
        status: params.status as any,
        OR: params.q
          ? [
              { email: { contains: params.q, mode: 'insensitive' } },
              { firstName: { contains: params.q, mode: 'insensitive' } },
              { lastName: { contains: params.q, mode: 'insensitive' } },
            ]
          : undefined,
      },
      select: {
        id: true, email: true, firstName: true, lastName: true, role: true, status: true, createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async suspendUser(adminId: string, userId: string, dto: SuspendUserDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    return this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { status: 'SUSPENDED' } }),
      this.prisma.refreshToken.updateMany({ where: { userId }, data: { revoked: true } }), // kill active sessions
      this.prisma.auditLog.create({
        data: { userId: adminId, action: 'user.suspend', metadata: { targetUserId: userId, reason: dto.reason } },
      }),
    ]);
  }

  async reactivateUser(adminId: string, userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    return this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { status: 'ACTIVE' } }),
      this.prisma.auditLog.create({
        data: { userId: adminId, action: 'user.reactivate', metadata: { targetUserId: userId } },
      }),
    ]);
  }

  // --- Cross-cutting listing views (unrestricted by status, unlike the public search endpoints) ---
  async listAllProducts(params: { status?: string; storeId?: string }) {
    return this.prisma.product.findMany({
      where: { status: params.status as any, storeId: params.storeId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { store: { select: { businessName: true } } },
    });
  }

  async listAllServices(params: { status?: string; storeId?: string }) {
    return this.prisma.service.findMany({
      where: { status: params.status as any, storeId: params.storeId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { store: { select: { businessName: true } } },
    });
  }

  async listAllOrders(params: { status?: string }) {
    return this.prisma.order.findMany({
      where: { status: params.status as any },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { sellerOrders: { select: { storeId: true, status: true, subtotal: true } } },
    });
  }

  async listAllBookings(params: { status?: string }) {
    return this.prisma.booking.findMany({
      where: { status: params.status as any },
      orderBy: { scheduledStart: 'desc' },
      take: 100,
      include: { service: { select: { title: true } } },
    });
  }

  async listAllReviews(params: { status?: string }) {
    return this.prisma.review.findMany({
      where: { status: params.status as any },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  // --- Direct refunds (no dispute required — e.g. a seller-acknowledged
  // mistake an admin just wants to resolve immediately) ---
  async refundOrder(orderId: string, amount?: number) {
    return this.ordersService.refundOrder(orderId, amount);
  }

  async refundBooking(bookingId: string, amount?: number) {
    return this.bookingsService.refundBooking(bookingId, amount);
  }
}
