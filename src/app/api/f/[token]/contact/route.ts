import { ownedFunnelByToken } from '@/lib/funnels';
import { countAttempt } from '@/lib/funnels/caps';
import { notifyOwnerOfLead } from '@/lib/funnels/new-lead-server';
import { captureLead } from '@/lib/leads/store';
import { verifyTurnstile } from '@/lib/turnstile/verify';
import { parseContactForm } from '@/lib/ad-reports/contact-only';
import { funnelAdMode, markContactOnly } from '@/lib/ad-reports/contact-only-server';
import { stampAdLead } from '@/lib/ad-reports/funnel-server';

/**
 * Batch 69 (Phase 5): the contact-only form on an ad member's funnel.
 *
 * Public: no session. Same guards as the analyse route, in the same order
 * (funnel, Turnstile, then the counted attempt). It saves a lead with no
 * address, no report, no charge and no credit touched. Codes-only JSON; the
 * only thing logged is a lead id.
 */

export const maxDuration = 30;

const HEADERS = { 'Cache-Control': 'no-store' } as const;
const reply = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: HEADERS });

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const funnel = await ownedFunnelByToken(token);
  if (!funnel) return new Response('Not found', { status: 404 });

  const forwarded = request.headers.get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim() || 'unknown';

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return reply({ ok: false, code: 'bad_body' }, 400);
  }
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;

  const turnstileToken = typeof b.turnstileToken === 'string' ? b.turnstileToken : null;
  const human = await verifyTurnstile(turnstileToken, ip);
  if (!human.allow) return reply({ ok: false, code: 'turnstile' }, 400);

  const verdict = await countAttempt(funnel.id, ip, funnel.dailyCap);
  if (verdict !== 'ok') return reply({ ok: false, code: verdict }, 429);

  const form = parseContactForm(body);
  if (!form.ok) return reply({ ok: false, code: form.code }, 400);

  // Re-checked here: the page decided the mode, the server decides what is kept. A lead is saved either way.
  const src = b.sources && typeof b.sources === 'object' ? (b.sources as Record<string, unknown>) : {};
  const contactOnly = (await funnelAdMode(funnel, src.ad)) === 'contact_only';

  const captured = await captureLead({
    userId: funnel.userId,
    funnelId: funnel.id,
    contact: { name: form.clean.name, email: null, phone: form.clean.phone, consentAt: new Date().toISOString() },
    property: { address: null, postcode: form.clean.postcode, bedrooms: null },
    status: 'new',
  });
  if (!captured) return reply({ ok: false, code: 'unavailable' }, 503);
  const leadId = captured.id;

  // Sources are always saved. The lead is stamped as an ad lead only in contact-only mode: a
  // stamped lead with no address must never reach the held-report drain.
  const tag = await stampAdLead({ leadId, funnel, body, stamp: contactOnly });
  if (tag.adLead) {
    try {
      await markContactOnly(leadId);
    } catch {
      console.error(`[ad-reports] contact-only state not set for lead ${leadId}`);
    }
  }

  try {
    await notifyOwnerOfLead({ leadId, funnelId: funnel.id, ownerId: funnel.userId, funnelName: funnel.name });
  } catch {
    console.error(`[ad-reports] owner not notified of lead ${leadId}`);
  }
  return reply({ ok: true });
}
