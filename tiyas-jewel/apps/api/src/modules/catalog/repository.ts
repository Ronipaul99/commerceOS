import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import {
  productDetailsSchema,
  type CatalogQuery,
  type Product,
} from "@tiyas/shared";
import { publicManifests } from "../media/public-media.js";
const productInclude = {
  category: true,
  images: { orderBy: { position: "asc" } },
  variants: { orderBy: { sku: "asc" } },
  collections: {
    where: { collection: { active: true } },
    include: { collection: true },
    orderBy: { collection: { slug: "asc" } },
  },
} satisfies Prisma.ProductInclude;
type ProductRecord = Prisma.ProductGetPayload<{
  include: typeof productInclude;
}>;
const taxonomy = (item: {
  id: string;
  name: string;
  slug: string;
  description: string | null;
}) => ({
  id: item.id,
  name: item.name,
  slug: item.slug,
  description: item.description,
});
function availableQuantity(product: {
  stockQuantity: number;
  variants: { active: boolean; stockQuantity: number }[];
}) {
  const stock = product.variants.length
    ? Math.max(0, ...product.variants.map((variant) => variant.active ? variant.stockQuantity : 0))
    : product.stockQuantity;
  return Math.min(99, stock);
}
function toProduct(product: ProductRecord): Product {
  const variants = product.variants.filter((variant) => variant.active);
  const maxQuantity = availableQuantity(product);
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    description: product.description,
    tags: product.tags,
    details:
      product.details === null
        ? null
        : productDetailsSchema.parse(product.details),
    sku: product.sku,
    pricePaise: product.pricePaise,
    compareAtPaise: product.compareAtPaise,
    featured: product.featured,
    maxQuantity,
    currency: "INR",
    available: maxQuantity > 0,
    category: taxonomy(product.category),
    images: product.images.map(({ id, url, alt, concept, position }) => ({
      id,
      url,
      alt,
      concept,
      position,
    })),
    variants: variants.map(
      ({ id, name, sku, pricePaise, stockQuantity, imageId }) => ({
        id,
        name,
        sku,
        pricePaise,
        imageId,
        available: stockQuantity > 0,
        maxQuantity: Math.min(99, stockQuantity),
      }),
    ),
    collections: product.collections.map(({ collection }) =>
      taxonomy(collection),
    ),
  };
}
const publicProduct = {
  active: true,
  category: { active: true },
} satisfies Prisma.ProductWhereInput;
const inStock = {
  OR: [
    { variants: { none: {} }, stockQuantity: { gt: 0 } },
    { variants: { some: { active: true, stockQuantity: { gt: 0 } } } },
  ],
} satisfies Prisma.ProductWhereInput;
export function catalogRepository(db: PrismaClient, publicMedia = false) {
  async function rated(
    tx: Prisma.TransactionClient | PrismaClient,
    products: ProductRecord[],
  ) {
    const summaries = await tx.customerReview.groupBy({
      by: ["productId"],
      where: {
        productId: { in: products.map((p) => p.id) },
        kind: "PRODUCT",
        status: "PUBLISHED",
        rating: { not: null },
      },
      _avg: { rating: true },
      _count: { rating: true },
    });
    const media = publicMedia
      ? await publicManifests(
          tx,
          products.flatMap((p) =>
            p.images.flatMap((i) => (i.assetId ? [i.assetId] : [])),
          ),
        )
      : {};
    return products.map((p) => {
      const rating = summaries.find((r) => r.productId === p.id);
      const product = toProduct(p);
      return {
        ...product,
        images: product.images.map((image) =>
          media[image.url]
            ? { ...image, publicMedia: media[image.url] }
            : image,
        ),
        ratingSummary:
          rating && rating._avg.rating
            ? { value: rating._avg.rating, count: rating._count.rating }
            : null,
      };
    });
  }
  return {
    async listProducts(query: CatalogQuery) {
      const {
        page,
        limit,
        category,
        collection,
        tag,
        edit,
        featured,
        minPricePaise,
        maxPricePaise,
        availability,
        sort,
        ids,
      } = query;
      const where: Prisma.ProductWhereInput = {
        ...publicProduct,
        AND: [
          ...(category ? [{ category: { slug: category } }] : []),
          ...(tag ? [{ tags: { has: tag } }] : []),
          ...(edit
            ? [{
                OR: [
                  { tags: { has: edit } },
                  { collections: { some: { collection: { slug: edit, active: true } } } },
                ],
              }]
            : []),
          ...(collection
            ? [
                {
                  collections: {
                    some: { collection: { slug: collection, active: true } },
                  },
                },
              ]
            : []),
          ...(featured !== undefined ? [{ featured }] : []),
          ...(minPricePaise !== undefined || maxPricePaise !== undefined
            ? [{ pricePaise: { gte: minPricePaise, lte: maxPricePaise } }]
            : []),
          ...(availability
            ? [availability === "in-stock" ? inStock : { NOT: inStock }]
            : []),
          ...(ids ? [{ id: { in: ids } }] : []),
        ],
      };
      const orderBy: Prisma.ProductOrderByWithRelationInput[] =
        sort === "price-asc"
          ? [{ pricePaise: "asc" }, { id: "asc" }]
          : sort === "price-desc"
            ? [{ pricePaise: "desc" }, { id: "asc" }]
            : [{ createdAt: "desc" }, { id: "asc" }];
      return db.$transaction(
        async (tx) => {
          const products = await tx.product.findMany({
            where,
            include: productInclude,
            orderBy,
            skip: (page - 1) * limit,
            take: limit,
          });
          const total = await tx.product.count({ where });
          return {
            data: await rated(tx, products),
            pagination: {
              page,
              limit,
              total,
              totalPages: Math.ceil(total / limit),
            },
          };
        },
        { isolationLevel: "RepeatableRead" },
      );
    },
    async findProduct(slug: string) {
      return db.$transaction(async (tx) => {
        const product = await tx.product.findFirst({
          where: { ...publicProduct, slug },
          include: productInclude,
        });
        if (!product) return null;
        const [detail] = await rated(tx, [product]);
        if (!product.versionGroupId) return detail!;
        const versions = await tx.product.findMany({
          where: { ...publicProduct, versionGroupId: product.versionGroupId },
          select: {
            slug: true,
            name: true,
            versionLabel: true,
            versionSwatch: true,
            stockQuantity: true,
            variants: { select: { active: true, stockQuantity: true } },
            images: {
              orderBy: { position: "asc" },
              take: 1,
              select: {
                id: true,
                url: true,
                alt: true,
                concept: true,
                position: true,
                assetId: true,
              },
            },
          },
          orderBy: [{ versionLabel: "asc" }, { slug: "asc" }],
        });
        if (versions.length < 2) return detail!;
        const versionMedia = publicMedia
          ? await publicManifests(
              tx,
              versions.flatMap((version) =>
                version.images.flatMap((image) =>
                  image.assetId ? [image.assetId] : [],
                ),
              ),
            )
          : {};
        return {
          ...detail!,
          linkedVersions: versions.map((item) => ({
            slug: item.slug,
            name: item.name,
            label: item.versionLabel!,
            swatch: item.versionSwatch,
            available: availableQuantity(item) > 0,
          })),
          linkedVersionImages: Object.fromEntries(
            versions.flatMap(({ slug, images: [image] }) => {
              if (!image) return [];
              const { id, url, alt, concept, position } = image;
              return [[slug, {
                id,
                url,
                alt,
                concept,
                position,
                publicMedia: versionMedia[url],
              }]];
            }),
          ),
        };
      }, { isolationLevel: "RepeatableRead" });
    },
    async findByIds(ids: string[]) {
      return db.$transaction(
        async (tx) =>
          rated(
            tx,
            await tx.product.findMany({
              where: { ...publicProduct, id: { in: ids } },
              include: productInclude,
            }),
          ),
        { isolationLevel: "RepeatableRead" },
      );
    },
    async listCategories() {
      return {
        data: (
          await db.category.findMany({
            where: { active: true },
            orderBy: { name: "asc" },
          })
        ).map(taxonomy),
      };
    },
    async listCollections() {
      return {
        data: (
          await db.collection.findMany({
            where: { active: true },
            orderBy: { name: "asc" },
          })
        ).map(taxonomy),
      };
    },
    async findCollection(slug: string) {
      const collection = await db.collection.findFirst({
        where: { slug, active: true },
      });
      return collection ? taxonomy(collection) : null;
    },
    async search(q: string, limit: number) {
      const products = await db.product.findMany({
        where: {
          ...publicProduct,
          ...(q
            ? {
                OR: [
                  { name: { contains: q, mode: "insensitive" } },
                  { category: { name: { contains: q, mode: "insensitive" } } },
                ],
              }
            : {}),
        },
        include: productInclude,
        orderBy: [{ featured: "desc" }, { createdAt: "desc" }, { id: "asc" }],
        take: limit,
      });
      const categories = await db.category.findMany({
        where: {
          active: true,
          ...(q ? { name: { contains: q, mode: "insensitive" } } : {}),
        },
        orderBy: { name: "asc" },
        take: limit,
      });
      return {
        data: {
          products: await rated(db, products),
          categories: categories.map(taxonomy),
        },
      };
    },
  };
}
