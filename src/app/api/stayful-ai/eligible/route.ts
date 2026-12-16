import { proxyEligible } from '@/lib/stayful-ai-link/proxy';
import { liveProxyDeps } from '@/lib/stayful-ai-link/proxy-server';

// Batch 22, Phase 2d: is the signed-in member's Stayful AI panel on? Cached 10 minutes; any doubt is false.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
  return proxyEligible(await liveProxyDeps());
}
