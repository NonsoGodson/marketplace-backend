import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';

/**
 * STUB — Seller Onboarding (next step) replaces getOrCreateForOwner with a
 * proper onboarding flow (business info, verification, payout setup) before
 * a store is activated. This exists now only so Products has something to
 * attach to and isn't blocked waiting on that step.
 */
@Injectable()
export class StoresService {
  constructor(private prisma: PrismaService) {}

  findByOwnerId(ownerId: string) {
    return this.prisma.store.findUnique({ where: { ownerId } });
  }

  async getOrCreateForOwner(ownerId: string, fallbackName: string) {
    const existing = await this.findByOwnerId(ownerId);
    if (existing) return existing;

    const slug = `${fallbackName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${ownerId.slice(0, 8)}`;
    return this.prisma.store.create({
      data: { ownerId, businessName: fallbackName, slug, status: 'PENDING' },
    });
  }

  // Public profile lookup — deliberately a narrow field set. Never exposes
  // contactEmail/contactPhone (only the seller and admins should see those
  // directly; messaging exists precisely so a buyer never needs a seller's
  // raw contact info) or anything from PayoutAccount.
  async findPublicBySlug(slug: string) {
    const store = await this.prisma.store.findUnique({
      where: { slug },
      select: {
        id: true,
        businessName: true,
        slug: true,
        description: true,
        logoUrl: true,
        country: true,
        status: true,
        createdAt: true,
      },
    });
    if (!store || store.status !== 'ACTIVE') return null;
    return store;
  }
}
