/** Academy Batch 17: plain-English wording for deal charges. Pure strings. */
import { formatPounds, type ChargePrice } from './rules.ts';

export const ADD_CARD_HEADING = 'Add your card';
export const ADD_CARD_LINE = 'Nothing is charged until you confirm.';

const BRANDS: Record<string, string> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  amex: 'American Express',
};

export function brandName(brand: string): string {
  const key = brand.trim().toLowerCase();
  if (BRANDS[key]) return BRANDS[key];
  return key
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');
}

export function confirmLine(price: ChargePrice, card: { brand: string; last4: string }): string {
  const cost = price.vatPence > 0 ? `${formatPounds(price.netPence)} + VAT (${formatPounds(price.totalPence)})` : formatPounds(price.netPence);
  return `This costs ${cost}, charged to ${brandName(card.brand)} ending ${card.last4}. Continue?`;
}

export function capMessage(cap: number): string {
  return `You have reached today's limit of ${cap} deal uses. It resets at midnight. Ask us if you need more.`;
}

export function declineMessage(code: string | null | undefined): string {
  switch (code) {
    case 'authentication_required':
    case 'requires_action':
      return 'Your bank needs you to confirm this payment. Please update your card and try again.';
    case 'expired_card':
      return 'Your card has expired. Please add a new card.';
    default:
      return 'Your card was declined. Nothing was charged and nothing was unlocked. Please check with your bank or add another card.';
  }
}
