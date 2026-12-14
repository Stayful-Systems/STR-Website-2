/**
 * Academy Batch 17, Phase 5: the two admin emails about a deal charge. Pure wording.
 * The body carries the charge id, what it was for and the admin link only: never an address, a deal or the member's email.
 */
export type DealChargeAlertKind = 'fulfil_failed' | 'disputed';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function dealChargeAlertMail(kind: DealChargeAlertKind, chargeId: string, chargeKind: string, adminUrl: string): { subject: string; text: string; html: string } {
  const subject = kind === 'fulfil_failed' ? 'A paid deal use did not complete' : 'A deal charge was disputed';
  const line =
    kind === 'fulfil_failed'
      ? `A card charge was taken but what it paid for did not complete. Charge ${chargeId} (${chargeKind}). It is tried again automatically; if it keeps failing it needs a look.`
      : `A card charge was disputed with the bank. Charge ${chargeId} (${chargeKind}).`;
  return { subject, text: `${line}\nSee it here: ${adminUrl}`, html: `<p>${esc(line)}</p><p><a href="${esc(adminUrl)}">Deal charges</a></p>` };
}
