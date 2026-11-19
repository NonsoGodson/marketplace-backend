import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto, UpdateProductStatusDto } from './dto/update-product.dto';
import { SearchProductsDto, ProductSort } from './dto/search-products.dto';
import { StoresService } from '../stores/stores.service';
import { Role } from '../common/enums/role.enum';

@Injectable()
export class ProductsService {
  constructor(private prisma: PrismaService, private storesService: StoresService) {}

  private slugify(text: string): string {
    return text
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
  }

  // A category page should show listings from that category AND its
  // subcategories (e.g. "Electronics" should include "Phones & Computers"),
  // so we resolve the requested category to its full subtree first.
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

  async search(dto: SearchProductsDto) {
    const where: Prisma.ProductWhereInput = { status: 'PUBLISHED' };

    if (dto.categoryId) {
      where.categoryId = { in: await this.resolveCategoryIds(dto.categoryId) };
    }
    if (dto.storeId) where.storeId = dto.storeId;
    if (dto.type) where.type = dto.type;
    if (dto.q) {
      where.OR = [
        { title: { contains: dto.q, mode: 'insensitive' } },
        { description: { contains: dto.q, mode: 'insensitive' } },
        { brand: { contains: dto.q, mode: 'insensitive' } },
      ];
    }
    if (dto.minPrice !== undefined || dto.maxPrice !== undefined) {
      where.price = {};
      if (dto.minPrice !== undefined) where.price.gte = dto.minPrice;
      if (dto.maxPrice !== undefined) where.price.lte = dto.maxPrice;
    }

    const orderBy: Prisma.ProductOrderByWithRelationInput =
      dto.sort === ProductSort.PRICE_ASC
        ? { price: 'asc' }
        : dto.sort === ProductSort.PRICE_DESC
        ? { price: 'desc' }
        : dto.sort === ProductSort.POPULAR
        ? { viewCount: 'desc' }
        : { createdAt: 'desc' }; // NEWEST default

    const [items, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        orderBy,
        take: dto.limit,
        skip: dto.offset,
        include: {
          images: { orderBy: { sortOrder: 'asc' }, take: 1 },
          store: { select: { id: true, businessName: true, slug: true } },
          category: { select: { id: true, name: true, slug: true } },
        },
      }),
      this.prisma.product.count({ where }),
    ]);

    return { items, total, limit: dto.limit, offset: dto.offset };
  }

  async findBySlug(slug: string) {
    const product = await this.prisma.product.findUnique({
      where: { slug },
      include: {
        images: { orderBy: { sortOrder: 'asc' } },
        variants: true,
        store: { select: { id: true, businessName: true, slug: true, status: true } },
        category: { select: { id: true, name: true, slug: true } },
      },
    });
    if (!product || product.status !== 'PUBLISHED') {
      throw new NotFoundException('Product not found');
    }
    // Best-effort view counter — fine to not await/block the response on this.
    this.prisma.product.update({ where: { id: product.id }, data: { viewCount: { increment: 1 } } }).catch(() => {});
    return product;
  }

  async create(userId: string, dto: CreateProductDto) {
    // Temporary until Seller Onboarding: auto-provision a PENDING store for
    // first-time sellers so they aren't blocked. Onboarding will require the
    // store to reach ACTIVE before products can be PUBLISHED (see publish check below).
    const store = await this.storesService.getOrCreateForOwner(userId, `Store-${userId.slice(0, 8)}`);

    const category = await this.prisma.category.findUnique({ where: { id: dto.categoryId } });
    if (!category) throw new NotFoundException('Category not found');

    const slug = `${this.slugify(dto.title)}-${Date.now().toString(36)}`;

    return this.prisma.product.create({
      data: {
        storeId: store.id,
        categoryId: dto.categoryId,
        title: dto.title,
        slug,
        description: dto.description,
        type: dto.type,
        price: dto.price,
        discountPrice: dto.discountPrice,
        currency: dto.currency ?? 'NGN',
        sku: dto.sku,
        brand: dto.brand,
        condition: dto.condition,
        location: dto.location,
        stockQuantity: dto.stockQuantity ?? 0,
        deliveryOptions: dto.deliveryOptions as Prisma.InputJsonValue,
        images: dto.images
          ? { create: dto.images.map((img, i) => ({ ...img, sortOrder: img.sortOrder ?? i })) }
          : undefined,
        variants: dto.variants ? { create: dto.variants } : undefined,
      },
      include: { images: true, variants: true },
    });
  }

  private async findOwned(productId: string, userId: string, isAdmin: boolean) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      include: { store: true },
    });
    if (!product) throw new NotFoundException('Product not found');
    if (!isAdmin && product.store.ownerId !== userId) {
      throw new ForbiddenException('You do not own this product');
    }
    return product;
  }

  async update(productId: string, userId: string, role: Role, dto: UpdateProductDto) {
    const isAdmin = role === Role.ADMIN || role === Role.SUPPORT_ADMIN;
    await this.findOwned(productId, userId, isAdmin);
    return this.prisma.product.update({ where: { id: productId }, data: dto as Prisma.ProductUpdateInput });
  }

  async updateStatus(productId: string, userId: string, role: Role, dto: UpdateProductStatusDto) {
    const isAdmin = role === Role.ADMIN || role === Role.SUPPORT_ADMIN;
    const product = await this.findOwned(productId, userId, isAdmin);

    // A seller can't publish a listing until their store is ACTIVE — this is
    // the enforcement point Seller Onboarding's verification step plugs into.
    if (dto.status === 'PUBLISHED' && product.store.status !== 'ACTIVE' && !isAdmin) {
      throw new ForbiddenException('Your store must be verified and active before publishing listings');
    }

    return this.prisma.product.update({ where: { id: productId }, data: { status: dto.status } });
  }

  async remove(productId: string, userId: string, role: Role) {
    const isAdmin = role === Role.ADMIN || role === Role.SUPPORT_ADMIN;
    await this.findOwned(productId, userId, isAdmin);
    // Soft-delete via ARCHIVED preserves history for any existing orders
    // referencing this product; hard delete is intentionally not exposed here.
    return this.prisma.product.update({ where: { id: productId }, data: { status: 'ARCHIVED' } });
  }

  async findMineForSeller(userId: string) {
    const store = await this.storesService.findByOwnerId(userId);
    if (!store) return [];
    return this.prisma.product.findMany({
      where: { storeId: store.id },
      orderBy: { createdAt: 'desc' },
      include: { images: { take: 1, orderBy: { sortOrder: 'asc' } } },
    });
  }
}
