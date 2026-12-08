import {
  osmTileKeySchema,
  osmTileWriteSchema,
  readOsmTile,
  saveOsmTile
} from '@/server/services/osm-tiles';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function reply(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' }
  });
}

export async function GET(request: Request) {
  const query = Object.fromEntries(new URL(request.url).searchParams);
  const parsed = osmTileKeySchema.safeParse({
    ...query,
    tileX: Number(query.tileX),
    tileY: Number(query.tileY),
    queryVersion: Number(query.queryVersion)
  });
  if (!parsed.success) return reply({ message: 'Invalid OSM tile key.' }, 400);
  try {
    const tile = await readOsmTile(parsed.data);
    return tile ? reply(tile) : reply({ code: 'OSM_TILE_NOT_FOUND' }, 404);
  } catch {
    return reply({ message: 'OSM database cache read failed.' }, 503);
  }
}

export async function PUT(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return reply({ message: 'Invalid JSON.' }, 400);
  }
  const parsed = osmTileWriteSchema.safeParse(body);
  if (!parsed.success)
    return reply({ message: 'Invalid OSM tile payload.' }, 400);
  try {
    await saveOsmTile(parsed.data);
    return reply({ saved: true });
  } catch {
    return reply({ message: 'OSM database cache write failed.' }, 503);
  }
}
