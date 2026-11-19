import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CategoryType } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';
import { ReorderCategoriesDto } from './dto/reorder-categories.dto';

@Injectable()
export class CategoriesService {
  constructor(private prisma: PrismaService) {}

  private slugify(name: string): string {
    return name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
  }

  // Public, buyer-facing tree — active categories only, nested.
  // Optional `type` narrows to the product or service branch.
  async findTree(type?: CategoryType) {
    const all = await this.prisma.category.findMany({
      where: { isActive: true, ...(type ? { type } : {}) },
      orderBy: [{ depth: 'asc' }, { sortOrder: 'asc' }],
    });
    return this.buildTree(all);
  }

  // Admin view — includes inactive categories so they can be re-enabled.
  async findAllForAdmin(type?: CategoryType) {
    const all = await this.prisma.category.findMany({
      where: type ? { type } : undefined,
      orderBy: [{ depth: 'asc' }, { sortOrder: 'asc' }],
    });
    return this.buildTree(all);
  }

  private buildTree(categories: any[]) {
    const byId = new Map(categories.map((c) => [c.id, { ...c, children: [] as any[] }]));
    const roots: any[] = [];
    for (const cat of byId.values()) {
      if (cat.parentId && byId.has(cat.parentId)) {
        byId.get(cat.parentId)!.children.push(cat);
      } else if (!cat.parentId) {
        roots.push(cat);
      }
    }
    return roots;
  }

  async create(dto: CreateCategoryDto) {
    let depth = 0;
    let type: CategoryType = dto.type ?? CategoryType.PRODUCT;
    if (dto.parentId) {
      const parent = await this.prisma.category.findUnique({ where: { id: dto.parentId } });
      if (!parent) throw new NotFoundException('Parent category not found');
      if (dto.type && dto.type !== parent.type) {
        throw new BadRequestException(
          `A subcategory must have the same type as its parent (${parent.type})`,
        );
      }
      depth = parent.depth + 1;
      type = parent.type; // subcategories always inherit
    }

    const slug = dto.slug ? this.slugify(dto.slug) : this.slugify(dto.name);
    const clash = await this.prisma.category.findUnique({ where: { slug } });
    if (clash) throw new ConflictException(`Slug "${slug}" is already in use`);

    return this.prisma.category.create({
      data: {
        name: dto.name,
        slug,
        parentId: dto.parentId,
        type,
        depth,
        description: dto.description,
        iconUrl: dto.iconUrl,
        sortOrder: dto.sortOrder ?? 0,
        isActive: dto.isActive ?? true,
      },
    });
  }

  async update(id: string, dto: UpdateCategoryDto) {
    const existing = await this.prisma.category.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Category not found');

    let depth = existing.depth;
    let type: CategoryType = existing.type;
    const effectiveParentId = dto.parentId !== undefined ? dto.parentId || null : existing.parentId;

    // Type rules: a subcategory's type is its parent's; only a top-level
    // category's type can be changed (and the change cascades to its subtree).
    if (effectiveParentId) {
      const typeParent = await this.prisma.category.findUnique({ where: { id: effectiveParentId } });
      if (typeParent) {
        if (dto.type && dto.type !== typeParent.type) {
          throw new BadRequestException(
            `A subcategory must have the same type as its parent (${typeParent.type})`,
          );
        }
        if (typeParent.type !== existing.type) {
          throw new BadRequestException(
            `Cannot move a ${existing.type} category under a ${typeParent.type} parent`,
          );
        }
      }
    } else if (dto.type) {
      type = dto.type;
    }

    if (dto.parentId !== undefined) {
      if (dto.parentId === id) {
        throw new BadRequestException('A category cannot be its own parent');
      }
      if (dto.parentId) {
        const parent = await this.prisma.category.findUnique({ where: { id: dto.parentId } });
        if (!parent) throw new NotFoundException('Parent category not found');
        await this.assertNotDescendant(id, dto.parentId); // block cycles
        depth = parent.depth + 1;
      } else {
        depth = 0;
      }
    }

    if (dto.slug) {
      const clash = await this.prisma.category.findFirst({
        where: { slug: this.slugify(dto.slug), NOT: { id } },
      });
      if (clash) throw new ConflictException(`Slug "${dto.slug}" is already in use`);
    }

    const updated = await this.prisma.category.update({
      where: { id },
      data: {
        ...dto,
        slug: dto.slug ? this.slugify(dto.slug) : undefined,
        type,
        depth,
      },
    });

    if (type !== existing.type) {
      await this.cascadeType(id, type);
    }

    // If depth changed, cascade to descendants so their denormalized depth stays correct.
    if (depth !== existing.depth) {
      await this.recomputeDescendantDepths(id, depth);
    }

    return updated;
  }

  // Walks up from `candidateParentId` to make sure `categoryId` isn't an ancestor
  // of it — prevents A -> B -> A style cycles when re-parenting.
  private async assertNotDescendant(categoryId: string, candidateParentId: string) {
    let current = await this.prisma.category.findUnique({ where: { id: candidateParentId } });
    while (current?.parentId) {
      if (current.parentId === categoryId) {
        throw new BadRequestException('Cannot move a category under its own descendant');
      }
      current = await this.prisma.category.findUnique({ where: { id: current.parentId } });
    }
  }

  private async cascadeType(rootId: string, type: CategoryType) {
    const children = await this.prisma.category.findMany({ where: { parentId: rootId } });
    for (const child of children) {
      await this.prisma.category.update({ where: { id: child.id }, data: { type } });
      await this.cascadeType(child.id, type);
    }
  }

  private async recomputeDescendantDepths(rootId: string, rootDepth: number) {
    const children = await this.prisma.category.findMany({ where: { parentId: rootId } });
    for (const child of children) {
      const newDepth = rootDepth + 1;
      await this.prisma.category.update({ where: { id: child.id }, data: { depth: newDepth } });
      await this.recomputeDescendantDepths(child.id, newDepth);
    }
  }

  async reorder(dto: ReorderCategoriesDto) {
    await this.prisma.$transaction(
      dto.items.map((item) =>
        this.prisma.category.update({ where: { id: item.id }, data: { sortOrder: item.sortOrder } }),
      ),
    );
    return { updated: dto.items.length };
  }

  // Soft-disable rather than hard-delete: a category with existing product/
  // service listings can't be safely deleted without orphaning them, but it
  // can always be hidden from buyers immediately.
  async deactivate(id: string) {
    const existing = await this.prisma.category.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Category not found');
    return this.prisma.category.update({ where: { id }, data: { isActive: false } });
  }

  async activate(id: string) {
    const existing = await this.prisma.category.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Category not found');
    return this.prisma.category.update({ where: { id }, data: { isActive: true } });
  }

  // Hard delete only allowed for leaf categories with nothing under them.
  // Once Products/Services exist, this also needs to check for listings
  // referencing this category — that check is added when that module lands.
  async remove(id: string) {
    const children = await this.prisma.category.count({ where: { parentId: id } });
    if (children > 0) {
      throw new BadRequestException(
        'Category has subcategories — reassign or delete them first, or deactivate instead',
      );
    }
    return this.prisma.category.delete({ where: { id } });
  }
}
