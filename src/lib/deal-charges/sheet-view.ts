/**
 * Academy Batch 17, Phase 6: what the pay sheet shows for each answer of the server. Pure strings and states, so the
 * mapping is tested without a browser. The words come from wording.ts (never retyped here) except the few lines
 * below that have no server wording.
 */
import { ADD_CARD_HEADING, ADD_CARD_LINE, capMessage, declineMessage } from './wording.ts';
import type { ConfirmView, PayResult } from './pay-core.ts';

export type SheetAnswer = PayResult | { status: 'signed_out' };

export type SheetState =
  | { kind: 'confirm'; line: string; card: { brand: string; last4: string } }
  | { kind: 'add_card'; heading: string; line: string; reason: 'none' | 'expired' | 'not_usable' }
  | { kind: 'paying' }
  | { kind: 'declined'; message: string }
  | { kind: 'cap'; message: string }
  | { kind: 'gone'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'done' }
  | { kind: 'sign_in' };

export const PAYING_TEXT = 'Taking payment…';
export const DEAL_GONE_TEXT = 'This one is no longer on the market. Nothing was charged.';
export const MISSING_TEXT = 'We could not find that deal. Nothing was charged.';
export const PENDING_TEXT = 'We could not finish that just now. If a payment was taken it will not be taken twice, and the deal unlocks as soon as it clears. Check back in a minute.';
export const UPDATE_CARD_LABEL = 'Update card';
export const ADD_CARD_BUTTON = 'Add card';

/** The state the sheet opens in, from the server's confirm view. A view with the switch off never opens a sheet. */
export function openingState(view: ConfirmView): SheetState {
  if (!view.enabled) return { kind: 'done' };
  if (view.card && view.line) return { kind: 'confirm', line: view.line, card: view.card };
  return { kind: 'add_card', heading: ADD_CARD_HEADING, line: ADD_CARD_LINE, reason: view.needsCard?.reason ?? 'none' };
}

/** The state after the member's Continue, from the server's answer. */
export function stateAfterPay(answer: SheetAnswer): SheetState {
  switch (answer.status) {
    case 'unlocked':
    case 'processing':
    case 'off':
      return { kind: 'done' };
    case 'needs_card':
      return { kind: 'add_card', heading: ADD_CARD_HEADING, line: ADD_CARD_LINE, reason: answer.reason };
    case 'declined':
      return { kind: 'declined', message: answer.message || declineMessage(answer.failure) };
    case 'cap':
      return { kind: 'cap', message: answer.message || capMessage(answer.cap) };
    case 'deal_gone':
      return { kind: 'gone', message: DEAL_GONE_TEXT };
    case 'missing':
      return { kind: 'gone', message: MISSING_TEXT };
    case 'signed_out':
      return { kind: 'sign_in' };
    case 'pending':
    default:
      return { kind: 'error', message: PENDING_TEXT };
  }
}

/** The button that goes to Stripe: "Update card" when a card exists but failed, else "Add card". */
export function cardButtonLabel(state: SheetState): string {
  return state.kind === 'declined' || (state.kind === 'add_card' && state.reason !== 'none') ? UPDATE_CARD_LABEL : ADD_CARD_BUTTON;
}

/** Whether Continue/Update must be disabled (in flight). */
export function isBusy(state: SheetState): boolean {
  return state.kind === 'paying';
}
