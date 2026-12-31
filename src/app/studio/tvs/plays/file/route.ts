import { playsFile } from '@/features/plays/plays-csv';
import { fail } from '@/lib/api-response';
import { logger } from '@/lib/logger';
import { gate, OWNER_ONLY, SIGN_IN_AGAIN, TRY_AGAIN } from '../../../guard';

/** What the restaurant's TVs played in the last 30 days as a CSV, for the owner (MT-31). */
export async function GET(): Promise<Response> {
  const checked = await gate(OWNER_ONLY);
  if (!checked.ok) return fail(checked.message, checked.message === SIGN_IN_AGAIN ? 401 : 403);
  try {
    const { name, content } = await playsFile(checked.access.restaurant, new Date());
    return new Response(content, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    logger.error('plays.file_failed', error);
    return fail(TRY_AGAIN, 500);
  }
}
