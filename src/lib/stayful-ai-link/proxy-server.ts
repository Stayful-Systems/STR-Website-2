import 'server-only';

/**
 * Batch 22, Phase 2d: the live deps for proxy.ts. The member is the session's; the academy id comes only from their
 * academy_links row. A read that fails is "off" / "not linked" / "not eligible": the header eye stays as it is.
 */
import { createSupabaseServerClient } from '../supabase/server';
import { createAdminClient, hasServiceRole } from '../supabase/admin';
import { STAYFUL_AI_SWITCH_KEY, stayfulAiOn } from './settings';
import { eligibleFor, voiceFor, type ProxyDeps } from './proxy';

async function switchOn(): Promise<boolean> {
  if (!hasServiceRole()) return false;
  try {
    const { data, error } = await createAdminClient().from('billing_settings').select('key, value').eq('key', STAYFUL_AI_SWITCH_KEY);
    if (error) return false;
    return stayfulAiOn((data ?? []) as { key: string; value: unknown }[]);
  } catch (err) {
    console.warn('[stayful-ai] switch unreadable:', err instanceof Error ? err.name : 'unknown');
    return false;
  }
}

async function findLink(profileId: string): Promise<string | null> {
  if (!hasServiceRole()) return null;
  try {
    const { data } = await createAdminClient().from('academy_links').select('academy_user_id').eq('profile_id', profileId).maybeSingle();
    return (data as { academy_user_id?: string } | null)?.academy_user_id ?? null;
  } catch (err) {
    console.warn('[stayful-ai] link unreadable:', err instanceof Error ? err.name : 'unknown');
    return null;
  }
}

export async function liveProxyDeps(signal?: AbortSignal): Promise<ProxyDeps> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { profileId: user?.id ?? null, findLink, switchOn, signal };
}

/** AppShell: should this member's header eye be the Stayful AI panel? Never throws. */
export async function stayfulAiPanelFor(profileId: string): Promise<boolean> {
  try {
    return await eligibleFor({ profileId, findLink, switchOn });
  } catch (err) {
    console.warn('[stayful-ai] eligibility failed:', err instanceof Error ? err.name : 'unknown');
    return false;
  }
}

/** AppShell: does this eligible member's panel show the microphone? Never throws; false on any doubt. */
export async function stayfulAiVoiceFor(profileId: string): Promise<boolean> {
  try {
    return await voiceFor({ profileId, findLink, switchOn });
  } catch (err) {
    console.warn('[stayful-ai] voice flag failed:', err instanceof Error ? err.name : 'unknown');
    return false;
  }
}
