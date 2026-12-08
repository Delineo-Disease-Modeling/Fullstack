import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { prisma, pool } from '@/lib/prisma';

const year = z.number().int().min(2000).max(2100);
export const censusKey = z
  .object({
    year,
    dataset: z.literal('acs/acs5'),
    query: z
      .object({
        get: z.string().min(1),
        for: z.string().min(1),
        in: z.string().min(1)
      })
      .strict()
  })
  .strict();
export const censusWrite = censusKey.extend({
  payload: z.array(z.array(z.string().nullable())).min(1),
  fetchedAt: z.iso.datetime({ offset: true })
});
export function censusIdentity(input: z.infer<typeof censusKey>) {
  const query = {
    for: input.query.for,
    get: [...new Set(input.query.get.split(','))].sort().join(','),
    in: input.query.in
  };
  const queryKey = createHash('sha256')
    .update(JSON.stringify(query))
    .digest('hex');
  return { key: { year: input.year, dataset: input.dataset, queryKey }, query };
}
export async function readCensus(input: z.infer<typeof censusKey>) {
  return prisma.census.findUnique({
    where: { year_dataset_queryKey: censusIdentity(input).key },
    select: { payload: true }
  });
}
export async function saveCensus(input: z.infer<typeof censusWrite>) {
  const { key, query } = censusIdentity(input);
  const header = input.payload[0];
  if (
    !header.every((v) => typeof v === 'string') ||
    new Set(header).size !== header.length ||
    input.query.get.split(',').some((v) => !header.includes(v)) ||
    input.payload.some((row) => row.length !== header.length)
  )
    throw new InputError('Invalid Census response table.');
  const data = {
    query,
    payload: input.payload,
    fetchedAt: new Date(input.fetchedAt),
    sourceUrl: `https://api.census.gov/data/${input.year}/${input.dataset}`
  };
  await prisma.census.upsert({
    where: { year_dataset_queryKey: key },
    create: { ...key, ...data },
    update: data
  });
}
export class InputError extends Error {}
export class ClaimError extends Error {}
export const geographyKey = z
  .object({
    kind: z.enum(['ZCTA', 'STATE', 'BLOCK_GROUP']),
    scope: z.string().regex(/^(us|\d{2})$/),
    releaseYear: year,
    geographyYear: year
  })
  .strict()
  .refine((v) =>
    v.kind === 'BLOCK_GROUP' ? v.scope !== 'us' : v.scope === 'us'
  );
export function geographySource(key: z.infer<typeof geographyKey>) {
  const base = `https://www2.census.gov/geo/tiger/TIGER${key.releaseYear}`;
  if (key.kind === 'BLOCK_GROUP')
    return `${base}/BG/tl_${key.releaseYear}_${key.scope}_bg.zip`;
  if (key.kind === 'STATE')
    return `${base}/STATE/tl_${key.releaseYear}_us_state.zip`;
  return `${base}/ZCTA520/tl_${key.releaseYear}_us_zcta520.zip`;
}
export const ARCHIVE_CHUNK = 8 * 1024 * 1024;
export async function readGeography(
  key: z.infer<typeof geographyKey>,
  offset: number
) {
  const result = await pool.query(
    `SELECT octet_length(payload) AS size,
    substring(payload FROM $5::integer + 1 FOR $6::integer) AS payload
    FROM "GeographyShapefiles" WHERE kind=$1 AND scope=$2 AND "releaseYear"=$3 AND "geographyYear"=$4`,
    [
      key.kind,
      key.scope,
      key.releaseYear,
      key.geographyYear,
      offset,
      ARCHIVE_CHUNK
    ]
  );
  return result.rows[0];
}
export async function saveGeography(
  key: z.infer<typeof geographyKey>,
  payload: Buffer
) {
  if (payload.length < 22 || payload.readUInt32LE(0) !== 0x04034b50)
    throw new InputError('Expected a ZIP archive.');
  await pool.query(
    `INSERT INTO "GeographyShapefiles"
    (id,kind,scope,"releaseYear","geographyYear",payload,"sourceUrl","fetchedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())
    ON CONFLICT (kind,scope,"releaseYear","geographyYear") DO NOTHING`,
    [
      randomUUID(),
      key.kind,
      key.scope,
      key.releaseYear,
      key.geographyYear,
      payload,
      geographySource(key)
    ]
  );
}
const states =
  'al ak az ar ca co ct de dc fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy'.split(
    ' '
  );
export const lodesSignature = z
  .object({
    release: z.literal('LODES8'),
    year,
    jobType: z.literal('JT01'),
    geographyYear: year,
    preparationVersion: z.number().int().positive()
  })
  .strict();
export const lodesClaim = lodesSignature.extend({
  workplaceState: z.string().refine((s) => states.includes(s)),
  force: z.boolean().default(false)
});
const cbg = z.string().regex(/^\d{12}$/);
const jobs = z
  .string()
  .regex(/^\d+$/)
  .refine((v) => BigInt(v) <= BigInt('9223372036854775807'));
export const lodesMutation = z.discriminatedUnion('action', [
  z.object({ action: z.literal('heartbeat'), id: z.uuid(), owner: z.uuid() }),
  z.object({
    action: z.literal('append'),
    id: z.uuid(),
    owner: z.uuid(),
    rows: z.array(z.object({ homeCbg: cbg, workCbg: cbg, jobs })).max(5000)
  }),
  z.object({
    action: z.literal('finish'),
    id: z.uuid(),
    owner: z.uuid(),
    status: z.enum(['READY', 'UNAVAILABLE', 'FAILED']),
    flowCount: z.number().int().nonnegative(),
    sources: z.array(
      z.object({
        url: z.url(),
        sha256: z.string().regex(/^[a-f0-9]{64}$/),
        createdates: z.array(z.string())
      })
    ),
    error: z.string().max(2000).nullable()
  })
]);
export async function listLodes(signature: z.infer<typeof lodesSignature>) {
  return prisma.lodes.findMany({ where: signature, omit: { owner: true } });
}
export async function claimLodes(input: z.infer<typeof lodesClaim>) {
  const { force, ...key } = input;
  // Serialize claims for the same identity, including its first insertion.
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${JSON.stringify(key)}))::text`;
      const where = {
        release_year_jobType_geographyYear_workplaceState_preparationVersion:
          key
      };
      const existing = await tx.lodes.findUnique({ where });
      if (
        existing &&
        !force &&
        ['READY', 'UNAVAILABLE'].includes(existing.status)
      )
        return { id: existing.id, status: existing.status };
      if (
        existing?.status === 'PREPARING' &&
        existing.heartbeatAt.getTime() > Date.now() - 120_000
      )
        return { id: existing.id, status: 'BUSY' };
      const data = {
        status: 'PREPARING',
        owner: randomUUID(),
        heartbeatAt: new Date(),
        completedAt: null,
        sources: [],
        error: null,
        flowCount: 0
      };
      const record = await tx.lodes.upsert({
        where,
        create: { ...key, ...data },
        update: data
      });
      await tx.lodesJobCount.deleteMany({ where: { datasetId: record.id } });
      return { id: record.id, status: record.status, owner: record.owner };
    },
    { timeout: 60_000 }
  );
}
export async function mutateLodes(input: z.infer<typeof lodesMutation>) {
  return prisma.$transaction(
    async (tx) => {
      // Row lock fences stale workers and serializes appends with completion.
      await tx.$queryRaw`SELECT id FROM "Lodes" WHERE id=${input.id} FOR UPDATE`;
      const record = await tx.lodes.findUnique({ where: { id: input.id } });
      if (
        !record ||
        record.status !== 'PREPARING' ||
        record.owner !== input.owner
      )
        throw new ClaimError('Preparation ownership lost.');
      if (input.action === 'append')
        await tx.lodesJobCount.createMany({
          data: input.rows.map((row) => ({
            ...row,
            jobs: BigInt(row.jobs),
            datasetId: input.id
          })),
          skipDuplicates: true
        });
      if (input.action === 'finish') {
        if (input.status === 'READY') {
          const count = await tx.lodesJobCount.count({
            where: { datasetId: input.id }
          });
          if (count !== input.flowCount || input.sources.length !== 2)
            throw new InputError('Incomplete LODES preparation.');
        } else
          await tx.lodesJobCount.deleteMany({ where: { datasetId: input.id } });
        await tx.lodes.update({
          where: { id: input.id },
          data: {
            status: input.status,
            sources: input.sources,
            error: input.error,
            flowCount: input.status === 'READY' ? input.flowCount : 0,
            completedAt: new Date(),
            owner: null
          }
        });
      } else
        await tx.lodes.update({
          where: { id: input.id },
          data: { heartbeatAt: new Date() }
        });
      return { saved: true };
    },
    { timeout: 60_000 }
  );
}
export const flowQuery = z
  .object({
    datasetIds: z.array(z.uuid()).min(1).max(51),
    cbgs: z.array(cbg).min(1).max(1000),
    mode: z.enum(['connections', 'homes']),
    allowedStates: z.array(z.string().regex(/^\d{2}$/)).optional(),
    after: z
      .object({ datasetId: z.uuid(), homeCbg: cbg, workCbg: cbg })
      .optional()
  })
  .strict();
export async function readFlows(input: z.infer<typeof flowQuery>) {
  return prisma.$transaction(
    async (tx) => {
      const count = await tx.lodes.count({
        where: { id: { in: input.datasetIds }, status: 'READY' }
      });
      if (count !== new Set(input.datasetIds).size)
        throw new ClaimError(
          'Required LODES data is no longer ready. Retry the job.'
        );
      const scope = input.allowedStates;
      const rows = await tx.lodesJobCount.findMany({
        where: {
          datasetId: { in: input.datasetIds },
          dataset: { status: 'READY' },
          AND: [
            input.mode === 'homes'
              ? { homeCbg: { in: input.cbgs } }
              : {
                  OR: [
                    { homeCbg: { in: input.cbgs } },
                    { workCbg: { in: input.cbgs } }
                  ]
                },
            ...(scope
              ? [
                  { OR: scope.map((s) => ({ homeCbg: { startsWith: s } })) },
                  { OR: scope.map((s) => ({ workCbg: { startsWith: s } })) }
                ]
              : []),
            ...(input.after
              ? [
                  {
                    OR: [
                      { datasetId: { gt: input.after.datasetId } },
                      {
                        datasetId: input.after.datasetId,
                        homeCbg: { gt: input.after.homeCbg }
                      },
                      {
                        datasetId: input.after.datasetId,
                        homeCbg: input.after.homeCbg,
                        workCbg: { gt: input.after.workCbg }
                      }
                    ]
                  }
                ]
              : [])
          ]
        },
        orderBy: [{ datasetId: 'asc' }, { homeCbg: 'asc' }, { workCbg: 'asc' }],
        take: 5000
      });
      return {
        rows: rows.map((r) => ({ ...r, jobs: r.jobs.toString() })),
        next:
          rows.length === 5000
            ? {
                datasetId: rows[4999].datasetId,
                homeCbg: rows[4999].homeCbg,
                workCbg: rows[4999].workCbg
              }
            : null
      };
    },
    { isolationLevel: 'RepeatableRead', timeout: 60_000 }
  );
}
