import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { CreateReportDto } from './dto/create-report.dto';
import { ResolveReportDto } from './dto/resolve-report.dto';
import { CreateDisputeDto } from './dto/create-dispute.dto';
import { ResolveDisputeDto } from './dto/resolve-dispute.dto';
import { OrdersService } from '../orders/orders.service';
import { BookingsService } from '../bookings/bookings.service';

@Injectable()
export class TrustSafetyService {
  constructor(
    private prisma: PrismaService,
    private ordersService: OrdersService,
    private bookingsService: BookingsService,
  ) {}

  // --- Reports ---

  private assertSingleReportTarget(dto: CreateReportDto) {
    const targets = [dto.productId, dto.serviceId, dto.reviewId, dto.targetUserId].filter(Boolean);
    if (targets.length !== 1) {
      throw new BadRequestException('Provide exactly one of productId, serviceId, reviewId, or targetUserId');
    }
  }

  async fileReport(reporterId: string, dto: CreateReportDto) {
    this.assertSingleReportTarget(dto);
    return this.prisma.report.create({
      data: {
        reporterId,
        targetType: dto.targetType,
        productId: dto.productId,
        serviceId: dto.serviceId,
        reviewId: dto.reviewId,
        targetUserId: dto.targetUserId,
        reason: dto.reason,
        details: dto.details,
      },
    });
  }

  async listReportsForAdmin(status?: string) {
    return this.prisma.report.findMany({
      where: { status: status as any },
      orderBy: { createdAt: 'asc' }, // oldest-first — a review queue, not a feed
    });
  }

  async resolveReport(adminId: string, reportId: string, dto: ResolveReportDto) {
    const report = await this.prisma.report.findUnique({ where: { id: reportId } });
    if (!report) throw new NotFoundException('Report not found');
    return this.prisma.$transaction([
      this.prisma.report.update({
        where: { id: reportId },
        data: {
          status: dto.status,
          resolutionNotes: dto.resolutionNotes,
          resolvedById: adminId,
          resolvedAt: new Date(),
        },
      }),
      this.prisma.auditLog.create({
        data: { userId: adminId, action: 'report.resolve', metadata: { reportId, status: dto.status } },
      }),
    ]);
  }

  // --- Disputes ---

  async fileDispute(userId: string, dto: CreateDisputeDto) {
    const targets = [dto.orderId, dto.bookingId].filter(Boolean);
    if (targets.length !== 1) {
      throw new BadRequestException('Provide exactly one of orderId or bookingId');
    }

    if (dto.orderId) {
      const order = await this.prisma.order.findUnique({ where: { id: dto.orderId } });
      if (!order || order.buyerId !== userId) throw new ForbiddenException('Not your order');
    } else {
      const booking = await this.prisma.booking.findUnique({ where: { id: dto.bookingId } });
      if (!booking || booking.buyerId !== userId) throw new ForbiddenException('Not your booking');
    }

    return this.prisma.dispute.create({
      data: {
        raisedById: userId,
        orderId: dto.orderId,
        bookingId: dto.bookingId,
        reason: dto.reason,
        description: dto.description,
      },
    });
  }

  async listMyDisputes(userId: string) {
    return this.prisma.dispute.findMany({ where: { raisedById: userId }, orderBy: { createdAt: 'desc' } });
  }

  async listDisputesForAdmin(status?: string) {
    return this.prisma.dispute.findMany({
      where: { status: status as any },
      orderBy: { createdAt: 'asc' },
    });
  }

  // The one place a refund actually gets triggered from dispute resolution —
  // admins can also refund directly (see AdminController) without a dispute
  // on file, e.g. for a straightforward seller-acknowledged mistake.
  async resolveDispute(adminId: string, disputeId: string, dto: ResolveDisputeDto) {
    const dispute = await this.prisma.dispute.findUnique({ where: { id: disputeId } });
    if (!dispute) throw new NotFoundException('Dispute not found');
    if (dispute.status !== 'OPEN' && dispute.status !== 'UNDER_REVIEW') {
      throw new BadRequestException('Dispute is already resolved or closed');
    }

    if (dto.status === 'RESOLVED_BUYER') {
      if (dispute.orderId) {
        await this.ordersService.refundOrder(dispute.orderId, dto.refundAmount);
      } else if (dispute.bookingId) {
        await this.bookingsService.refundBooking(dispute.bookingId, dto.refundAmount);
      }
    }

    return this.prisma.$transaction([
      this.prisma.dispute.update({
        where: { id: disputeId },
        data: {
          status: dto.status,
          resolutionNotes: dto.resolutionNotes,
          refundAmount: dto.status === 'RESOLVED_BUYER' ? dto.refundAmount : undefined,
          resolvedById: adminId,
          resolvedAt: new Date(),
        },
      }),
      this.prisma.auditLog.create({
        data: { userId: adminId, action: 'dispute.resolve', metadata: { disputeId, status: dto.status } },
      }),
    ]);
  }
}
