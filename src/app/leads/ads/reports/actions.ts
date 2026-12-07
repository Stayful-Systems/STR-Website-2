'use server';

import { createSupabaseServerClient } from '@/lib/supabase/server';
import { ownerIdOrNull } from '@/lib/leads/scope';
import { ownsAnyFunnel } from '@/lib/funnels/ownership';
import { isPaid } from '@/lib/access';
import { createAdminClient } from '@/lib/supabase/admin';
import { startCardSetup, switchOff, switchOn } from '@/lib/ad-reports/stripe-server';
import { addCardOp, switchOffOp, switchOnOp, type ScreenDeps, type ScreenResult } from '@/lib/ad-reports/screen';

/**
 * Batch 69 (Phase 7): the Ad reports screen's server actions. A few lines over
 * src/lib/ad-reports/screen.ts, which holds (and tests) the rules. Each one
 * re-checks the owner, the funnel and the paid plan; the browser sends nothing.
 */

const PROFILE_COLS =
  'plan, plan_code, plan_source, reports_run, stripe_subscription_id, stripe_subscription_status, subscription_paused_from, subscription_paused_until, subscription_cancel_at';

function liveDeps(): ScreenDeps {
  return {
    session: async () => {
      const supabase = await createSupabaseServerClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;
      return { ownerId: await ownerIdOrNull(user) };
    },
    ownsFunnel: (ownerId) => ownsAnyFunnel(ownerId),
    isPaid: async (ownerId) => {
      const { data } = await createAdminClient().from('profiles').select(PROFILE_COLS).eq('id', ownerId).maybeSingle();
      return data ? isPaid(data as unknown as Parameters<typeof isPaid>[0]) : false;
    },
    startCardSetup,
    switchOn,
    switchOff,
  };
}

export async function addCardAction(): Promise<ScreenResult> {
  return addCardOp(liveDeps());
}

export async function switchOnAction(): Promise<ScreenResult> {
  return switchOnOp(liveDeps());
}

export async function switchOffAction(): Promise<ScreenResult> {
  return switchOffOp(liveDeps());
}
