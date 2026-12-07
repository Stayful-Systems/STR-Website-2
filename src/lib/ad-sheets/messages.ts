/**
 * What the lead form screen says when something does not work, in plain
 * English (Batch 35). Codes in, sentences out; nothing from Google or the
 * database is ever shown as it came, and nothing here names a sheet or an
 * account. Pure.
 */

export const NOT_AVAILABLE = 'Lead form link not available yet';

/** What a required thing is called for the operator, never the code. */
const MISSING_LABEL: Record<string, string> = {
  name: 'a name column',
  phone_or_email: 'a phone number or email column',
  postcode: 'a postcode column',
};

/** "a name column, a phone number or email column and a postcode column". */
export function missingText(missing: readonly string[]): string {
  const labels = missing.map((m) => MISSING_LABEL[m] ?? 'a column').filter((v, i, a) => a.indexOf(v) === i);
  if (labels.length <= 1) return labels[0] ?? '';
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

export const SHEET_MESSAGES: Record<string, string> = {
  signed_out: 'Please sign in again.',
  member: 'Only the account owner can set up lead forms.',
  not_available: NOT_AVAILABLE,
  not_configured: NOT_AVAILABLE,
  no_pack: 'Approve your ad pack first, then you can switch to lead forms.',
  bad_link: 'That does not look like a Google Sheets link. Open the sheet, copy the address from your browser and paste it here.',
  not_shared: 'We cannot open that sheet. In Google Sheets press Share, set General access to "Anyone with the link" as a viewer, then check again.',
  not_found: 'We could not find that sheet. Check the link and try again.',
  tab_not_found: 'We could not find that tab in the sheet. Open the tab Meta fills in, copy the address again and try again.',
  taken: 'That sheet is already connected to another account. Use the sheet Meta created for your own form.',
  no_headers: 'We can open the sheet, but its first row is empty. Check the form is connected to this sheet in Meta, then try again.',
  rate_limited: 'Google is busy right now. Please try again in a minute.',
  error: 'Something went wrong. Please try again soon.',
  db: 'Something went wrong. Please try again soon.',
};

/** A sentence for a code; an unknown code reads as a generic try-again, never as the code itself. */
export function sheetMessage(code: string | null | undefined): string {
  if (!code) return SHEET_MESSAGES.error;
  return SHEET_MESSAGES[code] ?? SHEET_MESSAGES.error;
}

/** The headers sentence: which columns the sheet is missing. */
export function headersMissingMessage(missing: readonly string[]): string {
  const what = missingText(missing);
  return what
    ? `We can open the sheet, but it has no ${what}. Check the form asks for them and is connected to this sheet in Meta, then try again.`
    : SHEET_MESSAGES.error;
}

// ── The six guided steps ──

export type SheetStep = {
  /** 1 to 6; the screenshot is public/ad-packs/guide/sheet-<n>.png. */
  n: number;
  title: string;
  /** Exactly one thing to do, in one sentence. */
  action: string;
  detail: string;
  /** A plain-English answer for someone who is stuck. */
  stuck: string;
  shotAlt: string;
};

export const SHEET_GUIDE_URL_DIR = '/ad-packs/guide';
export const sheetShotUrl = (n: number): string => `${SHEET_GUIDE_URL_DIR}/sheet-${n}.png`;
export const sheetShotFile = (n: number): string => `sheet-${n}.png`;

export const SHEET_STEPS: readonly SheetStep[] = [
  {
    n: 1,
    title: 'Make the instant form',
    action: 'In Meta, make an instant form with these questions.',
    detail: 'In Ads Manager choose Instant forms, then Create form. Ask for full name, email, phone number and postcode, then add the questions below. Copy each one so it is worded exactly the same.',
    stuck: 'Meta calls the form a lead form or an instant form. Pick the "More volume" type, add the contact questions Meta offers, then add each question below as a short answer or multiple choice question.',
    shotAlt: 'Meta instant form editor with the questions list open',
  },
  {
    n: 2,
    title: 'Connect the form to a Google Sheet',
    action: 'In Meta, connect the form to a new Google Sheet.',
    detail: 'In Meta Business Suite open Leads Center, then CRM integrations, and choose Google Sheets. Let Meta make the sheet for you and pick your form.',
    stuck: 'If you do not see Google Sheets, open Leads Center from Business Suite and look under Integrations. You need to be the admin of your Facebook Page. Meta asks you to sign in to Google once; use the Google account that should own the sheet.',
    shotAlt: 'Meta Leads Center with Google Sheets chosen as the place leads go',
  },
  {
    n: 3,
    title: 'Make the sheet viewable by link',
    action: 'In Google Sheets, set the sheet so anyone with the link can view it.',
    detail: 'Open the sheet Meta made, press Share, and under General access choose "Anyone with the link" with the role Viewer. We only ever read it, and never change it. The sheet holds your landlords’ contact details, so keep the link private: never post it anywhere or send it to anyone else.',
    stuck: 'Press the green Share button at the top right of the sheet. At the bottom, under General access, change "Restricted" to "Anyone with the link" and make sure the role says Viewer, not Editor. Then press Done.',
    shotAlt: 'The Google Sheets Share box with General access set to Anyone with the link, Viewer',
  },
  {
    n: 4,
    title: 'Paste the sheet link',
    action: 'Paste the link to your sheet and we will check it.',
    detail: 'Copy the address from your browser while the sheet is open. We check that we can read it and that it has a name, a phone number or email, and a postcode.',
    stuck: 'Open the sheet in your browser, click the address bar, copy everything and paste it here. If we cannot open it, check step 3 again: General access must say "Anyone with the link".',
    shotAlt: 'A Google Sheet open with its address highlighted in the browser bar',
  },
  {
    n: 5,
    title: 'Send a test lead',
    action: 'In Meta, send a test lead to your form.',
    detail: 'Open Meta’s lead ads testing tool, pick your Page and your form, and press Create lead. We read the sheet about once an hour, or press Check now to look straight away.',
    stuck: 'Search for "lead ads testing tool" in your browser to find it. Make sure the Page and the form are the same ones you connected to the sheet. A test lead can take a minute to appear in the sheet.',
    shotAlt: 'Meta’s lead ads testing tool with the Create lead button',
  },
  {
    n: 6,
    title: 'Point your ads at the form',
    action: 'In Ads Manager, change each ad’s destination to your instant form.',
    detail: 'Open each ad, find Destination and choose Instant form instead of Website, then pick your form. Keep the ad name exactly as it is: it carries the pack code that tells us which ad each lead came from.',
    stuck: 'You change the destination on the ad itself, not on the campaign. If your campaign was set up for link clicks, make a new campaign with the Leads objective and copy the ads across with the same names.',
    shotAlt: 'Ads Manager ad editor with Instant form chosen as the destination',
  },
];

// ── 2 Dec 2026: lead database customers. The form ends with a button to their calculator, and every form asks bedrooms ──

/** Shown in step 1 for a lead database customer: the thank-you screen's button sends the landlord to their calculator. */
export const THANK_YOU_TITLE = 'Last screen: a button to your calculator';
export const THANK_YOU_HOW =
  'In the form editor open the last screen (Meta calls it the ending or thank-you screen). Set the button to View website, write "Get your free income report" on it, and paste this ad’s link below.';
export const THANK_YOU_BUTTON = 'Get your free income report';
export const THANK_YOU_WHY =
  'Most landlords tap it and see their report straight away. For anyone who does not, we run the report for them the next day from their form answers, and the lead still reaches your lead database.';

/** The bedrooms question every lead database form asks (the report needs it). Same shape as angles.ts LeadFormQuestion. */
export const BEDROOMS_QUESTION: { id: string; label: string; kind: 'choice' | 'text'; options?: string[]; required: boolean } = {
  id: 'bedrooms',
  label: 'How many bedrooms does it have?',
  kind: 'choice',
  options: ['1', '2', '3', '4', '5 or more'],
  required: true,
};

/** A lead database customer's form questions: the ad's own, with the bedrooms question added before the postcode when missing. */
export function questionsForCalculator<Q extends { id: string; label: string; kind: 'choice' | 'text'; options?: string[]; required: boolean }>(questions: readonly Q[]): (Q | typeof BEDROOMS_QUESTION)[] {
  if (questions.some((q) => q.id === 'bedrooms')) return [...questions];
  const at = questions.findIndex((q) => q.id === 'postcode');
  const out: (Q | typeof BEDROOMS_QUESTION)[] = [...questions];
  out.splice(at < 0 ? out.length : at, 0, { ...BEDROOMS_QUESTION, options: [...(BEDROOMS_QUESTION.options ?? [])] });
  return out;
}

/** "What happens to your leads" for a lead database customer. */
export const FORM_LEADS_LD_1 = 'Landlords who tap the button on the last screen get their report straight away, and the lead goes into your lead database.';
export const FORM_LEADS_LD_2 = 'For anyone who does not, we run the report for them the next day from their form answers and send it to your lead database too. You are charged the same way as for any other lead.';

/** Step 3 for a public-link sheet: the one warning that matters. */
export const PUBLIC_LINK_WARNING = 'Your sheet will hold landlords’ names, phone numbers and emails. Anyone with the link can open it, so keep the link private: paste it only here, never post it or send it to anyone.';

/** 2 Dec 2026: the one form a lead database customer makes before their ads exist (sheet first). */
export const LD_FORM_QUESTIONS = [
  { id: 'ownership', label: 'Do you own the property?', kind: 'choice' as const, options: ['Yes, I own it outright', 'Yes, with a mortgage', 'It is owned jointly', 'No'], required: true },
  { id: 'bedrooms', label: 'How many bedrooms does it have?', kind: 'choice' as const, options: ['1', '2', '3', '4', '5 or more'], required: true },
  { id: 'postcode', label: 'What is the property postcode?', kind: 'text' as const, required: true },
];
export const SHEET_FIRST_TITLE = 'First, connect your lead form';
export const SHEET_FIRST_INTRO = 'Your ads collect landlords with a Facebook lead form. Set it up and connect its sheet first: it takes about ten minutes, and as soon as we read your test lead you can make your ads.';
