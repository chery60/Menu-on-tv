import { failure } from '@/features/orders/order-api';
import { salesFile } from '@/features/orders/sales-file';
import { fail } from '@/lib/api-response';
import { gate, OWNER_ONLY, SIGN_IN_AGAIN } from '../../guard';

/** The sales on screen as a CSV, for the owner (MT-117). */
export async function GET(request: Request): Promise<Response> {
  const checked = await gate(OWNER_ONLY);
  if (!checked.ok) return fail(checked.message, checked.message === SIGN_IN_AGAIN ? 401 : 403);
  const { searchParams } = new URL(request.url);
  try {
    const { name, content } = await salesFile(checked.access.restaurant, { by: searchParams.get('by'), on: searchParams.get('on') }, new Date());
    return new Response(content, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return failure('orders.sales_file_failed', error);
  }
}
