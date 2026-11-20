import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { AddCartItemDto, UpdateCartItemDto } from './dto/cart-item.dto';

@Injectable()
export class CartService {
  constructor(private prisma: PrismaService) {}

  private async getOrCreateCart(userId: string) {
    return this.prisma.cart.upsert({
      where: { userId },
      create: { userId },
      update: {},
    });
  }

  async getCart(userId: string) {
    const cart = await this.getOrCreateCart(userId);
    return this.prisma.cart.findUnique({
      where: { id: cart.id },
      include: {
        items: {
          include: {
            product: { include: { images: { take: 1, orderBy: { sortOrder: 'asc' } }, store: true } },
            variant: true,
          },
        },
      },
    });
  }

  async addItem(userId: string, dto: AddCartItemDto) {
    const product = await this.prisma.product.findUnique({
      where: { id: dto.productId },
      include: { variants: true },
    });
    if (!product || product.status !== 'PUBLISHED') {
      throw new NotFoundException('Product not available');
    }

    let availableStock = product.stockQuantity;
    if (dto.variantId) {
      const variant = product.variants.find((v) => v.id === dto.variantId);
      if (!variant) throw new NotFoundException('Variant not found');
      availableStock = variant.stockQuantity;
    }

    const cart = await this.getOrCreateCart(userId);

    // findFirst (not a compound-unique lookup) because variantId can be null.
    const existing = await this.prisma.cartItem.findFirst({
      where: {
        cartId: cart.id,
        productId: dto.productId,
        variantId: dto.variantId ?? null,
      },
    });

    // Stock must cover what is already in the cart plus what is being added.
    const alreadyInCart = existing?.quantity ?? 0;
    if (availableStock < alreadyInCart + dto.quantity) {
      throw new BadRequestException(
        alreadyInCart > 0
          ? `Only ${availableStock} left in stock (${alreadyInCart} already in your cart)`
          : `Only ${availableStock} left in stock`,
      );
    }

    if (existing) {
      return this.prisma.cartItem.update({
        where: { id: existing.id },
        data: { quantity: { increment: dto.quantity } },
      });
    }

    return this.prisma.cartItem.create({
      data: {
        cartId: cart.id,
        productId: dto.productId,
        variantId: dto.variantId ?? null,
        quantity: dto.quantity,
      },
    });
  }

  async updateItem(userId: string, itemId: string, dto: UpdateCartItemDto) {
    const item = await this.prisma.cartItem.findUnique({
      where: { id: itemId },
      include: { cart: true, product: true, variant: true },
    });
    if (!item || item.cart.userId !== userId) throw new NotFoundException('Cart item not found');

    const availableStock = item.variant ? item.variant.stockQuantity : item.product.stockQuantity;
    if (dto.quantity > availableStock) {
      throw new BadRequestException(`Only ${availableStock} left in stock`);
    }

    return this.prisma.cartItem.update({ where: { id: itemId }, data: { quantity: dto.quantity } });
  }

  async removeItem(userId: string, itemId: string) {
    const item = await this.prisma.cartItem.findUnique({ where: { id: itemId }, include: { cart: true } });
    if (!item || item.cart.userId !== userId) throw new NotFoundException('Cart item not found');
    return this.prisma.cartItem.delete({ where: { id: itemId } });
  }

  async clear(userId: string) {
    const cart = await this.prisma.cart.findUnique({ where: { userId } });
    if (!cart) return { cleared: 0 };
    const result = await this.prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
    return { cleared: result.count };
  }
}
