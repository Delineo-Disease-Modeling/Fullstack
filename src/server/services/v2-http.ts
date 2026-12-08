import { ZodError } from 'zod';
import { ClaimError, InputError } from './v2-data';
export function reply(body: unknown, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' }
  });
}
export async function handle(work: () => Promise<Response>) {
  try {
    return await work();
  } catch (error) {
    if (
      error instanceof ZodError ||
      error instanceof InputError ||
      error instanceof SyntaxError
    )
      return reply({ message: 'Invalid v2 data request.' }, 400);
    if (error instanceof ClaimError)
      return reply({ message: error.message }, 409);
    console.error('V2 database operation failed', error);
    return reply(
      {
        message: 'V2 database operation failed. Check Fullstack and PostgreSQL.'
      },
      503
    );
  }
}
