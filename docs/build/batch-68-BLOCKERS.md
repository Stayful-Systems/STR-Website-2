# Batch 68: things only Zac can do

1. **After Phase 1 (logos and the failed pack).** Apply the "Batch 68 (Phase 1)" block from `supabase/schema.sql` on
   the STR live database, merge the Phase 1 PR, then on `/admin/ad-packs` put your own owner id in the house account
   list and run a pack on your account. Recommended: do this first, it unblocks your own testing.
2. **Before merging Phase 2 (voices).** Apply the "Batch 68 (Phase 2)" block FIRST: the new code reads its columns and errors without them. Add the British voices marked "not in the house account" (listed in the PR) to the
   ElevenLabs account; apply the "Batch 68 (Phase 2)" block; merge. Until added, those voices are shown but never used.
3. **After Phase 3 (fresh ads and the finish).** Apply the "Batch 68 (Phase 3)" block; look at the demo pack and your
   own pack frames in the PR and say whether they match B012; merge.
4. **Guide wording (PROPOSED).** The guide says: goal Leads if you use Meta's instant form, otherwise Traffic to the
   calculator. Say yes or change it.
5. **Sample videos.** If this session had no ElevenLabs key, the example videos use the cached sample voice; re-run
   `npx tsx scripts/make-ad-samples.ts` with the key set to refresh them (optional).
6. Then Batch 55 step 6 (end-to-end test) can start.
