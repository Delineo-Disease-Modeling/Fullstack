import { flowQuery, readFlows } from '@/server/services/v2-data';
import { handle, reply } from '@/server/services/v2-http';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  return handle(async () =>
    reply(await readFlows(flowQuery.parse(await request.json())))
  );
}
