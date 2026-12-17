/**
 * Batch 22, Phase 2d: the one billing_settings switch for the Stayful AI panel on Intelligence.
 * Seeded OFF in supabase/schema.sql's "Batch 22" block (a test pins the two together). Pure.
 */
import { parseSwitch } from '../credit/unit-costs.ts';

export const STAYFUL_AI_SWITCH_KEY = 'stayful_ai_on_intelligence';
export const DEFAULT_STAYFUL_AI_ON = false;

/** A missing, malformed or unreadable value reads as OFF. */
export function stayfulAiOn(rows: { key: string; value: unknown }[] | null | undefined): boolean {
  const row = (rows ?? []).find((r) => r && r.key === STAYFUL_AI_SWITCH_KEY);
  return row ? parseSwitch(row.value) : DEFAULT_STAYFUL_AI_ON;
}
