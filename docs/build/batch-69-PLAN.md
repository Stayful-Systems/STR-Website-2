# FINAL COMPLETE PLAN — Batch 69: SI member ads, Part A (ad attribution on funnels + card-billed report blocks)

> Branch: `claude/zealous-shannon-180xro` (session branch; the brief named `batch-69-member-ads-a`, but this session may only push here) · Worktree: `/home/user/STR-Website-2` · Claim issue: none (repo has no claim issues).

Branch `batch-69-member-ads-a` · worktree `../STR-Website-2-b69` · planned against origin/main **170edb0** (30 Nov 2026).
Gate: no review after R4. Zac said go ahead without one (30 Nov). The spec file `claude/spec-si-member-ads.md` is not in any repo I can reach, so Zac's brief is the record of decisions. Short route: the brief already holds the decisions.

## Context
Paid members who own a funnel can switch on "ad reports". A landlord who arrives from the member's own ad carries a pack code in the link. That landlord's report is paid from the member's card in prepaid blocks of 10 at £3.50 each, not from credit. Every other funnel lead stays exactly as today.

## Zac's answers (30 Nov), on top of the brief
- **VAT.** Stayful is not VAT-registered, so a block is a flat **£35** and the screen says "£35". If `STRIPE_TAX=true`, the code adds 20% (£42) and the screen says "£35 + VAT". The same switch will cover the day Stayful registers.
- **Paid plan** = `isPaid` (src/lib/access.ts:192) only. Trial members see the upgrade prompt.
- **SMS quiet hours** = the existing 8am–8pm UK window (`inSendingWindow`, src/lib/sms/uk-time.ts). Email always sends. A text skipped overnight goes at the next run after 8am.
- **Card capture** = Stripe Checkout in `mode: 'setup'` (a Stripe-hosted "save card" page, usage off_session). The same flow sits behind "Update card" on the Ad reports screen and on /account/billing, which is where the alerts link.
- Brief defaults taken: ad reports OFF with slots left → slots kept, ad-coded leads saved and held, never charged from credit. Alert and contact-only wording drafted for Zac to approve before merge.

## What the code does today, and how the plan handles it
1. **No "poor data, give up" state on funnel leads.** A low-data run is refunded and the lead stays `queued` for retry. Ad leads get their own state in a new table, `ad_report_leads`, with the states `held / running / done / unavailable / contact_only`. A low-quality or failed ad report ends `unavailable` and takes no slot. The quality test reuses `qualityOk({complete: analysisComplete, trustworthy: isTrustworthyReport})` (src/lib/websites/policy.ts:172).
2. **Funnel windows are UTC.** The 20-a-day ad cap uses the UK day: `londonDay` (src/lib/sms/uk-time.ts:47) in TS and `now() at time zone 'Europe/London'` in SQL.
3. **Ad runs must not touch credit.** An ad lead skips `quoteFunnelLead`, the balance check, `reserveSpend` and `finishFunnelLead`'s charge. Its analysis runs as house spend (billedUserId null, the way `example-server.ts` does), paid for by the card blocks. Turnstile and `countAttempt` stay on.
4. **Repeat submissions.** The existing 1-hour dedupe reuses the same lead, and the slot is unique on the lead, so a repeat takes no second slot. A reused lead that already has a result is resent free.
5. **There is no SetupIntent flow and no `payment_intent.payment_failed` handler.** Both are added, for kind `ad_report_block` only. Dispute handling already exists (webhook.ts:1010). The new kind is added to it.
6. **SMS rules.** One GSM-7 segment ending "Reply STOP to opt out". No em dash and no "£" sign beyond what fits. The texts use a short link to /account/billing. Tests check every template with the existing `bodyProblem`.
7. **Slot accounting** sits at account level, so carryover is built in. `slots_paid − slots_used − slots_reserved` = available. A slot is **reserved** when an ad report starts and **used** when it completes and passes the quality check. Otherwise the reservation is released. This stops two reports racing for the last slot after both have already run.
8. **Stripe idempotency.** Reusing a key after a decline would return the same failed result, so the key is `adblock:<owner>:<block_no>:<attempt>`. There is one block row per block number, and at most one block that is not yet paid per owner (partial unique index).

## Phases (each ≤ ~5 files; checks are commands)

### [x] Phase 0 — Handover files
- Write `docs/build/batch-69-PLAN.md` (this plan as checkboxes with Notes lines) and `docs/build/batch-69-BLOCKERS.md`, then commit. Check: `git log -1 --stat`.


Notes:

### [x] Phase 1 — Schema (`-- Batch 69` block at the end of supabase/schema.sql) + SQL smoke test
- Tables, all with RLS on and service role only:
  - `ad_report_accounts` (owner_id pk, switched_on, state `active|payment_failed|contact_only|plan_ended|off`, failed_at, slots_paid, slots_used, slots_reserved, declines, disputes, updated_at)
  - `ad_report_blocks` (id, owner_id, block_no, size, price_pence, vat_pence, amount_pence, status `pending|paid|failed|disputed`, attempts, payment_intent_id, failure_code, created_at, paid_at). Unique `(owner_id, block_no)`, plus a partial unique index on owner where status in ('pending','failed'). **No FK to leads.** These rows are kept for 6 years.
  - `ad_report_slots` (lead_id pk with no FK, so it survives lead deletion; owner_id, block_id, used_at)
  - `ad_report_leads` (lead_id pk references leads on delete cascade; owner_id, funnel_id, pack_code, state, reason, created_at, started_at, finished_at)
  - `ad_report_alerts` (dedupe_key pk, owner_id, kind, channel, sent_at)
- billing_settings seeds: `ad_report_price_pence 350`, `ad_report_block_size 10`, `ad_report_recharge_at 8`, `ad_report_daily_cap 20`, `ad_report_grace_hours 24`.
- Functions, each locking the account row `for update`:
  - `ad_report_reserve(p_lead)` returns `reserved | held_cap | held_slots | held_off | already`
  - `ad_report_consume(p_lead)`: inserts the slot (`on conflict do nothing`, giving `already`), moves reserved → used, refuses if `funnel_lead_charges` has the lead, and returns `recharge_due` when available ≤ size − recharge_at and no unpaid block exists
  - `ad_report_release(p_lead)`
  - `ad_report_block_open(owner)` returns the next block_no/attempt, or the existing unpaid block
  - `ad_report_block_paid(block, pi)` / `ad_report_block_failed(block, code)`: idempotent state changes. Paid adds `size` to slots_paid once.
- Smoke test `supabase/tests/batch-69-ad-reports-smoke.sql`:
  - two consumes on 1 slot: one succeeds, one is refused
  - the 8th consume returns `recharge_due` once, and repeats do not return it again
  - a 21st reserve on one UK day gives `held_cap`
  - `funnel_lead_charges` lead refused
  - block_paid twice adds the slots once
- Check: CI pattern locally: `psql -f supabase/tests/shim.sql -f supabase/schema.sql -f supabase/schema.sql -f supabase/tests/batch-69-ad-reports-smoke.sql` (schema twice), and `npm test` (a TS test reads schema.sql: the seeds equal the defaults; no new table in `ACCESS_COLUMNS`).


Notes: added helper `ad_report_setting(key, default)` (service role). `ad_report_block_failed(p_disputed)` also moves an active account to payment_failed. SQL functions: ad_report_reserve/consume/release/block_open/block_paid/block_failed, results as in the plan (consume also returns `no_slot`, `not_ad`, `charged_by_funnel`). Postgres 16 is installed locally for smoke runs.

### [x] Phase 2 — Core library `src/lib/ad-reports/` (pure + server) — depends on 1
- `settings.ts` (reads the 5 rows; defaults pinned to the seeds), `rules.ts` (pure: price and VAT from `STRIPE_TAX`; state machine; alert schedule: decline, grace−12h, grace−2h, switch; countdown text), `store.ts` (Supabase calls to the RPCs).
- `consume-server.ts` exports:
  - `isAdLead(leadId)`
  - `startAdReport(leadId)`, which calls reserve
  - `consumeAdReport(leadId, {complete, trustworthy})`, source-agnostic: quality fail → release + `unavailable`; pass → consume + mark `done`; `recharge_due` → `void chargeNextBlock(owner)`
  - `releaseAdReport`
  - `getAdReportStatus(ownerId)` (for Batch B): `{state, switchedOn, left, size, nextChargePence, vatPence, countdownEndsAt, heldCount}`
- Tests: `rules.test.ts`, `consume.test.ts` (fake store). They cover: a failed / repeat / poor-data report takes no slot; another member's code counts as no code; no slot gives held and no credit call; the 8th triggers one charge call even across retries.
- Check: `npm test -- src/lib/ad-reports` then `npm run typecheck`.


Notes: logic is in `consume.ts` (deps injected; testable), `consume-server.ts` is the live wrapper (server-only, not importable under node --test). `charge-hook.ts` exports a no-op `chargeNextBlock(ownerId)` for Phase 3 to fill. `attribution.ts adCodeForOwner`, `store.ts liveAdReportStore`, `rules.ts` (blockPrice, alertsDue, switchAt, countdownText, leftLine, priceLine), `adReportStatus` behind `getAdReportStatus`. Release/fail never demote a `done` lead.

### [x] Phase 3 — Stripe: save card, block charge, webhook — depends on 2
- `src/lib/ad-reports/stripe-server.ts`:
  - `startCardSetup(ownerId, returnTo)`: Checkout `mode:'setup'`, `setup_intent_data.metadata {kind:'ad_report_card', user_id}`, usage off_session
  - `chargeNextBlock(ownerId)`: `block_open`, then an off-session PaymentIntent from `profiles.stripe_default_payment_method_id`, key `adblock:<owner>:<n>:<attempt>`, metadata `{kind:'ad_report_block', user_id, block_no, size}` (**no landlord or address data**). Success → `block_paid` + `recordPayment(paymentFromIntent)` + receipt email. Decline or `requires_action` → `block_failed` + state `payment_failed` + `failed_at` + the decline alert. It refuses unless `isPaid` (plan ended → state `plan_ended`, no block).
- `src/lib/stripe/webhook.ts` (minimal):
  - `checkout.session.completed` mode setup kind `ad_report_card` → `savePaymentMethod` + `recordActivity('ad_report_card_added')` + `onCardUpdated(owner)`
  - `payment_intent.succeeded` / `payment_intent.payment_failed` for kind `ad_report_block` → the same idempotent functions
  - `charge.dispute.created` on an `ad_report_block` charge → `block_failed('disputed')` + decline flow + an email to `adminEmails()` (no landlord data)
  - `payment_method.attached` for an owner in `payment_failed` / `contact_only` → `onCardUpdated`
- `onCardUpdated`: charge the block → on success, state `active`, then drain held reports oldest first.
- Tests: `stripe.test.ts` (fake Stripe: idempotency key per attempt, metadata keys allow-list, free member refused, VAT on/off amounts) + additions to `webhook.test.ts` (success/fail/dispute for the new kind; existing kinds unchanged).
- Check: `npm test -- src/lib/ad-reports src/lib/stripe` and `npm run typecheck`.


Notes: activity kinds added here (not Phase 7). `stripe-core.ts` (deps) / `stripe-server.ts` (live): startCardSetup, chargeNextBlock, onCardUpdated, switchOn, switchOff. Hooks for Phase 6: `decline-hook.ts onBlockDeclined(ownerId, blockNo, {disputed})` and `drain-hook.ts drainHeldReports(ownerId)` are no-ops to fill. `block_open` returns `in_flight` for a pending block (stale after 15 min) so two card events never charge twice. member_payments kind widened to `ad_report_block`. Also touched `src/lib/stripe/deps.ts` and `src/lib/payments/{rules,server}.ts`.

### [x] Phase 4 — Funnel attribution + branch in the analyse route and queue drain — depends on 2
- `src/app/f/[token]/page.tsx` + `src/app/estimate/page.tsx`: read `ad`, `utm_*`, `fbclid` from the landing URL and send `sources` with the analyse POST.
- `src/app/api/f/[token]/analyse/route.ts`:
  - After `captureLead`, save `lead_sources` with `parseSources` (src/lib/websites/sources.ts:57) the way `api/s/[slug]/lead` does.
  - Then validate the code synchronously with `matchLeadToAd` semantics (`codes.ts normaliseCode/parseCode` + the owner's pack ads; a `foreign_code` counts as no code). If the code is valid and the owner has an account row, insert `ad_report_leads`.
  - Then `void linkLeadToPackAd(leadId).catch(()=>{})`.
  - Ad lead: `startAdReport` → reserved: run as house spend → `consumeAdReport`/release. Held: answer the landlord "report on its way" and run no analysis.
  - Untagged lead: today's path, unchanged.
- `src/lib/funnels/charge-server.ts`: `chargeFunnelLead` returns null early when `ad_report_leads` has the lead (belt and braces with the SQL refusal).
- `src/app/api/internal/funnel-queue/route.ts`: skip ad leads (the Phase 6 cron drains them).
- Tests: `src/lib/ad-reports/funnel-branch.test.ts` (an untagged lead never touches a block; a pack-coded lead is never charged by `funnel_lead_charge`; lead_sources is saved before the run) + one in `charge-server`'s existing test file.
- Check: `npm test -- src/lib/ad-reports src/lib/funnels` and `npm run typecheck`.


Notes: `stampAdLead({leadId, funnel, body})` (funnel-server.ts) saves lead_sources then stamps; `runAdLead` (funnel-branch.ts) is the ad path; owner email via `notifyOwnerOfLead`. A reused lead that already has a report is not stamped. `linkLeadToPackAd` skips non-website leads, so funnel leads get no ad_pack_lead_links row yet (the charge does not depend on it; ad-packs is out of scope).

### [x] Phase 5 — Contact-only form — depends on 4
- `src/lib/ad-reports/contact-only.ts` (`adRouteMode(funnel, code)` returns `full | contact_only`. It is contact-only when the code is valid and the state is `contact_only`, or when the state is `off` / `plan_ended` with no slots left past grace).
- The funnel page renders a short form (name, phone, postcode) with neutral wording.
- `src/app/api/f/[token]/contact/route.ts`: Turnstile, then save a lead with `ad_report_leads.state='contact_only'`. No report, no charge.
- Wording (draft, Zac approves): "We're not running reports right now. Leave your details and we'll be in touch." Nothing about payment.
- Test: `contact-only.test.ts`. Check: `npm test -- src/lib/ad-reports` and `npm run typecheck`.


Notes: `funnelAdMode(funnel, rawCode)` looks the owner up by funnel id and fails open to full. Wording constants in contact-only.ts (TITLE, BODY, THANKS; drafts for Zac). The contact route stamps `ad_report_leads` only when the server-side mode is contact_only (so no address-less lead is ever held for the drain). Validators: `isUkPhone` (websites/checks.ts), `normalisePostcode` (market/goals.ts).

### [x] Phase 6 — Alerts + cron — depends on 3
- `src/lib/notify/cap.ts`: add the message class `'billing'` with `BILLING_KINDS = ['ad_report_billing']`, and export `capExempt(kind)` true only for those. Test: no existing `SendKind` is exempt, and the exemption is reachable only from `src/lib/ad-reports/alerts.ts` (grep test).
- `src/lib/ad-reports/alerts.ts`: four alerts, email + SMS (`profiles.mobile`, `numberStopped` respected), dedupe key `adrep:<owner>:<block_no>:<kind>:<channel>`. Each links to /account/billing and says "Pause your ads in Meta now, they are still spending your money." No landlord data in any alert.
- `src/lib/email/ad-reports.ts`: templates.
- `src/app/api/internal/ad-reports/route.ts` (`authoriseInternal`, `?dry=1` writes and sends nothing and lists what is due):
  - send due alerts once
  - switch to `contact_only` at failed_at + grace
  - mark `plan_ended` for members who are no longer paid
  - drain held reports oldest first within the daily cap and available slots (≤5 per run, 15 s budget like funnel-queue)
  - one `vercel.json` line: `13,43 * * * *`
- Tests: `alerts.test.ts`:
  - decline → each alert sent once → contact-only at 24h → card update reopens and drains oldest first
  - dispute = decline + admin email
  - SMS quiet hours defer the text, not the email
  - every SMS template passes `bodyProblem`
- Check: `npm test -- src/lib/ad-reports src/lib/notify` and `npm run typecheck`.


Notes: cron core `runAdReportsCron({dry, now}, deps)` in `src/lib/ad-reports/cron.ts` (for the Phase 8 admin buttons); route `/api/internal/ad-reports`. Email wording lives in `alerts.ts alertEmailCopy` (testable); `src/lib/email/ad-reports.ts` renders it. `capExempt`/`BILLING_KINDS` in notify/cap.ts. Hooks use dynamic imports to avoid a cycle. `liveDrainDeps` in funnel-server.ts. Held leads with no address/archived/missing funnel become `unavailable`.

### [x] Phase 7 — Member screen + activity kinds — depends on 3, 6
- `src/app/leads/ads/reports/page.tsx` + `AdReportsPanel.tsx` + `actions.ts` (owner only, `ownerIdOrNull`; funnel owners only):
  - card on file (add/update → `startCardSetup`)
  - switch on (charges the first block; no card → card setup first, then the charge on return) / off
  - "7 of 10 reports left", "Next charge £35" (or "+ VAT" when STRIPE_TAX), state and countdown
  - free/trial members see an upgrade prompt and cannot switch on (the server action re-checks `isPaid`)
  - a link from the existing Leads ads screen; **no new header item**
- /account/billing: one "Update card for ad reports" button using the same action (minimal touch).
- `src/lib/activity/kinds.ts`: `ad_reports_switched_on`, `ad_report_card_added` (recordOnly).
- Test: `actions.test.ts` (a free member is refused; switch-on charges exactly one block).
- Check: `npm test` (whole suite), `npm run lint`, `npm run typecheck`.


Notes: screen logic in `src/lib/ad-reports/screen.ts` (tested). The /leads/ads link is in `LiveActions.tsx` (every ads state except "cannot use yet"). The billing page reads `ad_report_accounts` with the admin client to show the "Card for ad reports" link. Activity kinds were done in Phase 3.

### [x] Phase 8 — Admin → Ad packs section + knowledge + docs — depends on 6
- `src/app/admin/ad-packs/AdReports.tsx` + `ad-reports-actions.ts`:
  - per member: state, blocks bought, slots used, held, declines, disputes, untagged funnel leads; totals
  - cron Dry run / Run buttons (the `ImportButtons` pattern from AdSheetsPanel.tsx:30)
  - passed in through `page.tsx` / `AdPacksPanel.tsx` (one section)
- Knowledge: draft `ad_reports_what`, `ad_reports_blocks`, `ad_reports_declines` in `src/lib/knowledge/seed.ts`; placeholders `{ad_report_price_pence}`, `{ad_report_block_size}`, `{ad_report_daily_cap}`, `{ad_report_grace_hours}` in `placeholders.ts`; an AD REPORTS block in `service-facts.ts`.
- CLAUDE.md section "Batch 69" (number taken at merge).
- Check: `npm test`, `npm run lint`, `npm run build`.


Notes: price placeholder is `{ad_report_cost}` (tests ban "price" in names). Admin "Set active" only from contact_only/payment_failed, re-reads state first. The ad-reports cron line sits before website-transfers (a test pins that one as the last cron).

### [x] Phase 9 — Review + merge prep
- A fresh subagent reviews the whole diff against this plan and the brief's §6 list (credit/card charged twice, free/paid leak, landlord data in Stripe/logs/alerts, Dry runs, idempotent schema, ACCESS_COLUMNS unchanged, cap exemption reachable only by billing).
- Merge origin/main, rerun every check, open a draft PR. **Stop: the merge is Zac's.**


Notes: independent review found 5 defects + gaps, all fixed: stale `running` recovery (`ad_report_recover_stale`, run by the cron), a stale pending block checks its earlier PaymentIntent before retrying, `switch_on_pending` so switching on with no card completes after the card is saved, `already` always answers "on its way", the funnel queue reads 25 and runs at most 5 untagged (ad leads cannot starve it), stale failure webhooks are ignored, the credit guard falls back to lead_sources.ad_code. Not done: `ad_report_slots.block_id` (account-level accounting makes it unnecessary).

## Files
- **Create:** `src/lib/ad-reports/**`, `src/app/leads/ads/reports/**`, `src/app/api/internal/ad-reports/route.ts`, `src/app/api/f/[token]/contact/route.ts`, `src/app/admin/ad-packs/AdReports.tsx`, `ad-reports-actions.ts`, `src/lib/email/ad-reports.ts`, `supabase/tests/batch-69-ad-reports-smoke.sql`, `docs/build/batch-69-*.md`.
- **Touch minimally:** `supabase/schema.sql` (Batch 69 block only), `vercel.json` (one line), `src/app/api/f/[token]/analyse/route.ts`, `src/app/f/[token]/page.tsx`, `src/app/estimate/page.tsx`, `src/app/api/internal/funnel-queue/route.ts`, `src/lib/funnels/charge-server.ts`, `src/lib/stripe/webhook.ts`, `src/lib/notify/cap.ts`, `src/lib/activity/kinds.ts`, `src/app/admin/ad-packs/{page,AdPacksPanel}.tsx`, `src/app/account/billing/BillingClient.tsx`, knowledge files, CLAUDE.md.
- **Do not touch:** ad pack generation, the guide, `targeting-recipe.ts`, `src/lib/ad-sheets/**`, any Reports tab, funnel tier prices (`tiers.ts`), the Academy and lead database ad routes (`src/lib/leaddb/**`), `ACCESS_COLUMNS`, `leads.status` / `leads.crm_pushed_at` writes for ad flows.

## Migrations
One idempotent "-- Batch 69" block (`create table if not exists`, `create or replace function`, `drop policy if exists` before create, `on conflict do nothing` seeds). It depends on these, which are already on production: `profiles`, `leads`, `funnels`, `funnel_lead_charges`, `billing_settings`, `member_payments`, `ad_pack_ads`. Block and section numbers are taken at merge time.

## Remaining risks (each with a rollback)
- An off-session charge fires twice on retries. Guarded by the unique block row and the per-attempt key. Rollback: refund in Stripe, set `switched_on=false`.
- The contact-only form shows wrongly. Rollback: set the account state to `active` in admin. The code path only triggers on a valid code.
- The analyse route regresses for untagged leads. The diff only adds a branch, and the existing tests must pass unchanged. Rollback: revert the Phase 4 commit.

## Things only Zac must do
1. **Run `supabase/schema.sql`** on live after merge (it is safe to run twice).
2. **Stripe dashboard:** add `checkout.session.completed`, `payment_intent.payment_failed`, `payment_method.attached` and `charge.dispute.created` to the live webhook's events, if any are missing.
3. **Approve the wording** for the 4 alerts (email + SMS) and the contact-only form before merge. They are drafted in `src/lib/email/ad-reports.ts` / `contact-only.ts`.
4. **Leave `STRIPE_TAX` off** until Stayful is VAT-registered. Turning it on makes blocks £42.
5. **Test-mode click-through** (brief §8), then merge the PR and deploy.
6. Optional: commit `claude/spec-si-member-ads.md` so Parts B and C can read it.

## Verification
- `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`.
- The schema-twice + smoke SQL as in CI (`.github/workflows/ci.yml`).
- Zac's §8 Stripe test-mode checklist (cards 4242…, 4000…9995, 4000 0025 0000 3155).
