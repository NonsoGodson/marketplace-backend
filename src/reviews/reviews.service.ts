import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { CreateReviewDto } from './dto/create-review.dto';
import { UpdateReviewDto, ModerateReviewDto } from './dto/update-review.dto';
import { Role } from '../common/enums/role.enum';

@Injectable()
export class ReviewsService {
  constructor(private prisma: PrismaService) {}

  private assertSingleTarget(dto: CreateReviewDto) {
    const targets = [dto.productId, dto.serviceId, dto.storeId].filter(Boolean);
    if (targets.length !== 1) {
      throw new BadRequestException('Provide exactly one of productId, serviceId, or storeId');
    }
    const expected =
      dto.targetType === 'PRODUCT' ? dto.productId : dto.targetType === 'SERVICE' ? dto.serviceId : dto.storeId;
    if (!expected) {
      throw new BadRequestException(`targetType ${dto.targetType} requires its matching id field`);
    }
  }

  private async isVerifiedPurchase(userId: string, dto: CreateReviewDto): Promise<boolean> {
    if (dto.targetType === 'PRODUCT') {
      const count = await this.prisma.orderItem.count({
        where: {
          productId: dto.productId,
          sellerOrder: { status: 'DELIVERED', order: { buyerId: userId } },
        },
      });
      return count > 0;
    }
    if (dto.targetType === 'SERVICE') {
      const count = await this.prisma.booking.count({
        where: { serviceId: dto.serviceId, buyerId: userId, status: 'COMPLETED' },
      });
      return count > 0;
    }
    // SELLER — verified if the buyer has completed anything with that store at all.
    const [orderCount, bookingCount] = await Promise.all([
      this.prisma.sellerOrder.count({ where: { storeId: dto.storeId, status: 'DELIVERED', order: { buyerId: userId } } }),
      this.prisma.booking.count({ where: { storeId: dto.storeId, buyerId: userId, status: 'COMPLETED' } }),
    ]);
    return orderCount + bookingCount > 0;
  }

  async create(userId: string, dto: CreateReviewDto) {
    this.assertSingleTarget(dto);
    const isVerifiedPurchase = await this.isVerifiedPurchase(userId, dto);

    try {
      return await this.prisma.review.create({
        data: {
          authorId: userId,
          targetType: dto.targetType,
          productId: dto.productId,
          serviceId: dto.serviceId,
          storeId: dto.storeId,
          rating: dto.rating,
          body: dto.body,
          isVerifiedPurchase,
        },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('You have already reviewed this');
      }
      throw e;
    }
  }

  async listForTarget(params: { productId?: string; serviceId?: string; storeId?: string }) {
    const where: Prisma.ReviewWhereInput = { status: 'PUBLISHED' };
    if (params.productId) where.productId = params.productId;
    if (params.serviceId) where.serviceId = params.serviceId;
    if (params.storeId) where.storeId = params.storeId;

    const [items, aggregate] = await this.prisma.$transaction([
      this.prisma.review.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        include: { author: { select: { firstName: true, lastName: true } } },
      }),
      this.prisma.review.aggregate({ where, _avg: { rating: true }, _count: true }),
    ]);

    return { items, averageRating: aggregate._avg.rating ?? 0, totalReviews: aggregate._count };
  }

  async update(userId: string, reviewId: string, dto: UpdateReviewDto) {
    const review = await this.prisma.review.findUnique({ where: { id: reviewId } });
    if (!review) throw new NotFoundException('Review not found');
    if (review.authorId !== userId) throw new ForbiddenException('Not your review');
    return this.prisma.review.update({ where: { id: reviewId }, data: dto });
  }

  async remove(userId: string, role: Role, reviewId: string) {
    const review = await this.prisma.review.findUnique({ where: { id: reviewId } });
    if (!review) throw new NotFoundException('Review not found');
    const isAdmin = role === Role.ADMIN || role === Role.SUPPORT_ADMIN;
    if (review.authorId !== userId && !isAdmin) throw new ForbiddenException('Not your review');
    return this.prisma.review.delete({ where: { id: reviewId } });
  }

  async moderate(adminId: string, reviewId: string, dto: ModerateReviewDto) {
    const review = await this.prisma.review.findUnique({ where: { id: reviewId } });
    if (!review) throw new NotFoundException('Review not found');
    return this.prisma.$transaction([
      this.prisma.review.update({
        where: { id: reviewId },
        data: { status: 'REMOVED', moderationReason: dto.reason },
      }),
      this.prisma.auditLog.create({
        data: { userId: adminId, action: 'review.moderate', metadata: { reviewId, reason: dto.reason } },
      }),
    ]);
  }
}
