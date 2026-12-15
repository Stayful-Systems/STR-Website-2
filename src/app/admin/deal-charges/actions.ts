'use server';

import { revalidatePath } from 'next/cache';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isAdminEmail } from '@/lib/admin';
import { getStripe } from '@/lib/stripe/client';
import { canRefund, capFormSchema, gbp, isUuid, refundKey, type AdminChargeInput, type DealChargeStatus } from '@/lib/deal-charges/admin';

export type DealChargeActionState = { ok: boolean; message: string };

async function requireAdmin(): Promise<{ id: string }> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user || !isAdminEmail(data.user.email)) throw new Error('Not allowed');
  return { id: data.user.id };
}

/** Set one member's daily limit (0 to 1000), by email or id. Logs carry nothing about the member. */
export async function setMemberCapAction(_prev: DealChargeActionState, formData: FormData): Promise<DealChargeActionState> {
  try {
    const admin = await requireAdmin();
    const parsed = capFormSchema.safeParse({ who: String(formData.get('who') ?? ''), cap: Number(formData.get('cap')) });
    if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the numbers.' };
    const db = createAdminClient();
    const who = parsed.data.who;
    let q = db.from('profiles').select('id, email').limit(2);
    q = isUuid(who) ? q.eq('id', who) : q.ilike('email', who.replace(/[%_\\]/g, (c) => `\\${c}`));
    const found = await q;
    if (found.error) return { ok: false, message: 'The member could not be looked up just now.' };
    if ((found.data ?? []).length !== 1) return { ok: false, message: 'No single member matches that email or id.' };
    const userId = found.data![0].id as string;
    const { error } = await db.from('deal_charge_caps').upsert({ user_id: userId, cap: parsed.data.cap, set_by: admin.id, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (error) {
      console.error('[deal-charges] cap save failed:', error.code ?? 'error');
      return { ok: false, message: 'The limit could not be saved.' };
    }
    revalidatePath('/admin/deal-charges');
    return { ok: true, message: `Daily limit for ${found.data![0].email ?? 'that member'} is now ${parsed.data.cap}.` };
  } catch (err) {
    return { ok: false, message: (err as Error).message === 'Not allowed' ? 'Not allowed' : 'Something went wrong.' };
  }
}

/**
 * Refund one charged row through Stripe. Idempotent: the same key every time, so a double click is one refund.
 * The row is marked refunded with reason 'admin'; the deal stays unlocked. Never logs the member or the amount.
 */
export async function refundChargeAction(_prev: DealChargeActionState, formData: FormData): Promise<DealChargeActionState> {
  try {
    await requireAdmin();
    const id = String(formData.get('id') ?? '');
    if (!isUuid(id)) return { ok: false, message: 'That charge was not found.' };
    const db = createAdminClient();
    const { data, error } = await db.from('deal_charges').select('id, status, payment_intent_id, total_pence').eq('id', id).maybeSingle();
    if (error || !data) return { ok: false, message: 'That charge was not found.' };
    const row = { status: data.status as DealChargeStatus, paymentIntentId: data.payment_intent_id as string | null, totalPence: data.total_pence as number | null } satisfies Pick<AdminChargeInput, 'status' | 'paymentIntentId' | 'totalPence'>;
    if (row.status === 'refunded') return { ok: true, message: 'Already refunded.' };
    if (!canRefund(row)) return { ok: false, message: 'Only a paid charge can be refunded.' };
    try {
      await getStripe().refunds.create({ payment_intent: row.paymentIntentId! }, { idempotencyKey: refundKey(id) });
    } catch (err) {
      console.error('[deal-charges] admin refund failed:', (err as { code?: string }).code ?? 'error');
      return { ok: false, message: 'Stripe did not refund it. Nothing was changed.' };
    }
    const upd = await db.from('deal_charges').update({ status: 'refunded', refunded_at: new Date().toISOString(), refund_reason: 'admin', updated_at: new Date().toISOString() })
      .eq('id', id).in('status', ['succeeded', 'fulfilled', 'fulfil_failed']);
    if (upd.error) console.error('[deal-charges] refund mark failed:', upd.error.code ?? 'error');
    revalidatePath('/admin/deal-charges');
    return { ok: true, message: `Refunded ${gbp(row.totalPence)}. The deal stays unlocked.` };
  } catch (err) {
    return { ok: false, message: (err as Error).message === 'Not allowed' ? 'Not allowed' : 'Something went wrong.' };
  }
}
