# Academy Batch 17 – things only Zac can do

Plan: `docs/build/academy-batch-17-PLAN.md`. Everything is built behind the switch `deal_charge_enabled`
(OFF). While it is off, deals and the analyser keep using credit exactly as today.

1. **Check the academy's Stripe account.** In Vercel, open the academy project, then Settings > Environment
   Variables > `STRIPE_SECRET_KEY`. Check it is a key from the Stripe account named "Stayful Systems" (the same
   account as Intelligence and the lead database). Recommended: yes, the same account. If it is a different
   account, nothing breaks: academy members just add a card once in Intelligence.
2. **Stripe test keys.** The session's Stripe connector reaches live mode only. Give the session Stripe *test*
   keys through the environment's credential form (never in chat), so the test-mode run can happen: a member
   unlocks a deal and runs the analyser; a non-academy user saves a card once.
3. **Stripe webhook (Intelligence).** In Stripe > Developers > Webhooks > the Intelligence endpoint, make sure
   `payment_intent.succeeded`, `payment_intent.payment_failed`, `checkout.session.completed`, `charge.refunded`
   and `charge.dispute.created` are ticked. Also confirm Radar is on (Stripe > Radar; it is on by default).
4. **VAT.** The VAT switch is OFF, matching Batch 11 (the £500 includes VAT; Stayful is not VAT registered yet).
   So a use costs £3.50. Once your accountant confirms registration, turn VAT on in /admin/billing (rate 20%):
   it then costs £3.50 + VAT (£4.20). The lead database's Batch 13 already charges £4.20; the two will differ
   until you decide.
5. **Before merge:** apply the "Academy Batch 17: deal charges" block of `supabase/schema.sql` to the live
   Intelligence database (safe: it only adds, and the switch is off).
6. **Merge order:** the academy pull request first (tiny: the member answer), then Intelligence.
7. **Switching on:** after the test-mode sign-off, turn on `deal_charge_enabled` in /admin/billing.
8. **Not checked:** `stayful-os-overlap.md` does not exist in any repo, so the "does it duplicate Stayful OS"
   check could not be done. Tell us if it lives somewhere else.

## Update 15 Dec 2026
- **Step 1:** the academy Vercel project has **no `STRIPE_SECRET_KEY` at all**, so the academy has no Stripe account yet. Academy
  members therefore save a card once in Intelligence. When a key is added there, use the "Stayful Systems" account's key; then the academy
  card is used automatically (contract 13 compares the account ids).
- **Step 3 done:** the schema block was applied to the live Intelligence database (switch OFF, RLS on, security advisors: only the expected
  "RLS on, no policies" notes).
- **VAT:** Zac confirmed Stayful is **not VAT registered**. VAT stays off: a use costs £3.50. Do not turn the VAT setting on.
- Academy PR #73 merged.
