import type { APIRoute } from 'astro';
import { endSession } from '../../lib/intern/auth';

export const POST: APIRoute = async ({ cookies, redirect }) => {
  await endSession(cookies);
  return redirect('/', 303);
};
