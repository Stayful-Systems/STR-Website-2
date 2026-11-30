# FINAL COMPLETE PLAN — Batch 70: the Reports tab and PDF downloads

- Branch: `batch-70-reports-tab` (the name you gave; cut from origin/main). Worktree: `/home/user/STR-Website-2` (this container is already isolated, so no extra worktree is needed). Claim issue: none (the repo has no claim-issue convention and no `docs/build/00-index.md`).
- Planned against origin/main **170edb0**. Before Phase 1: `git fetch origin main`. If main has moved, re-check `src/app/leads/**`, `src/lib/leads/**`, `src/lib/ad-packs/download.ts`, `attribution.ts`, `links.ts`, `supabase/schema.sql` (funnel_lead_charges, website_report_charges, website_reports, leaddb_ad_deliveries) and say what changed.
- The decisions file `claude/spec-si-member-ads.md` is not in the repo, so this plan follows your brief as written (your answer).

## Context
Members whose funnel, website or ads produce reports have no place to find all their reports together. The new **Reports** tab inside Leads lists every one, titled by address, with date, ad, cost and a PDF. Members can search, sort, tick single reports or whole months, and download one zip. Nothing is re-run and nothing is charged: each PDF is rebuilt from the saved `leads.result`, the same way `/leads/[id]/pdf` does it today.

## Your answers (locked)
- Zip cap: **100 PDFs**. The route may run up to 300 s. It stops starting new PDFs at about 240 s and lists the rest in `not-included.txt`, so the zip always finishes cleanly.
- Funnel leads with no charge record that are not poor-data show **"Older pricing"**. "Free" appears only where a free report is actually recorded, or the report is poor-data.
- Opening or downloading a report calls `touchLeads`. Listing does not.
- Own Analyser / My deals reports are excluded. The tab is named "Reports". Archived leads are excluded.
- Batch 69 has not started. The block panel and the "From your ad report block" cost are the **last phase**, built only after Batch 69 merges. No stub, and no fake number, before then.

## Recon findings that shape the plan
- Scope: `leadScopeOrPaused(user)` in `src/lib/leads/scope.ts:35` returns `'paused'` or `{ ownerId, role }`. Reads go through `createAdminClient()` with `.eq('user_id', ownerId)`. The Leads tab is `memberCan: true`, so team members see what the owner sees, exactly like `/leads`.
- PDF: `renderReportPdf(result, { brand, preparedFor: email })` returns a Buffer. Brand comes from `pdfBrandForFunnel(parseBrand(funnel.brand))`, which fetches a logo, so it is cached once per funnel in the zip. A usable report means `result.property && result.financials` (pdf route line 42).
- Zip writer (`download.ts`): `zipChunks(sources[])` needs every file up front, and a failed read **errors the whole stream**. To skip failed renders we need one tiny export, `zipEntries(AsyncIterable<{name, bytes}>)`, and `zipChunks` delegates to it. The bytes produced stay identical, and the existing Batch 68 tests prove it. No zip library is added.
- Cost sources (read only, never recomputed):
  - funnel: `funnel_lead_charges.base_pence` (includes the enhanced extra);
  - website: `website_report_charges.pence`, with `status` and `refunded_at`, plus `website_reports.billing_mode='free'`;
  - calculator: `leaddb_ad_deliveries.billable` / `billable_reason`;
  - Batch 69 slot table, added in Phase 8.
- Cost sort and search across those tables cannot be done with plain PostgREST, because `funnel_lead_charges.lead_id` deliberately has no foreign key, so there is no embed. That means **one schema change**: two read-only SQL functions in a `-- Batch 70` block.
- Ad: `ad_pack_lead_links` (match `code`/`ad_id`) + `ad_pack_ads(code, angle)` → `angleLabel`/`adLabelOf` (`links.ts`). Any other case → "Not from an ad". Done as a batch lookup per page.
- Activity: `logActivity(userId, kind, { dedupeKey })`. "Once per UK day" uses `dedupeKey: reports_tab_opened:${ukDay(now)}` (`src/lib/activity/week.ts`).
- Tests: `node:test`, co-located `*.test.ts`. Routes are checked with source-read pins (pattern: `src/app/leads/website/edit/edit-actions.test.ts`).

## Row rules (what appears, and what each column says)
- **Listed:** the owner's non-archived leads that have a usable report, or whose report is held, failed or poor-data (`result` present without financials, `website_reports.state` in `held_cap|held_credit|held_self|failed|expired`, or funnel `status='held'` without a usable result). Leads with no report attempt at all (step-1 only, queued, `awaiting_address`) are not listed.
- **Title:** `coalesce(leads.address, result.property.address)`, then postcode as a fallback.
- **Unavailable:** no `property + financials` → "Report unavailable", no PDF button, no tick box.
- **Cost label:**
  1. funnel charge row → `£x.xx`;
  2. website charge row: `charged`, not refunded → `£x.xx`; refunded → "Refunded"; `unpaid` → "Unpaid";
  3. website `billing_mode='free'` or calculator `billable=false` → "Free";
  4. calculator `billable=true` → "Billed by your lead database" (Phase 8 changes this to "From your ad report block" for Batch 69 slots);
  5. funnel lead, no row, poor-data or unavailable → "Free";
  6. funnel lead, no row, otherwise → "Older pricing".
- **Sorts:** newest (default), oldest, address A–Z, cost (highest first; Free, block and older pricing count as 0; ties newest first). All are done in SQL with `offset/limit 50`.
- **Month tick:** sends `YYYY-MM` plus the current search. The server resolves every usable report in that UK month (Europe/London) that matches the search, so it includes reports on other pages.

---

## [x] Phase 0 — Hand-over files (no code)
- [x] Create branch `batch-70-reports-tab` from origin/main. Write `docs/build/batch-70-PLAN.md` (this plan as a checkbox list, each phase with a blank "Notes:" line) and `docs/build/batch-70-BLOCKERS.md`. Commit.
- Check: `git log -1 --stat` shows both files.
- Notes:

## [x] Phase 1 — Pure helpers (depends on 0)
Files (new): `src/lib/reports-store/params.ts`, `labels.ts`, `filename.ts`, `params.test.ts`, `labels.test.ts` (filename tests sit in labels.test.ts or their own file).
- `params.ts`: `parseReportsQuery(searchParams)` → `{ q (trimmed, ≤80 chars, % and _ escaped), sort ∈ newest|oldest|address|cost, page ≥1 }`; `parseZipRequest(searchParams)` → `{ ids: uuid[] (deduped, non-uuids dropped), months: 'YYYY-MM'[], q }`; `ukMonthKey(iso)` and `monthLabel('2026-11')` → "November 2026"; `groupByMonth(rows)` keeps the sort order.
- `labels.ts`: `costLabel(facts)` per the rules above (pure; the input is the facts the SQL returns); `adLabel(link)` → angle name or "Not from an ad"; `reportAvailable(result)`.
- `filename.ts`: `reportFileName(address, createdAt)` → `"<address> – 30 Nov 2026.pdf"`. It keeps letters, digits, space, `,.'-&()`, replaces anything else with a space, collapses spaces, caps at 120 characters, and uses "Report" when empty. `uniqueNames(list)` adds " (2)", " (3)" and so on.
- Check: `node --test src/lib/reports-store/*.test.ts` passes. It covers: unsafe characters (`/\:*?"<>|`, control characters, `..`) never survive; duplicates are numbered; every cost branch; month grouping; bad sort and page values fall back to the defaults.
- Notes:

## [x] Phase 2 — Schema and list query (depends on 1)
Files: `supabase/schema.sql` (append a `-- Batch 70` block), new `src/lib/reports-store/query-server.ts`, new `src/lib/reports-store/schema.test.ts`.
- SQL: `create or replace function public.reports_page(p_owner uuid, p_q text, p_sort text, p_offset int, p_limit int)`. It returns lead id, created_at, title, postcode, funnel_id, website_id, available, cost facts (funnel pence, website pence/status/refunded, billing_mode, calc billable) and `total` (window count).
  - `language plpgsql stable`, filtered by `l.user_id = p_owner and l.archived_at is null`.
  - It uses `left join`s to the charge tables, `ilike` on address, postcode and `result->property->address`, and an `order by` chosen by `case p_sort`.
- SQL: `public.reports_resolve(p_owner uuid, p_ids uuid[], p_months text[], p_q text, p_limit int)`. It returns only usable reports in scope (ids ∪ months), oldest first, with `p_limit + 1` rows so the cap can be detected.
- Both functions: `revoke all … from public, anon, authenticated; grant execute … to service_role`. The block is idempotent (only `create or replace` and grants), with no new table or column and no change to `ACCESS_COLUMNS`.
- `query-server.ts`: `listReports(ownerId, query)` calls the RPC through `createAdminClient()`, then does one batch lookup of `ad_pack_lead_links`/`ad_pack_ads` for the page's ids. It returns `{ rows, total, pageCount }`. `resolveZipLeads(ownerId, req)` is a thin wrapper.
- Check: `npm test -- ` with the new `schema.test.ts`, which:
  - pins that both functions filter on `p_owner` and `archived_at is null`;
  - pins that they are granted to service_role only;
  - pins that the block contains only `create or replace function`, revoke and grant statements, so it runs twice cleanly;
  - pins that it does not mention `ACCESS_COLUMNS`, `credit_debit` or `insert`/`update`.
  
  `npm run typecheck` must also pass.
- Notes: leads has no website_id, so website/source come from website_reports joined to websites. The schema block ends with `notify pgrst, 'reload schema';` (transfer-schema.test pins that the file ends with it). Tested on a local Postgres 16: it runs twice cleanly, owner scope holds, queued leads are excluded, and cost sort, search and months work. query-server exports listReports, resolveZipLeads and loadReportForPdf.

## [x] Phase 3 — Zip builder (depends on 1)
Files: `src/lib/ad-packs/download.ts` (tiny export only), new `src/lib/reports-store/zip.ts`, new `src/lib/reports-store/zip.test.ts`.
- `download.ts`: add `export async function* zipEntries(entries: AsyncIterable<{ name: string; bytes: Uint8Array }>, now?)`. It holds the existing body, and the entry count comes from what was written. `zipChunks` becomes a wrapper that reads each source and throws `zip_unreadable` as before. No behaviour change.
- `zip.ts`: `reportZipEntries(leads, { render, deadlineMs, now })` is an async generator.
  - It renders one PDF at a time through the injected `render(lead)`, which returns Buffer or throws.
  - On a throw or an empty buffer it skips that report and remembers its title.
  - Once the deadline passes, it stops starting renders and remembers the rest as "took too long, download fewer at a time".
  - If anything was skipped it adds `not-included.txt` last, listing addresses (inside the zip only).
  - Names come from `uniqueNames`.
  
  `renderForZip(lead, brandCache)` mirrors the pdf route exactly: `pdfBrandForFunnel(parseBrand(funnel.brand))`, cached per funnel id, then `renderReportPdf(result, { brand, preparedFor: email })`.
- Check: `node --test src/lib/ad-packs/*.test.ts src/lib/reports-store/zip.test.ts`. That covers:
  - the existing Batch 68 zip tests still pass unchanged (same bytes);
  - a zip with one failing render opens, which the test checks by parsing the end record and central directory: entry count, CRCs, `not-included.txt` present and listing it;
  - the deadline skips the rest;
  - nothing is half-written.
- Notes: download.ts gains zipEntries (byte-identical test added). zip.ts exports reportZipEntries, makePdfRenderer and ZIP_DEADLINE_MS (240 s), and imports PdfBrand from src/lib/pdf/theme.ts.

## [x] Phase 4 — Routes and activity kinds (depends on 2, 3)
Files: new `src/app/leads/reports/zip/route.ts`, new `src/app/leads/reports/pdf/[id]/route.ts`, `src/lib/activity/kinds.ts` (three kinds), new `src/app/leads/reports/routes.test.ts`.
- `zip/route.ts`:
  - Settings: `runtime='nodejs'`, `dynamic='force-dynamic'`, `maxDuration=300`. It is a GET (so a pasted link can be tested).
  - Access: no user → 401; paused → 403; no service role → 503.
  - Request: `parseZipRequest`, then `resolveZipLeads(scope.ownerId, …)`. Ids belonging to someone else are simply never returned. Nothing usable → 404 "No reports to download".
  - Cap: more than 100 → 413 with the plain message "That's more than 100 reports. Download one month at a time."
  - Otherwise it streams `zipEntries(reportZipEntries(…))` as `reports-YYYY-MM-DD.zip`, with `Cache-Control: no-store` and `X-Robots-Tag: noindex`.
  - After the request is built, it calls `touchLeads(ownerId, ids)` and `logActivity(user.id, 'reports_zip_downloaded', { meta: { count } })`. Both are fire-and-forget and never throw.
  - Logs carry counts and codes only.
- `pdf/[id]/route.ts`: validates the uuid, checks scope (paused → 403), confirms the lead belongs to `ownerId` (cheap select of `id`), logs `report_pdf_downloaded` (lead id in meta, no address), then `redirect('/leads/<id>/pdf')`. The existing route stays byte-for-byte untouched and still does its own check and `touchLeads`.
- `kinds.ts`: `reports_tab_opened`, `report_pdf_downloaded` and `reports_zip_downloaded` are all `inApp(…)`, so they count towards weekly active.
- Check: `routes.test.ts` (source pins) passes. It covers:
  - both routes use `leadScopeOrPaused` and return 403 on `'paused'`;
  - every read is filtered by `scope.ownerId` (never by a request value);
  - the cap of 100 is enforced on the server before streaming;
  - no import of charge or credit modules (`charge-server`, `credit_debit`, `ledger`, `analyse`) anywhere in `src/app/leads/reports/**` or `src/lib/reports-store/**`, so nothing can be re-run or charged;
  - no `console.*` line contains `address`, `title` or `q`;
  - the URL carries ids and months only;
  - the three kinds are present.
  
  `npm run typecheck` must also pass.
- Notes: logActivity takes `extras` (not `meta`). The PDF button links to /leads/reports/pdf/<id>, which redirects (303) to /leads/<id>/pdf. zip.ts has `entriesStream`, which awaits touchLeads and the activity log before it closes the stream.

## [x] Phase 5 — The screen (depends on 2, 4)
Files: new `src/app/leads/reports/page.tsx` (server), new `src/app/leads/reports/ReportsList.tsx` (client), `src/app/leads/LeadsNav.tsx` (one entry: `{ href: "/leads/reports", label: "Reports", memberCan: true }`), new `src/app/leads/reports/plain-language.test.ts`.
- `page.tsx`:
  - Reads the user and calls `leadScopeOrPaused`. The layout already handles paused members, and the page returns null as a second guard.
  - Reads `parseReportsQuery(searchParams)` and calls `listReports`.
  - Logs `reports_tab_opened` with dedupeKey `reports_tab_opened:<ukDay>` (never throws).
  - Renders a search box (GET form `?q=`), a sort select, rows grouped by month, and Previous/Next links that keep `q` and `sort`.
  - Shows a one-line explainer: "Leads without an ad tag are charged from your credit at your usual funnel price. Poor-data reports are free."
- `ReportsList.tsx`:
  - Each row shows a tick box (only when available), date, address, ad, cost, and a PDF link to `/leads/reports/pdf/<id>`. Unavailable rows show "Report unavailable".
  - Each month header has a tick box, which adds the month key.
  - "Download (n)" builds `/leads/reports/zip?ids=…&months=…&q=…`. It warns on the client above 100, but the server cap is the real rule.
  - Phone first.
- Check: the plain-language test passes. It covers no jargon and short sentences, copying the `src/app/leads/ads/plain-language.test.ts` pattern. `npm run typecheck`, `npm run lint` and `npm run build` must also pass.
- Notes:

## [ ] Phase 6 — Tests for scope, months and paging (depends on 2, 5)
Files: new `src/lib/reports-store/query.test.ts` (pure tests of the row → view mapping and the RPC argument builder, with a fake `rpc`). Extend `schema.test.ts` if needed.
- Check: `npm test` passes. It covers:
  - the owner id passed to both RPCs is always `scope.ownerId`, including when request ids belong to another owner;
  - month resolution passes exactly the ticked months and the current `q`;
  - page 2 and later pass `offset=50·(page−1)` with the same `q` and `sort`;
  - a cost shown equals the charged figure from the facts (tier £, website £, Free, Older pricing, Refunded).
- Notes:

## [x] Phase 7 — Knowledge and CLAUDE.md (depends on 5)
Files: `src/lib/knowledge/seed.ts` (draft `leads_reports_tab`: where reports are, search/sort/tick months, download a zip, unavailable reports, nothing charged by downloading; no figure typed, and the cap is said as "a limited number at a time, split by month"), `src/lib/knowledge/service-facts.ts` (a "Reports tab" line in the leads section), `CLAUDE.md` (a "Batch 70" section, appended, keeping all the others).
- Check: `npm test` passes (the seed tests check placeholders and that no figure is typed).
- Notes:

## [ ] Phase 8 — Block panel (BLOCKED until Batch 69 merges to main; depends on 5)
Files: `src/app/leads/reports/BlockPanel.tsx` (new), `page.tsx`, `labels.ts`, `supabase/schema.sql` (redefine `reports_page`/`reports_resolve` in the same `-- Batch 70` block to left-join Batch 69's slot table), `labels.test.ts`.
- After 69 merges: merge main, read Batch 69's files (read only), and call `getAdReportStatus(ownerId)` from `src/lib/ad-reports`.
  - The panel shows only when ad reports are on: "7 of 10 reports left", "Next charge £35 + VAT" (both values read from the function, never typed), "Card on file", and a link to Leads → Ad reports.
  - The cost label gains "From your ad report block" for leads with a slot row.
  - The explainer gains the first clause: "Ad leads use your card block."
- Check: `npm test`, `npm run typecheck` and `npm run build` pass, and a `grep` for any literal "7 of 10" or "£35" in `src/app/leads/reports` finds nothing.
- Notes:

## [ ] Final — Review and merge prep
- [ ] A fresh subagent reviews the full branch diff against this plan and replies in 150 words or fewer. Fix any real gaps.
- [ ] Merge origin/main, resolve CLAUDE.md conflicts by keeping both sections, and grep for conflict markers. Rerun `npm test`, `npm run lint`, `npm run typecheck` and `npm run build` (failures only). Push and open a **draft** PR. Stop: the merge is yours.

---

## Files
- **Create:** `src/app/leads/reports/{page.tsx, ReportsList.tsx, zip/route.ts, pdf/[id]/route.ts, routes.test.ts, plain-language.test.ts}` (`BlockPanel.tsx` in Phase 8); `src/lib/reports-store/{params,labels,filename,query-server,zip}.ts` plus their tests and `schema.test.ts`; `docs/build/batch-70-PLAN.md`, `-BLOCKERS.md`.
- **Change minimally:** `src/app/leads/LeadsNav.tsx` (one entry), `src/lib/activity/kinds.ts` (three kinds), `src/lib/ad-packs/download.ts` (`zipEntries` export, same bytes), `supabase/schema.sql` (the `-- Batch 70` block), `src/lib/knowledge/seed.ts`, `service-facts.ts`, `CLAUDE.md`.
- **Must not touch:** `src/lib/ad-reports/**`, the funnel analyse route, `charge-server.ts`, the Stripe webhook, `notify/cap.ts` (Batch 69); ad pack generation, the guide and the ad-sheets import (Batch 71); `src/app/leads/[id]/pdf/route.ts`; `src/lib/funnels/tiers.ts` prices; `ACCESS_COLUMNS`; `src/lib/pdf/render.tsx`.

## Migrations
- One `-- Batch 70` block appended to `supabase/schema.sql`: two read-only functions. It depends on `leads`, `funnel_lead_charges`, `funnel_lead_months` (not read), `website_report_charges`, `website_reports`, `leaddb_ad_deliveries` and `ad_pack_lead_links`, all of which must already be on **production**, not just main. Phase 8 adds a dependency on Batch 69's slot table. It is plpgsql, so creating it before that table exists won't fail, but it must be run after 69's schema is live. Take the CLAUDE.md section heading at merge time.
- Dry runs: none needed. Nothing writes data except `touchLeads` and activity logs.

## Remaining risks (after the fixes above)
- A funnel lead that should have been charged under tiers but whose charge failed shows "Older pricing". This is rare and the label is honest. Rollback: change the wording in `labels.ts`.
- PDF time per report is a guess (about 1 s). The deadline guard keeps every zip valid. If many zips come back with "took too long", lower the cap in one constant. Rollback: change `ZIP_CAP` in `params.ts`.
- `ilike` with no trigram index is fine at today's lead counts (per-owner index on `user_id, created_at`). If it is ever slow, add a `pg_trgm` index in a later batch.
- The whole tab can be rolled back by removing the LeadsNav entry. The routes and functions are harmless if unused.

## Things only you must do
1. **Run the `-- Batch 70` block of `supabase/schema.sql` on the live database** after the PR merges. It only adds two read-only functions and is safe to run twice. Recommended: run the whole file as usual.
2. **Merge order 69 → 70 → 71.** After Batch 69 merges, tell me (or a fresh session) to do Phase 8 (the block panel), then re-run the schema block.
3. **Approve the knowledge draft** `leads_reports_tab` in admin before it goes live to members.
4. **Check the Vercel plan allows 300 s functions.** Other routes already use 300 s, so it should. No new env vars, keys or Stripe changes.
5. **Merge the draft PR and deploy.** These are yours.

## Verification (click-through)
1. Run the schema block, then load `/leads/reports` as a test funnel owner: rows are titled by address, with date, ad and cost.
2. Search part of an address, try each sort, and go to page 2: the search and sort stay applied.
3. Tick two reports and download: a zip with two PDFs named "<address> – <date>.pdf" that match the per-lead PDF.
4. Tick a month and download: every report from that month (including ones on other pages) is in the zip.
5. A poor-data lead shows "Report unavailable" and has no tick box.
6. Sign in as another member and paste the first member's zip link: you get "No reports to download".
7. Automated: `npm test && npm run lint && npm run typecheck && npm run build`.
