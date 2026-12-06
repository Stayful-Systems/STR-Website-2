import { HEALTH_BODY } from '@/lib/academy-link/health';

export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json(HEALTH_BODY, { headers: { 'Cache-Control': 'no-store' } });
}
