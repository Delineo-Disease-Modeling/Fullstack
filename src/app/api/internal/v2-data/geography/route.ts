import { mkdtemp, open, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  geographyKey,
  readGeography,
  saveGeography,
  InputError
} from '@/server/services/v2-data';
import { handle, reply } from '@/server/services/v2-http';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
function key(request: Request) {
  const query = Object.fromEntries(new URL(request.url).searchParams);
  return geographyKey.parse({
    kind: query.kind,
    scope: query.scope,
    releaseYear: Number(query.releaseYear),
    geographyYear: Number(query.geographyYear)
  });
}
export async function GET(request: Request) {
  return handle(async () => {
    const offset = Number(new URL(request.url).searchParams.get('offset') ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0)
      throw new InputError('Invalid offset.');
    const row = await readGeography(key(request), offset);
    if (!row) return reply({ code: 'NOT_FOUND' }, 404);
    return new Response(row.payload, {
      headers: {
        'Content-Type': 'application/zip',
        'Cache-Control': 'no-store',
        'X-Archive-Size': String(row.size)
      }
    });
  });
}
export async function PUT(request: Request) {
  return handle(async () => {
    const identity = key(request);
    if (!request.body) throw new InputError('Missing archive.');
    const dir = await mkdtemp(join(tmpdir(), 'delineo-geography-'));
    try {
      const file = await open(join(dir, 'archive.zip'), 'w');
      let size = 0;
      try {
        const reader = request.body.getReader();
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            size += value.length;
            if (size > 750 * 1024 * 1024) {
              await reader.cancel();
              throw new InputError('Archive exceeds 750 MiB limit.');
            }
            await file.writeFile(value);
          }
        } finally {
          reader.releaseLock();
        }
      } finally {
        await file.close();
      }
      // Binary pg parameter avoids JSON/base64 expansion. PostgreSQL still needs
      // one archive-sized buffer on insertion; downloads use bounded chunks.
      await saveGeography(identity, await readFile(join(dir, 'archive.zip')));
      return reply({ saved: true });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}
