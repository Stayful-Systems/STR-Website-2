/**
 * Batch 22, Phase 2d: every word the Stayful AI panel shows. DRAFT: wording PROPOSED for Zac to approve.
 * The name shown is always "Stayful AI". No figure is typed here: a price arrives on a card from the academy.
 */
export const AI_COPY = {
  name: 'Stayful AI',
  open: 'Stayful AI',
  title: 'Stayful AI',
  close: 'Close',
  placeholder: 'Ask about your deals',
  send: 'Send',
  thinking: 'Working on it',
  confirm: 'Confirm',
  undo: 'Undo',
  micStart: 'Speak your question',
  micStop: 'Stop listening',
  listening: 'Listening… tap the square when you are done.',
  hearing: 'Turning what you said into words…',
  leaveWarning: 'You have changes on this page that are not saved. Leave anyway?',
  intro: 'Ask about your deals, picks or credit, or tell me what to do. I will show you a card to tap before anything is paid for.',
  errors: {
    unavailable: 'Stayful AI is not available right now. Please try again in a minute.',
    not_linked: 'Stayful AI is not set up for your account yet.',
    signed_out: 'Please sign in again.',
    network: 'The connection dropped. Please try again.',
    unknown: 'Something went wrong. Please try again.',
  } as Record<string, string>,
} as const;

export function errorText(code: string): string {
  return AI_COPY.errors[code] ?? AI_COPY.errors.unknown;
}
