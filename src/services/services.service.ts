import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { CreateServiceDto } from './dto/create-service.dto';
import { UpdateServiceDto, UpdateServiceStatusDto } from './dto/update-service.dto';
import { StoresService } from '../stores/stores.service';
import { Role } from '../common/enums/role.enum';

@Injectable()
export class ServicesService {
  constructor(private prisma: PrismaService, private storesService: StoresService) {}

  private slugify(text: string): string {
    return text
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
  }

  // Same subtree resolution Products uses: a parent category page includes
  // listings filed under its subcategories.
  private async resolveCategoryIds(categoryId: string): Promise<string[]> {
    const all = await this.prisma.category.findMany({ select: { id: true, parentId: true } });
    const ids = [categoryId];
    let frontier = [categoryId];
    while (frontier.length > 0) {
      const next = all.filter((c) => c.parentId && frontier.includes(c.parentId)).map((c) => c.id);
      ids.push(...next);
      frontier = next;
    }
    return ids;
  }

  async search(params: { categoryId?: string; storeId?: string; q?: string; locationType?: string; limit?: number; offset?: number }) {
    const where: Prisma.ServiceWhereInput = { status: 'PUBLISHED' };
    if (params.categoryId) where.categoryId = { in: await this.resolveCategoryIds(params.categoryId) };
    if (params.storeId) where.storeId = params.storeId;
    if (params.locationType) where.locationType = params.locationType as any;
    if (params.q) {
      where.OR = [
        { title: { contains: params.q, mode: 'insensitive' } },
        { description: { contains: params.q, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await this.prisma.$transaction([
      this.prisma.service.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: params.limit ?? 20,
        skip: params.offset ?? 0,
        include: {
          images: { orderBy: { sortOrder: 'asc' }, take: 1 },
          store: { select: { id: true, businessName: true, slug: true } },
          category: { select: { id: true, name: true, slug: true } },
        },
      }),
      this.prisma.service.count({ where }),
    ]);
    return { items, total };
  }

  async findBySlug(slug: string) {
    const service = await this.prisma.service.findUnique({
      where: { slug },
      include: {
        images: { orderBy: { sortOrder: 'asc' } },
        availability: true,
        store: { select: { id: true, businessName: true, slug: true, status: true } },
        category: { select: { id: true, name: true, slug: true } },
      },
    });
    if (!service || service.status !== 'PUBLISHED') throw new NotFoundException('Service not found');
    return service;
  }

  async create(userId: string, dto: CreateServiceDto) {
    const store = await this.storesService.getOrCreateForOwner(userId, `Store-${userId.slice(0, 8)}`);
    const category = await this.prisma.category.findUnique({ where: { id: dto.categoryId } });
    if (!category) throw new NotFoundException('Category not found');

    const slug = `${this.slugify(dto.title)}-${Date.now().toString(36)}`;

    return this.prisma.service.create({
      data: {
        storeId: store.id,
        categoryId: dto.categoryId,
        title: dto.title,
        slug,
        description: dto.description,
        pricingModel: dto.pricingModel,
        price: dto.price,
        currency: dto.currency ?? 'NGN',
        locationType: dto.locationType,
        location: dto.location,
        durationMinutes: dto.durationMinutes,
        requirements: dto.requirements,
        cancellationPolicy: dto.cancellationPolicy,
        images: dto.images ? { create: dto.images.map((url, i) => ({ url, sortOrder: i })) } : undefined,
        availability: dto.availability ? { create: dto.availability } : undefined,
      },
      include: { images: true, availability: true },
    });
  }

  private async findOwned(serviceId: string, userId: string, isAdmin: boolean) {
    const service = await this.prisma.service.findUnique({ where: { id: serviceId }, include: { store: true } });
    if (!service) throw new NotFoundException('Service not found');
    if (!isAdmin && service.store.ownerId !== userId) {
      throw new ForbiddenException('You do not own this service');
    }
    return service;
  }

  async update(serviceId: string, userId: string, role: Role, dto: UpdateServiceDto) {
    const isAdmin = role === Role.ADMIN || role === Role.SUPPORT_ADMIN;
    await this.findOwned(serviceId, userId, isAdmin);
    return this.prisma.service.update({ where: { id: serviceId }, data: dto as Prisma.ServiceUpdateInput });
  }

  async updateStatus(serviceId: string, userId: string, role: Role, dto: UpdateServiceStatusDto) {
    const isAdmin = role === Role.ADMIN || role === Role.SUPPORT_ADMIN;
    const service = await this.findOwned(serviceId, userId, isAdmin);
    if (dto.status === 'PUBLISHED' && service.store.status !== 'ACTIVE' && !isAdmin) {
      throw new ForbiddenException('Your store must be verified and active before publishing listings');
    }
    return this.prisma.service.update({ where: { id: serviceId }, data: { status: dto.status } });
  }

  async remove(serviceId: string, userId: string, role: Role) {
    const isAdmin = role === Role.ADMIN || role === Role.SUPPORT_ADMIN;
    await this.findOwned(serviceId, userId, isAdmin);
    return this.prisma.service.update({ where: { id: serviceId }, data: { status: 'ARCHIVED' } });
  }

  async replaceAvailability(serviceId: string, userId: string, role: Role, slots: { dayOfWeek: number; startTime: string; endTime: string }[]) {
    const isAdmin = role === Role.ADMIN || role === Role.SUPPORT_ADMIN;
    await this.findOwned(serviceId, userId, isAdmin);
    return this.prisma.$transaction([
      this.prisma.serviceAvailability.deleteMany({ where: { serviceId } }),
      this.prisma.serviceAvailability.createMany({ data: slots.map((s) => ({ ...s, serviceId })) }),
    ]);
  }

  async findMineForSeller(userId: string) {
    const store = await this.storesService.findByOwnerId(userId);
    if (!store) return [];
    return this.prisma.service.findMany({ where: { storeId: store.id }, orderBy: { createdAt: 'desc' } });
  }
}
