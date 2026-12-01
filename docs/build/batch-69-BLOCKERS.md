# Batch 69: things only Zac can do

Plain English. Do these after the pull request is ready, in this order.

1. ~~**Approve the wording before merge.**~~ **Done: Zac approved the wording, 30 Nov.** There are four alerts, each sent by email and text: the card was declined, about 12 hours left, about 2 hours left, and "your funnel is now contact-only". There is also the short "contact-only" form landlords see. The drafts are in `src/lib/email/ad-reports.ts` and `src/lib/ad-reports/contact-only.ts`. Every alert says "Pause your ads in Meta now, they are still spending your money." *Recommended:* read them in the PR and reply with any changes.
2. ~~**Stripe webhook events.**~~ **Done: Zac confirmed the live webhook already has these events, 30 Nov.** In Stripe (Developers → Webhooks → your live endpoint), make sure these events are ticked: `checkout.session.completed`, `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_method.attached`, `charge.dispute.created`. Without them, a saved card or a declined block is not picked up. *Recommended:* tick any that are missing, in test mode as well.
3. **Leave `STRIPE_TAX` off** in Vercel while Stayful is not VAT-registered. A block is then a flat £35. Turning it on makes every block £42 (£35 + 20% VAT).
4. **Try it in Stripe test mode** with the click-through checklist in the brief (§8): card 4242…, the declining card 4000 0000 0000 9995, and the card that needs a bank check, 4000 0025 0000 3155.
5. **Run `supabase/schema.sql`** on the live database after merging. It is safe to run twice. The new tables only hold ad report accounts, blocks and slots.
6. **Merge the PR and deploy.** The new cron (`/api/internal/ad-reports`, twice an hour) starts with the deploy.
7. *Optional:* commit the spec `claude/spec-si-member-ads.md` to the repo. I couldn't find it anywhere, so Parts B and C will need it.
