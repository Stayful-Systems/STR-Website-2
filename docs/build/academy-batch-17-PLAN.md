# Academy Batch 17 PLAN

- Branch: `claude/elegant-volta-y886l6` (STR-Website-2 and Stayful-training)
- Worktree: `/home/user/STR-Website-2` (academy: `/home/user/Stayful-training`)
- Claim issue: Stayful-Systems/STR-Website-2#220
- Status: Phase 0 done; Phases 1-9 to build

# Batch 17: £3.50 per deal use in Stayful Intelligence, on a saved card

## Context
Intelligence runs on prepaid credit today. A Deal Feed open costs 25p to £1 in credit, a full report £4, and the analyser is metered at cost × 5. Zac wants one card price for every user: £3.50 (+ VAT when VAT is switched on) for each deal use. Academy members are charged on their academy card with one confirm click and get a Stripe receipt. Everyone else saves a card once. The £500 membership (academy + Intelligence sold together) includes no deal uses (Zac, 14 Dec).

Zac's decisions (14 Dec):
- Card for the deal uses. Credit stays for the other actions (Today's 5, searches, texts, calls); balances are untouched.
- One £3.50 charge = the open plus the full report.
- The stale-deal money goes back by refund to the card.
- Free members and lead database buyers save their card on their Intelligence customer.

## Recon results (report these first in the PR)
**What £3.50 replaces (seeds; live values on /admin/billing may differ):**

| Paid action | Today | Batch 17 |
|---|---|---|
| Deal Feed open (`openDeal`) | 25p–£1 credit (`deal_open_ladder`) | **£3.50 card, open + full report together** |
| Full report (`analysis_purchases` full_analysis) | £4 credit, less what the open cost | included in the £3.50 |
| Deal analyser run (`/api/analyse`) | metered credit (unit cost × 5) | **£3.50 card per property** (a re-run inside `analysis_reuse_days` is free) |
| PMI add-on | £2 credit | unchanged |
| Today's 5, searches, texts, calls, website/funnel reports, ad report blocks, domains, plans, top-ups, starter pack | various | unchanged |

**Assumption checks:**
1. **Same Stripe account: PARTLY TRUE.** Intelligence's live customers are in "Stayful Systems" (acct_1ToQx…), the same account the lead database uses. The academy's `STRIPE_SECRET_KEY` cannot be proved from code, and Batch 11 treats it as possibly separate. Fix: the academy reports its own Stripe account id in the member answer. Intelligence uses the academy card **only when that id equals its own**; otherwise it falls back to "add your card once". The build is safe either way.
2. **Reusable card at academy signup:** the one-off course checkout does NOT save the card (no `setup_future_usage`, and it is parked). The Batch 11 subscription checkout attaches the card to the subscription, which Stripe sets up for off-session use. Live today: **0 academy members have a saved card** (academy: 1 membership row with no Stripe customer and 0 purchases; Intelligence: 4 academy links, 0 with a card).
3. **Batch 11 merged:** yes (PR #68), switches off. Customer id is in `memberships.stripe_customer_id`.
4. **Batch 10 handover:** live, contract 12. It can carry `{stripe_account, stripe_customer_id}` behind contract 13.
5. **Lead database Batch 13:** £3.50 + £0.70 VAT is fixed in code (it assumes VAT registration, which is still unconfirmed). There is no shared package, so we mirror its pattern and wording and import nothing. Lead database buyers' customers are different Stripe customer objects, so they add a card once; customers are never merged.
6. **VAT:** Batch 11 = £500 including VAT, not registered, automatic tax off. **Default: VAT switch off → charge £3.50**, with a rate setting of 20% ready. Flagged in the PR.
7. `stayful-os-overlap.md` does not exist in any repo. It could not be checked; flagged.

## Gaps, bugs and conflicts with main (checked 14 Dec, branch = origin/main fd69346, no drift)
1. **The analyser runs from 10 places.** `src/lib/analysis/run.ts` is called by `/api/analyse`, `/api/v1/analyse` (public API), the MCP tool `analyse_property`, `/api/f/[token]/analyse`, the funnel queue, website reports, ad-pack examples, ad-report funnels and view-server.
   - **Fix:** charge only the member screen route `/api/analyse`. Internal and house runs are untouched.
   - The API and MCP have no confirm click, so the card can't be charged there without breaking "no charge without a click". **Default:** they stay on credit, listed as unpriced in the PR.
2. **Free opens exist.** Admins and Batch 25 standout picks (`isFreeStandoutOpen`) open free today. **Default:** they stay free, never charged.
3. **The stale-credit cron would pay back £0 on card-paid deals.** It credits back only what the ledger debited, so a card-paid open would settle at 0. **Fix (Phase 7):** check card-paid opens first and refund them to the card. Credit-paid opens follow the old rule.
4. **The admin Activity page reads `member_payments`.** Its kind check doesn't allow a deal charge, so the charges would be missing there. **Fix (Phase 1):** widen the check with `deal_charge`, restating all existing kinds so a re-run never narrows it (Batch 69's pattern). Record each successful charge there too.
5. **The webhook already handles** `payment_intent.succeeded/failed`, `charge.refunded` and `charge.dispute.created`. **Fix:** add a branch on `metadata.kind = 'deal_charge'`; do not add new cases. A dispute marks the row `disputed` and alerts the admin.
6. **A deal retired between the charge and the unlock:** refund automatically and tell the member. The re-check before the charge (Batch 1) stays.
7. **Receipts:** Stripe emails `receipt_email` receipts only in live mode. In test mode, check the receipt link on the charge instead.
8. **Batch 3 member feeds:** they unlock through `openDealAction`, so their wording changes to the card. Update the Batch 3 knowledge line.
9. **`supabase/schema.sql` is one shared file.** Append only at the end, and merge main before each phase (conflicts are likely if another session merges).
10. **Academy repo:** only the member route + test + contract doc. No overlap with Batch 18's files.

## Approach
New module `src/lib/deal-charges/` in STR-Website-2. It mirrors the lead database's `strReports` + `chargeIntent` pattern: record before charging, an off-session PaymentIntent, idempotency per attempt, the SCA/decline mapping, the webhook records, and a cron reconciles. Master switch `deal_charge_enabled` (default **off**): while off, every flow stays on credit exactly as today.

Reuse:
- `ensureStripeCustomer`, `savePaymentMethod`, `cardSummary` (`src/lib/stripe/customer.ts`)
- the off-session PI + setup-mode Checkout pattern (`src/lib/ad-reports/stripe-server.ts`, `stripe-core.ts`)
- the webhook event claim (`src/lib/stripe/webhook.ts`, `stripe_events`)
- `openDeal` (`src/lib/marketplace/open.ts`), the full-analysis purchase path, `/api/analyse` → `src/lib/analysis/run.ts`
- `stale-credit-server.ts`
- `askAcademy`/`member.ts` zod schema, `HEALTH_BODY` (`src/lib/academy-link/health.ts`)

## FINAL COMPLETE PLAN
Branch `claude/elegant-volta-y886l6` in both repos. Plan files: STR-Website-2 `docs/build/academy-batch-17-PLAN.md` and `-BLOCKERS.md`; academy `docs/build/batch-17-CONTRACT.md`. No claim index exists in either repo; claim issue: open `Building: Batch 17` in STR-Website-2 at Phase 0.

- [x] **Phase 0 – Docs** (no deps). Write the plan, blockers and contract; commit. Check: `git log -1`.

  Notes:

- [x] **Phase 1 – Schema, settings, rules** (STR). Files:
- `supabase/schema.sql`: a new "Academy Batch 17: deal charges" block at the end.
  - Table `deal_charges`: user, kind `deal|analyser`, deal_id / property_key, status `pending|requires_action|failed|succeeded|fulfilled|fulfil_failed|refunded`, net/vat/total pence, payer `academy|intelligence`, customer, pm, PI id, attempt, failure_code, timestamps.
  - Unique index: one live charge per (user, deal) and per (user, property_key, reuse window).
  - Table `deal_charge_caps` (user_id, cap).
  - `academy_links` gains `stripe_account`, `stripe_customer_id`, `deal_pm_id`.
  - SQL `deal_charge_claim()`: an advisory lock per user, the daily cap check (UK day, counting pending + succeeded), and the pending row insert.
  - Settings `deal_charge_enabled` false, `deal_charge_net_pence` 350, `deal_charge_vat_on` false, `deal_charge_vat_pct` 20, `deal_charge_daily_cap` 10.
  - RLS on, service role only. Nothing added to `ACCESS_COLUMNS`.
- `src/lib/deal-charges/{settings,rules,wording}.ts` and tests. Rules: price/VAT maths, the cap, the wording.
  - Confirm wording: "This costs £3.50, charged to Visa ending 4242. Continue?" With VAT on: "This costs £3.50 + VAT (£4.20), …".
- Check: `npm test -- deal-charges && npm run typecheck`, plus the schema smoke test in `supabase/tests`.

  Notes: schema block appended (not yet run on any database: no local Supabase in this session). deal_id is uuid; user_id references profiles. Static schema test in src/lib/deal-charges/schema.test.ts.

- [x] **Phase 2 – Handover contract 13** (academy + STR; deps P1).
- Academy `src/app/api/internal/intelligence/member/route.ts` (+ test): when Intelligence advertises contract ≥13 and status is active, the answer adds `stripe: {account, customer_id}`. `account` comes from the academy's Stripe key (cached); `customer_id` from `memberships.stripe_customer_id`. No academy migration (0060 stays unused). Nothing else in the academy changes.
- STR: `member.ts` parses it; `academy-link` stores it on `academy_links`; `HEALTH_BODY` → contract 13; health test updated.
- Backfill: re-ask the academy for every existing link via a `?dry=1` admin/cron route.
- Check: academy `npm run test && npm run typecheck`; STR `npm test -- academy-link`.

  Notes: Intelligence side done (contract 13, stripe columns written null unless active, backfill route /api/internal/academy-links-refresh with ?dry=1, bearer auth only). member-feeds/access.ts and academy-build/hold-server.ts refresh member_status without the stripe columns: Phase 3 must use the academy card only when member_status is active. Academy side done: Stayful-training PR #73 (route + stripe-account.ts + 6 tests; full academy suite green).

- [x] **Phase 3 – Who pays and the card** (STR; deps P1–2). `src/lib/deal-charges/payer.ts` + `card-server.ts` + tests.
- Academy card when all of these hold: the link is active, tier is full, the account ids match, and the customer has a usable off-session card. The PM is taken from customer invoice default → active subscription default → the single card.
- Otherwise the Intelligence profile customer + `stripe_default_payment_method_id` (expiry checked). Otherwise `needs_card`.
- Membership ended, paused, cancelled or tier none → never the academy card.
- An older Intelligence account keeps its own customer and purchases. The academy customer is used for member charges only; `profiles.stripe_customer_id` is never overwritten.
- Add or update card: setup-mode Checkout (a SetupIntent) in the ad-reports pattern. For an academy member it saves to the academy customer as `deal_pm_id`, never touching the subscription default. For others it uses `savePaymentMethod`. An abandoned setup saves nothing.
- Check: `npm test -- deal-charges`.

  Notes: payer.ts (pure) + payer-server.ts (decidePayerFor also returns the academy customer id), card-core/card-server (setup-mode Checkout, metadata kind deal_charge_card; academy target writes academy_links.deal_pm_id only). Webhook branch wired in deps.ts. Own account read with accounts.retrieveCurrent().

- [x] **Phase 4 – Charge engine** (STR; deps P3). `charge-server.ts`, webhook branch in `src/lib/stripe/webhook.ts`, reconcile cron `/api/internal/deal-charges` (`*/10`, `?dry=1`, registered in `vercel.json`).
- The order: re-check the deal is live (as Batch 1), then `deal_charge_claim`, then an off-session PI with key `dealcharge:<id>:<attempt>`. The PI carries `receipt_email`, a description, and metadata kind + id only.
- `requires_action` / `authentication_required`, declines and expired cards → the row is failed, nothing is unlocked, and a plain message offers the update-card path.
- Unclear Stripe errors leave the row pending for the cron, which finds the PI by metadata. A paid use is never left without a record.
- Check: tests including a double click with the same key giving one PI, the cap blocking, and SCA.

  Notes: chargeUse/retryCharge in charge-core/charge-server; deal-live check mirrors open.ts via loadDealById (retired, pending_verify, pending_check = deal_gone). member_payments row id 'pi:<id>', kind deal_charge (PaymentKind + funnel reason 'topup' added). Webhook: paid/failed/refunded/disputed. Dispute ALERT not built yet: Phase 5 adds it with the fulfil-failed alert. Cron /api/internal/deal-charges */10 (reconcile only; Phase 5 adds fulfilment retry).

- [x] **Phase 5 – Fulfilment** (STR; deps P4). When `deal_charge_enabled` is on:
- `openDeal` + full analysis and `/api/analyse` take `paidByCharge` and skip credit (house spend). This is called, not changed, for the credit path.
- Already opened or a full report done (any old price) → unlocked, no charge. Opened at the old price without a report → one £3.50 for the report.
- `fulfil_failed` is retried by the cron; the admin gets an email on the first failure, claimed once.
- Check: `npm test -- marketplace analysis deal-charges`.

  Notes: `paidByCharge` on openDeal/startDealAnalysis/runDealAnalysis = house spend (houseSpend in paid.ts). /api/analyse: 409 already_reported inside reuse days, 402 payment_required with no paid charge; pay first via /api/analyse/pay. Analyser property key = address+postcode+bedrooms (analyser-key.ts). Fulfil tries counted as failure_code fulfil:n; a paid analyser charge undelivered after 30 min becomes fulfil_failed with one admin alert. Screens (Phase 6) must call payForDealAction / cardForConfirmAction and /api/analyse/pay.

- [x] **Phase 6 – Screens** (STR; deps P5). A confirm bottom sheet on the deal page and the analyser, an add-card step ("Add your card. Nothing is charged until you confirm."), decline/SCA/cap messages, and a phone-first layout.
- Check: `npm run lint && npm run typecheck && npm run build` and a Playwright run at 375 and 1280 with Stripe stubbed.

  Notes: DealChargeSheet (bottom sheet on phones, dialog on wide) + DealUnlockButton; sheet-view.ts maps results to states (tested). Analyser (/estimate) opens the sheet on 402, pays via /api/analyse/pay, re-runs. With the switch on, openDealAction redirects to the deal page so no other screen opens on credit (the stage picked on My deals is dropped then). startDealCardAction added (return path sanitised). Build passes. NOT walked in a browser at 375/1280: there is no e2e folder; left for the signed-in walk once test keys exist.

- [x] **Phase 7 – Stale-deal refund** (STR; deps P5). In `stale-credit-server.ts`, a deal paid by card is refunded to the card: refund key `dealcharge-stale:<id>`, once only, `refunded_at` stamped, same window and switch. Credit-paid opens are unchanged.
- Check: `npm test -- stale-credit deal-charges`.

  Notes: Card-paid opens checked first (stale-refund.ts, deps.card); full refund, key dealcharge-stale:<id>, row marked refunded/refund_reason stale. charge_already_refunded counts as done. If the webhook marks the row first, refund_reason stays null. Summary gains cardRefunds/cardPence/cardRows; the admin Grant button refunds card-paid opens too.

- [x] **Phase 8 – Admin, knowledge, docs** (STR; deps P4).
- `/admin/deal-charges`: member, item, date, amount, Stripe id, status, filters, monthly and last-month totals, a per-member cap raise, and a refund button.
- Settings for price, VAT on/rate, cap and the master switch on `/admin/billing`.
- Knowledge drafts in `seed.ts`: new `deal_charge_*`, and existing deal-open and full-report entries updated. Placeholders `{deal_charge_price}` and `{deal_charge_daily_cap}`; a DEAL CHARGES line in `service-facts.ts`.
- A CLAUDE.md section.
- Check: `npm test` (the knowledge seed tests included) and `npm run build`.

  Notes: Placeholder is `{deal_charge_cost}` (global names may not contain "price"). Monthly totals read at most 5000 rows; list shows 200. Analysis/reports knowledge entries not changed. Build and the mobile walk are left for Phase 9.

- [x] **Phase 9 – Gates and PRs.** Final review subagent; lint/typecheck/test/build in both repos; draft PRs. The academy PR is tiny and merges first, as the user asked. The Stripe test-mode run is a blocker until test keys exist.

  Notes: Fresh review found 7 real problems, all fixed with tests (commit 4e8171c; academy 2eef206). Full suite 6149 pass, typecheck clean, lint 0 errors, Vercel preview builds. Not done: Stripe test-mode run and the signed-in 375/1280 walk (need test keys); schema block not yet applied to any database; Supabase advisors not run (block not applied).

**Must not touch:**
- the academy subscription, invoices, Batch 11 entitlement logic, or anything else in the academy beyond the member route
- the Batch 18 files (public pages, sitemap, robots, llms.txt, the Batch 7 homepage)
- `ledger.ts` and the credit SQL (called, not changed)
- the deal analyser figures, the Deal Feed rules, Market Explorer
- `leads.status` / `crm_pushed_at`
- other Supabase or Vercel projects

**Migrations:**
- STR schema block: depends on `academy_links` (Batch 10), `billing_settings`, `deal_opens`, `analysis_purchases`, `stripe_events`, all already in production.
- Academy: none.

**Remaining risks:**
- The academy uses a different Stripe account → members simply add a card once (automatic fallback). Rollback: none needed.
- A wrong charge → admin refund button. Rollback: switch `deal_charge_enabled` off (back to credit).

**Things only Zac must do:**
1. Confirm the academy's Vercel `STRIPE_SECRET_KEY` is the "Stayful Systems" account (recommended: the same account), or accept "add card once".
2. Add Stripe test keys to both projects (credential form) so the test-mode run can happen.
3. In Stripe, add `payment_intent.succeeded`/`payment_failed` and `setup_intent.succeeded` to Intelligence's webhook if missing, and confirm Radar is on.
4. VAT: confirm with the accountant; the switch stays off until then.
5. Apply the STR schema block to production before merge, then switch `deal_charge_enabled` on after the test-mode sign-off.
6. Merge the academy PR first, then STR.

## Verification
- Unit tests per phase: a double click gives one PI, the cap, SCA/decline, an already-unlocked deal is not charged, the stale refund happens once, the payer choice (account mismatch → add card).
- Playwright at 375/1280 with Stripe stubbed: visitor, academy member, free member, non-academy user, suspended.
- Stripe test mode (once keys exist): a member unlocks a deal and runs the analyser, both charged with a receipt and the subscription untouched; a non-academy user saves a card once, then two charges; the admin list totals match the Stripe dashboard.
