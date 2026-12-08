import {
  censusKey,
  censusWrite,
  readCensus,
  saveCensus
} from '@/server/services/v2-data';
import { handle, reply } from '@/server/services/v2-http';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  return handle(async () => {
    const row = await readCensus(censusKey.parse(await request.json()));
    return row ? reply(row) : reply({ code: 'NOT_FOUND' }, 404);
  });
}
export async function PUT(request: Request) {
  return handle(async () => {
    await saveCensus(censusWrite.parse(await request.json()));
    return reply({ saved: true });
  });
}
