/**
 * The lead form sheet guard (Zac, 2 Dec 2026): a lead database customer connects their public lead form sheet BEFORE they
 * can make ads; if the connection is later lost they are emailed, their calculator pauses and new ads lock, until the sheet
 * is connected again (a test lead read).
 *
 *   off      ad_sheets_enabled is off, or not a lead database customer: no rule applies (everything as before)
 *   needed   never connected yet (no link, or one still waiting for its first test lead): no ads can be made or downloaded
 *   active   connected and read: everything works
 *   lost     was connected once, and is now unreadable, waiting again or disconnected: calculator paused, ads locked
 *
 * Pure: no network, no database, no server-only.
 */

export type SheetGuard = 'off' | 'needed' | 'active' | 'lost';

export type GuardLink = { state: 'waiting_test_row' | 'active' | 'error' | 'disconnected'; everActive: boolean } | null;

export function sheetGuard(i: { enabled: boolean; leadDb: boolean; link: GuardLink }): SheetGuard {
  if (!i.enabled || !i.leadDb) return 'off';
  if (i.link && i.link.state === 'active') return 'active';
  if (i.link && i.link.everActive) return 'lost';
  return 'needed';
}

/** Ads may be made and downloaded. */
export const adsOpen = (g: SheetGuard): boolean => g === 'off' || g === 'active';

export const SHEET_NEEDED_MESSAGE = 'Connect your lead form sheet first. Follow the steps below, then make your ads.';
export const SHEET_LOST_MESSAGE = 'Your lead form sheet is no longer connected, so your calculator is paused and new ads are locked. Make the sheet viewable by link again, or paste its link again, and send a test lead.';
export const SHEET_DOWNLOAD_MESSAGE = 'Connect your lead form sheet to download your ads.';

/** The one email when a connected sheet is lost (a service notice about their account, outside the daily cap). */
export function lostEmailCopy(): { subject: string; title: string; lines: string[]; cta: { label: string; path: string } } {
  return {
    subject: 'Your lead form sheet is no longer connected',
    title: 'Your lead form sheet is no longer connected',
    lines: [
      'We could not read the Google Sheet your Facebook lead form saves its leads into. It may have been made private, deleted or disconnected.',
      'Until it is connected again, your calculator is paused and you cannot make new ads. Leads you have already received stay where they are.',
      'To fix it, open the sheet in Google Sheets, press Share and set General access to "Anyone with the link" as a viewer. Or paste the sheet link again on your ads page and send a test lead.',
    ],
    cta: { label: 'Reconnect my lead form', path: '/leads/ads' },
  };
}
