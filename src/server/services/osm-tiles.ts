import { z } from 'zod';
import { prisma } from '@/lib/prisma';

export const osmTileKeySchema = z
  .object({
    kind: z.enum(['places', 'homes']),
    tileX: z.number().int().min(-2147483648).max(2147483647),
    tileY: z.number().int().min(-2147483648).max(2147483647),
    tileSize: z
      .string()
      .regex(/^(?:0\.[0-9]*[1-9]|[1-9][0-9]*(?:\.[0-9]*[1-9])?)$/)
      .refine((value) => Number(value) > 0 && Number(value) <= 180),
    queryVersion: z.number().int().positive().max(2147483647)
  })
  .strict();

const elementSchema = z
  .object({
    type: z.enum(['node', 'way', 'relation']),
    id: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
  })
  .catchall(z.json());

export const osmTileWriteSchema = osmTileKeySchema
  .extend({
    payload: z.object({ elements: z.array(elementSchema) }).strict(),
    fetchedAt: z.iso.datetime({ offset: true }),
    source: z.url().refine((value) => new URL(value).protocol === 'https:')
  })
  .strict();

export type OsmTileKey = z.infer<typeof osmTileKeySchema>;

export function readOsmTile(key: OsmTileKey) {
  return prisma.osmTile.findUnique({
    where: { kind_tileX_tileY_tileSize_queryVersion: key },
    select: { payload: true, fetchedAt: true, source: true, elementCount: true }
  });
}

export async function saveOsmTile(input: z.infer<typeof osmTileWriteSchema>) {
  const { payload, fetchedAt, source, ...key } = input;
  const data = {
    payload,
    fetchedAt: new Date(fetchedAt),
    source,
    elementCount: payload.elements.length
  };
  await prisma.osmTile.upsert({
    where: { kind_tileX_tileY_tileSize_queryVersion: key },
    create: { ...key, ...data },
    update: data
  });
}
