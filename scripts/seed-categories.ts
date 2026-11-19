/**
 * Seeds the Naija MarketHub category taxonomy (physical products + services).
 *
 *   npm run seed:categories -- --dry-run   # report only, writes nothing
 *   npm run seed:categories                # create what is missing
 *
 * Safe to re-run: it only ever INSERTS. It never updates or deletes existing
 * categories, and never touches sellers, products, services, users or orders.
 *
 * Duplicate rule: a category is "already there" when a category with the same
 * parent and the same name (case-insensitive) exists. Those are skipped.
 *
 * Prerequisite: the Category.type column (see prisma/manual/add_category_type.sql
 * or `prisma migrate dev` / `prisma db push`) must exist first.
 */
import { PrismaClient } from '@prisma/client';
import { PRODUCT_GROUPS, SERVICE_GROUPS, SeedGroup, SeedType } from './category-data';

interface Row {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  type: SeedType;
  depth: number;
}

// Only the two calls the seed needs, so the logic can be tested without a database.
export interface CategoryDb {
  category: {
    findMany(args: any): Promise<Row[]>;
    create(args: { data: any }): Promise<{ id: string }>;
  };
}

export interface SeedReport {
  dryRun: boolean;
  parents: { created: number; skipped: number };
  children: { created: number; skipped: number };
  byType: Record<SeedType, { parentsCreated: number; childrenCreated: number }>;
  errors: string[];
  warnings: string[];
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

// Same shape as CategoriesService.slugify, but apostrophes are dropped first so
// "Men's Clothing" becomes "mens-clothing" rather than "men-s-clothing".
const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/['’]/g, '')
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

export async function seedCategories(db: CategoryDb, opts: { dryRun?: boolean } = {}): Promise<SeedReport> {
  const dryRun = !!opts.dryRun;
  const report: SeedReport = {
    dryRun,
    parents: { created: 0, skipped: 0 },
    children: { created: 0, skipped: 0 },
    byType: {
      PRODUCT: { parentsCreated: 0, childrenCreated: 0 },
      SERVICE: { parentsCreated: 0, childrenCreated: 0 },
    },
    errors: [],
    warnings: [],
  };

  const existing = await db.category.findMany({
    select: { id: true, name: true, slug: true, parentId: true, type: true, depth: true },
  });
  const usedSlugs = new Set(existing.map((c) => c.slug));
  const byParentName = new Map<string, Row>(existing.map((c) => [`${c.parentId ?? 'ROOT'}::${norm(c.name)}`, c]));

  // Child names that appear in more than one group (e.g. "Office Furniture"),
  // or that equal a group name, always get a parent-prefixed slug so results do
  // not depend on insertion order.
  const allGroups: { type: SeedType; group: SeedGroup }[] = [
    ...PRODUCT_GROUPS.map((group) => ({ type: 'PRODUCT' as SeedType, group })),
    ...SERVICE_GROUPS.map((group) => ({ type: 'SERVICE' as SeedType, group })),
  ];
  const slugCounts = new Map<string, number>();
  for (const { group } of allGroups) {
    slugCounts.set(slugify(group.name), (slugCounts.get(slugify(group.name)) ?? 0) + 1);
    for (const child of group.children) {
      slugCounts.set(slugify(child), (slugCounts.get(slugify(child)) ?? 0) + 1);
    }
  }

  // Existing categories elsewhere in the tree that share a name with something
  // we are about to add: not skipped (different parent) but worth a human look.
  const existingNames = new Map<string, Row[]>();
  for (const c of existing) {
    const k = norm(c.name);
    existingNames.set(k, [...(existingNames.get(k) ?? []), c]);
  }

  const pickSlug = (base: string, parentSlug: string | null, type: SeedType): string | null => {
    const candidates: string[] = [];
    if (parentSlug && (slugCounts.get(base) ?? 0) > 1) candidates.push(`${parentSlug}-${base}`);
    else candidates.push(base);
    if (parentSlug) candidates.push(`${parentSlug}-${base}`);
    else candidates.push(`${base}-${type.toLowerCase()}`);
    return candidates.find((s) => !usedSlugs.has(s)) ?? null;
  };

  const create = async (data: any): Promise<string> => {
    if (dryRun) return `dry-run-${data.slug}`;
    const row = await db.category.create({ data });
    return row.id;
  };

  for (const { type, group } of allGroups) {
    const typeGroups = type === 'PRODUCT' ? PRODUCT_GROUPS : SERVICE_GROUPS;
    const groupIndex = typeGroups.indexOf(group);

    // ---- parent ----
    let parent = byParentName.get(`ROOT::${norm(group.name)}`);
    let parentId: string;
    let parentDepth: number;
    let parentSlug: string;

    if (parent) {
      report.parents.skipped++;
      parentId = parent.id;
      parentDepth = parent.depth;
      parentSlug = parent.slug;
      if (parent.type !== type) {
        report.warnings.push(
          `Existing top-level "${parent.name}" is type ${parent.type} but the seed expects ${type}. Left unchanged.`,
        );
      }
    } else {
      const slug = pickSlug(slugify(group.name), null, type);
      if (!slug) {
        report.errors.push(`Parent "${group.name}": could not find a free slug — skipped with all its subcategories.`);
        continue;
      }
      try {
        parentId = await create({
          name: group.name,
          slug,
          parentId: null,
          type,
          depth: 0,
          sortOrder: groupIndex * 10,
          isActive: true,
        });
      } catch (e: any) {
        report.errors.push(`Parent "${group.name}": ${e?.message ?? e} — skipped with all its subcategories.`);
        continue;
      }
      usedSlugs.add(slug);
      parentDepth = 0;
      parentSlug = slug;
      const created: Row = { id: parentId, name: group.name, slug, parentId: null, type, depth: 0 };
      byParentName.set(`ROOT::${norm(group.name)}`, created);
      report.parents.created++;
      report.byType[type].parentsCreated++;
    }

    // ---- children ----
    for (let i = 0; i < group.children.length; i++) {
      const name = group.children[i];
      if (byParentName.has(`${parentId}::${norm(name)}`)) {
        report.children.skipped++;
        continue;
      }
      const slug = pickSlug(slugify(name), parentSlug, type);
      if (!slug) {
        report.errors.push(`Subcategory "${name}" under "${group.name}": could not find a free slug.`);
        continue;
      }
      try {
        const id = await create({
          name,
          slug,
          parentId,
          type,
          depth: parentDepth + 1,
          sortOrder: i * 10,
          isActive: true,
        });
        usedSlugs.add(slug);
        byParentName.set(`${parentId}::${norm(name)}`, {
          id, name, slug, parentId, type, depth: parentDepth + 1,
        });
        report.children.created++;
        report.byType[type].childrenCreated++;
        const twins = (existingNames.get(norm(name)) ?? []).filter((c) => c.parentId !== parentId);
        if (twins.length) {
          report.warnings.push(
            `"${name}" (under "${group.name}") shares a name with an existing category elsewhere (slug: ${twins
              .map((t) => t.slug)
              .join(', ')}). Both kept; review if one is a leftover duplicate.`,
          );
        }
      } catch (e: any) {
        report.errors.push(`Subcategory "${name}" under "${group.name}": ${e?.message ?? e}`);
      }
    }
  }

  return report;
}

function printReport(r: SeedReport) {
  const verb = r.dryRun ? 'would be created' : 'created';
  console.log(`\n=== Category seed report${r.dryRun ? ' (DRY RUN — nothing written)' : ''} ===`);
  console.log(`Parent categories:  ${r.parents.created} ${verb}, ${r.parents.skipped} skipped (already existed)`);
  console.log(`Subcategories:      ${r.children.created} ${verb}, ${r.children.skipped} skipped (already existed)`);
  for (const t of ['PRODUCT', 'SERVICE'] as SeedType[]) {
    console.log(`  ${t}: ${r.byType[t].parentsCreated} parents, ${r.byType[t].childrenCreated} subcategories ${verb}`);
  }
  console.log(`Errors: ${r.errors.length}`);
  r.errors.forEach((e) => console.log(`  ERROR: ${e}`));
  if (r.warnings.length) {
    console.log(`Warnings: ${r.warnings.length}`);
    r.warnings.forEach((w) => console.log(`  WARN: ${w}`));
  }
}

async function main() {
  const dryRun = process.argv.includes('--dry-run') || process.env.DRY_RUN === '1';
  const prisma = new PrismaClient();
  try {
    const report = await seedCategories(prisma as unknown as CategoryDb, { dryRun });
    printReport(report);
    if (report.errors.length > 0) process.exitCode = 1;
  } catch (e: any) {
    const msg = String(e?.message ?? e);
    if (/type/i.test(msg) && /(column|Unknown|does not exist)/i.test(msg)) {
      console.error(
        '\nThe Category.type column does not seem to exist yet. Apply the schema change first ' +
          '(see prisma/manual/add_category_type.sql), run `npx prisma generate`, then re-run this script.\n',
      );
    }
    console.error(e);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main();
}
