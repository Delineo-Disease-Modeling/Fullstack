import {
  lodesSignature,
  lodesClaim,
  lodesMutation,
  listLodes,
  claimLodes,
  mutateLodes
} from '@/server/services/v2-data';
import { handle, reply } from '@/server/services/v2-http';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  return handle(async () =>
    reply({
      datasets: await listLodes(lodesSignature.parse(await request.json()))
    })
  );
}
export async function PUT(request: Request) {
  return handle(async () =>
    reply(await claimLodes(lodesClaim.parse(await request.json())))
  );
}
export async function PATCH(request: Request) {
  return handle(async () =>
    reply(await mutateLodes(lodesMutation.parse(await request.json())))
  );
}
