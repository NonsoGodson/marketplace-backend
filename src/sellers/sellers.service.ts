import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { StoresService } from '../stores/stores.service';
import { SubmitOnboardingDto } from './dto/submit-onboarding.dto';
import { RejectOnboardingDto, RegisterPayoutAccountDto } from './dto/review-onboarding.dto';
import { Role } from '../common/enums/role.enum';

@Injectable()
export class SellersService {
  constructor(private prisma: PrismaService, private storesService: StoresService) {}

  private slugify(text: string): string {
    return text
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
  }

  async getMyStore(userId: string) {
    const store = await this.storesService.findByOwnerId(userId);
    if (!store) throw new NotFoundException('You have not started seller onboarding yet');
    return this.prisma.store.findUnique({
      where: { id: store.id },
      include: { payoutAccount: { select: { provider: true, status: true } } }, // never expose externalAccountId broadly
    });
  }

  // A user can submit (or re-submit after a rejection) their business profile
  // for review. Re-provisions a store row from the Products stub if this is
  // genuinely their first submission.
  async submit(userId: string, dto: SubmitOnboardingDto) {
    let store = await this.storesService.findByOwnerId(userId);

    if (store && store.verificationStatus === 'PENDING_REVIEW') {
      throw new ConflictException('Your onboarding application is already pending review');
    }
    if (store && store.verificationStatus === 'APPROVED') {
      throw new ConflictException('This store is already verified');
    }

    const slug = store?.slug ?? `${this.slugify(dto.businessName)}-${userId.slice(0, 8)}`;

    const data = {
      businessName: dto.businessName,
      description: dto.description,
      contactEmail: dto.contactEmail,
      contactPhone: dto.contactPhone,
      country: dto.country,
      logoUrl: dto.logoUrl,
      offersServices: dto.offersServices ?? false,
      verificationStatus: 'PENDING_REVIEW' as const,
      submittedAt: new Date(),
    };

    if (store) {
      return this.prisma.store.update({ where: { id: store.id }, data });
    }
    return this.prisma.store.create({ data: { ownerId: userId, slug, status: 'PENDING', ...data } });
  }

  async listPendingForAdmin() {
    return this.prisma.store.findMany({
      where: { verificationStatus: 'PENDING_REVIEW' },
      orderBy: { submittedAt: 'asc' },
    });
  }

  // Approving flips the store ACTIVE (the gate Products checks before
  // publishing) and promotes the owner's role so they can act as a seller
  // without a second account: BUYER -> BUYER_SELLER, anything else untouched.
  async approve(storeId: string, adminId: string) {
    const store = await this.prisma.store.findUnique({ where: { id: storeId } });
    if (!store) throw new NotFoundException('Store not found');
    if (store.verificationStatus !== 'PENDING_REVIEW') {
      throw new BadRequestException('Store is not awaiting review');
    }

    const [updatedStore] = await this.prisma.$transaction([
      this.prisma.store.update({
        where: { id: storeId },
        data: {
          status: 'ACTIVE',
          verificationStatus: 'APPROVED',
          reviewedAt: new Date(),
          reviewedById: adminId,
          verificationNotes: null,
        },
      }),
      this.prisma.user.updateMany({
        where: { id: store.ownerId, role: Role.BUYER },
        data: { role: Role.BUYER_SELLER },
      }),
      this.prisma.auditLog.create({
        data: { userId: adminId, action: 'seller.approve', metadata: { storeId } },
      }),
    ]);

    return updatedStore;
  }

  async reject(storeId: string, adminId: string, dto: RejectOnboardingDto) {
    const store = await this.prisma.store.findUnique({ where: { id: storeId } });
    if (!store) throw new NotFoundException('Store not found');
    if (store.verificationStatus !== 'PENDING_REVIEW') {
      throw new BadRequestException('Store is not awaiting review');
    }

    const [updatedStore] = await this.prisma.$transaction([
      this.prisma.store.update({
        where: { id: storeId },
        data: {
          verificationStatus: 'REJECTED',
          verificationNotes: dto.reason,
          reviewedAt: new Date(),
          reviewedById: adminId,
        },
      }),
      this.prisma.auditLog.create({
        data: { userId: adminId, action: 'seller.reject', metadata: { storeId, reason: dto.reason } },
      }),
    ]);

    return updatedStore;
  }

  async updateProfile(userId: string, dto: Partial<SubmitOnboardingDto>) {
    const store = await this.storesService.findByOwnerId(userId);
    if (!store) throw new NotFoundException('You have not started seller onboarding yet');
    return this.prisma.store.update({ where: { id: store.id }, data: dto });
  }

  async registerPayoutAccount(userId: string, dto: RegisterPayoutAccountDto) {
    const store = await this.storesService.findByOwnerId(userId);
    if (!store) throw new NotFoundException('You have not started seller onboarding yet');

    return this.prisma.payoutAccount.upsert({
      where: { storeId: store.id },
      create: { storeId: store.id, provider: dto.provider, externalAccountId: dto.externalAccountId },
      update: { provider: dto.provider, externalAccountId: dto.externalAccountId, status: 'PENDING' },
    });
  }

  // --- Dashboard (Step 7) ---

  async getDashboardSummary(userId: string) {
    const store = await this.storesService.findByOwnerId(userId);
    if (!store) throw new NotFoundException('You have not started seller onboarding yet');

    const [
      totalProducts,
      publishedProducts,
      totalServices,
      publishedServices,
      sellerOrders,
      bookings,
    ] = await Promise.all([
      this.prisma.product.count({ where: { storeId: store.id } }),
      this.prisma.product.count({ where: { storeId: store.id, status: 'PUBLISHED' } }),
      this.prisma.service.count({ where: { storeId: store.id } }),
      this.prisma.service.count({ where: { storeId: store.id, status: 'PUBLISHED' } }),
      this.prisma.sellerOrder.findMany({
        where: { storeId: store.id },
        orderBy: { createdAt: 'desc' },
        include: { order: { select: { id: true, createdAt: true, status: true } } },
      }),
      this.prisma.booking.findMany({
        where: { storeId: store.id },
        orderBy: { scheduledStart: 'desc' },
        include: { service: { select: { title: true } } },
      }),
    ]);

    const sum = (arr: { payoutAmount: any }[]) => arr.reduce((acc, x) => acc + Number(x.payoutAmount), 0);

    // "Available" = fully completed and nothing left to dispute; "pending" =
    // money is committed (paid) but fulfilment isn't finished yet. Actual
    // payout scheduling/transfer is a Payments-layer concern, not modeled here.
    const orderEarningsAvailable = sum(sellerOrders.filter((o) => o.status === 'DELIVERED'));
    const orderEarningsPending = sum(
      sellerOrders.filter((o) => ['PENDING', 'CONFIRMED', 'SHIPPED'].includes(o.status)),
    );
    const bookingEarningsAvailable = sum(bookings.filter((b) => b.status === 'COMPLETED'));
    const bookingEarningsPending = sum(bookings.filter((b) => b.status === 'CONFIRMED'));

    return {
      store: { id: store.id, businessName: store.businessName, status: store.status },
      catalog: { totalProducts, publishedProducts, totalServices, publishedServices },
      orders: {
        total: sellerOrders.length,
        recent: sellerOrders.slice(0, 5),
      },
      bookings: {
        total: bookings.length,
        upcoming: bookings.filter((b) => b.status === 'CONFIRMED' && b.scheduledStart > new Date()).slice(0, 5),
      },
      earnings: {
        // Multiple currencies possible across listings — a true multi-currency
        // rollup needs an FX layer; out of scope for MVP, noted in README.
        available: orderEarningsAvailable + bookingEarningsAvailable,
        pending: orderEarningsPending + bookingEarningsPending,
      },
    };
  }

  // Seller-wide calendar — the fix for the cross-service double-booking gap
  // noted in the Services & Bookings step: this shows every booking across
  // every service the seller offers, not just one service at a time.
  async getDashboardCalendar(userId: string, from?: string, to?: string) {
    const store = await this.storesService.findByOwnerId(userId);
    if (!store) throw new NotFoundException('You have not started seller onboarding yet');

    return this.prisma.booking.findMany({
      where: {
        storeId: store.id,
        status: { in: ['PENDING', 'CONFIRMED'] },
        scheduledStart: {
          gte: from ? new Date(from) : undefined,
          lte: to ? new Date(to) : undefined,
        },
      },
      orderBy: { scheduledStart: 'asc' },
      include: { service: { select: { title: true, durationMinutes: true } } },
    });
  }
}
