# Batch 70 — things only Zac can do

Branch `batch-70-reports-tab`. Plan: `docs/build/batch-70-PLAN.md`.

1. **Run the database update.** After the PR merges, run `supabase/schema.sql` on the live database as usual. The Batch 70 part only adds two read-only functions (`reports_page`, `reports_resolve`) that list a member's reports. It changes no data and is safe to run twice. Until it is run, the Reports tab shows an error instead of the list.
2. **Merge order: 69, then 70, then 71.** Batch 69 (ad report blocks) hasn't been built yet. The block panel ("7 of 10 reports left", next charge, card on file) and the "From your ad report block" cost label are Phase 8 of this plan, and they are only built after Batch 69 is on main. When it is, ask a session to "do Batch 70 Phase 8", then run `schema.sql` again.
3. **Approve the knowledge draft.** A new Stayful Intelligence entry, `leads_reports_tab`, is added as a draft. Approve it in admin when you're happy with the wording.
4. **Vercel function time.** The zip download may run for up to 5 minutes (300 s). Other routes already use this, so no change should be needed. If Vercel ever refuses it, the zip still finishes early and lists what it left out.
5. **Merge and deploy.** The PR is opened as a draft. Merging it and deploying are yours.

The spec file `claude/spec-si-member-ads.md` was not in the repo, so the build follows the brief you pasted. If the spec says something different, tell the session.
