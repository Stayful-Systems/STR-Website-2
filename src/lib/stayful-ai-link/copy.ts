/**
 * Batch 22, Phase 2d: every word the Stayful AI panel shows. Approved by Zac on 17 Dec 2026; matches the academy's and the
 * lead database's wording.
 * The name shown is always "Stayful AI". No figure is typed here: a price arrives on a card from the academy.
 */
export const AI_COPY = {
  name: 'Stayful AI',
  open: 'Stayful AI',
  title: 'Stayful AI',
  close: 'Close',
  placeholder: 'Ask about your deals',
  send: 'Send',
  thinking: 'Working on it…',
  confirm: 'Confirm',
  undo: 'Undo',
  micStart: 'Speak your question',
  micStop: 'Stop listening',
  listening: 'Listening… tap the square when you\'re done.',
  hearing: 'Turning what you said into words…',
  leaveWarning: 'You have changes on this page that aren\'t saved. Leave without saving them?',
  intro: 'Hi, I\'m Stayful AI. Ask me about your deals, picks or credit, or tell me what to do. Nothing is paid for until you tap a card to confirm it.',
  errors: {
    unavailable: 'Stayful AI isn\'t able to answer just now. Please try again in a few minutes.',
    academy_unavailable: 'Stayful AI isn\'t able to answer just now. Please try again in a few minutes.',
    model_down: 'Stayful AI isn\'t able to answer just now. Please try again in a few minutes.',
    not_linked: 'Your Intelligence account isn\'t linked to your Academy account yet. Open Intelligence once from the Academy to link it.',
    signed_out: 'You\'ve been signed out. Please sign in again.',
    switched_off: 'Stayful AI isn\'t switched on right now.',
    not_member: 'Stayful AI is for full Academy members.',
    not_allowed: 'Stayful AI isn\'t available on your account.',
    limit_reached: 'You\'ve used all your Stayful AI messages for this month. They reset at the start of next month.',
    card_invalid: 'That confirmation has expired. Ask me again and I\'ll make a new one.',
    card_unavailable: 'I couldn\'t set that up just now. Please try again.',
    action_unrecorded: 'I couldn\'t record that, so I haven\'t done it. Please try again.',
    leads_down: 'I can\'t reach the lead database right now. Please try again in a few minutes.',
    intelligence_down: 'I can\'t reach the Deal Feed right now. Please try again in a few minutes.',
    bad_request: 'I didn\'t understand that. Please try again.',
    network: 'I couldn\'t connect. Check your internet and try again.',
    unknown: 'Something went wrong. Please try again.',
  } as Record<string, string>,
} as const;

export function errorText(code: string): string {
  return AI_COPY.errors[code] ?? AI_COPY.errors.unknown;
}
