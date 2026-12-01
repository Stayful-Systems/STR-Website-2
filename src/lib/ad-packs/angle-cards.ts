/**
 * Customer ad packs, three different angles (Zac, 30 Nov 2026): the catalogue of angles a customer's ad may tell.
 *
 * Hand-ported from the ad kit's ANGLES.md (stayful-ads, section 3: ~130 landlord web meetings). Only the angles that suit
 * ANY operator are here (Zac, 30 Nov): 3a, 9, 5, 16, 17, 8, 7, 3b, 1, 2, 6, 12, 13, 15. Never here: 4 (needs the operator's
 * own reviews), 14 (audience parked), 18 (not a lead angle), 10 (needs local proof), 11 (needs a photo of the annexe).
 * Angle 3 ("use it yourself") is on hold in the kit and is only a benefit line inside 3a, 6 and 15.
 *
 * From each kit card: the trigger (who it is for), the 2-3 benefits to lead with, the landlord's own register (words like
 * "take-home", "after fees", "pay its own way", "hands-off", "you stay the owner", "a short-term let, like an Airbnb";
 * never "yield", "voids", "AST", "passive income" or a town) and the watch-outs (8 and 12 talk about the PROPERTY, never the
 * viewer's money: Meta's personal-attributes rule). NOTHING of the kit's proof is ported: no Stayful figure, photo, screen,
 * review or testimony (angle-cards.test.ts pins it).
 *
 * Each card carries the ad kit's attributes (register/ATTRIBUTES.md: persona, message, hook type) so difference.ts can
 * tell two ads apart, the TELLING of the pack's one example it uses (stills-figures.ts tellingFigures), and its copy, in
 * the same slots and rules as ld-angles.ts (offer first, "you stay the owner", one labelled example, CTA last, no question
 * in a first sentence, numbers spelled out in a voiceover). PR 2 has Claude write these per pack; these templates stay as
 * the fallback.
 *
 * Pure: no network, no database, no server-only.
 */
import type { StillsObject } from './stills-copy.ts';

/** The catalogue's angle ids (the kit's numbering). */
export const STORY_ANGLES = ['3a', '9', '5', '16', '17', '8', '7', '3b', '1', '2', '6', '12', '13', '15'] as const;
export type StoryAngle = (typeof STORY_ANGLES)[number];

export function isStoryAngle(v: unknown): v is StoryAngle {
  return typeof v === 'string' && (STORY_ANGLES as readonly string[]).includes(v);
}

/**
 * How an ad shows the pack's ONE labelled example (Zac, 30 Nov: one example, told three ways):
 *   compare   rent from a tenant against the short-term let's take-home
 *   empty     nothing coming in while it sits empty, against the take-home
 *   ledger    every cost line, down to the take-home
 *   quietest  the take-home of the example's quietest month (lead database only: it needs the 12 months)
 *   year      the 12-month shape of the bookings, with the month's take-home
 *   big       one big take-home number
 */
export const TELLINGS = ['compare', 'empty', 'ledger', 'quietest', 'year', 'big'] as const;
export type Telling = (typeof TELLINGS)[number];

/** The three kinds of ad in a pack (one of each). */
export type PackFormat = 'video' | 'photo' | 'carousel';

/** ATTRIBUTES.md hook types. */
export type HookType = 'question' | 'number' | 'accusation' | 'story' | 'demo' | 'comparison' | 'other';

export type AngleCard = {
  id: StoryAngle;
  /** The kit's name. */
  name: string;
  /** The label in the ad name (`SI-3F9A2C-9-2 · Honest numbers`) and on the ads screen. */
  label: string;
  persona: string;
  message: string;
  hookType: HookType;
  telling: Telling;
  /** Formats this angle tells best, best first (the planner's preference). */
  prefer: readonly PackFormat[];
  /** Only when the example can show it (8 and 12: the quietest month). */
  needs?: 'quietest_month';
  /**
   * 1 Dec 2026 (Zac: use the kit's ads): where the words come from. `kit:` an approved or live ad in stayful-ads (copy/*.md,
   * outputs/B00N), ported word for word with only the Stayful parts swapped (the name for {company}, "our fee" for {fee}, the
   * kit's example for the customer's {figure}, no town, "Tap Get quote" for the free income report, "every guest is checked"
   * dropped: the customer's own service is not known). `proposed:` a hook drafted in ANGLES.md, waiting for Zac's approval.
   */
  source: string;
  proposed: boolean;
  concept: { sentence: string; doubt: string; forWho: string };
  // The copy, in ld-angles.ts's slots ({in_area}, {manage}, {fee}, {figure|x}, {opt|x}, {company}, {short_in}, {spoken_in}, {places}).
  // Hook first, like the kit (Zac, 1 Dec 2026): the landlord's situation opens, the free income report closes.
  primary: readonly string[];
  headlines: readonly string[];
  coverageHeadline: { uk: string; areas: string };
  descriptions: readonly string[];
  hooks: { a: string; b: string };
  /** The three on-screen lines after frame one (the CTA is added last). */
  screen: readonly [string, string, string];
  /** The voiceover, if this ad is the pack's video: the kit's hook first, the CTA last, numbers in words. */
  script: readonly string[];
  /** The still ads: the photo hook (one *accent*, at most 60), its sub line, two benefits, the carousel's first and fourth cards. */
  stills: {
    hook: string;
    sub: string;
    benefits: readonly [string, string];
    card1: readonly [string, string];
    object: StillsObject;
    card4: string;
  };
};

const CTA = 'Get your free income report.';

export const ANGLE_CARDS: Record<StoryAngle, AngleCard> = {
  // ── Angles with an approved ad in the kit: its words, with only the Stayful parts swapped ──

  '5': {
    id: '5',
    name: 'Tenant just left or handed in notice',
    label: 'Tenant handed in notice',
    source: 'kit: copy/video_5b_notice_ads_manager_copy.md, copy/ad5_video_scripts.md (video B), copy/photo_tenant_left_copy.md (C02, the Winner)',
    proposed: false,
    persona: 'tenant-left-landlord',
    message: 'long-vs-short-compare',
    hookType: 'question',
    telling: 'compare',
    prefer: ['video', 'photo', 'carousel'],
    concept: {
      sentence: 'Landlord whose tenant has handed in their notice checks a short-term let before the agent relets it.',
      doubt: 'Is a short let really worth more?',
      forWho: 'For landlords whose tenant has handed in their notice',
    },
    primary: [
      `Tenant handed in their notice? Before your agent lines up the next one, {company} can let your property as a short-term let, like an Airbnb, and run it all for you. {manage} You stay the owner. {fee} ${CTA}`,
      `Tenant just moved out? Before you sign the next one up for a year, find out what your property could earn as a short-term let, like an Airbnb. {figure|} {opt|There's no tenancy to get stuck in.} {manage} You stay the owner. {fee} ${CTA}`,
      `Landlords: before you relet, see a short-term let, like an Airbnb, next to rent from a tenant. {figure|Every property is different, which is why the report checks yours first.} {manage} You stay the owner. {fee} ${CTA}`,
      `Your tenant is working out their notice. Use the time to check another way to let it: a short-term let, like an Airbnb, with guests a few nights at a time. {manage} You stay the owner. {fee} ${CTA}`,
      `Between tenants? The free report shows if a short-term let would beat another year-long tenancy, or tells you if a tenant is still the better bet. {manage} You stay the owner. {fee} ${CTA}`,
    ],
    headlines: ['Before your agent relets', 'Tenant leaving? Check first', 'Tenant just moved out? Check this first', 'Free comparison before you relet'],
    coverageHeadline: { uk: 'Between tenants? Check first', areas: 'Between tenants in {places}?' },
    descriptions: ['Free comparison, in under a minute', 'Answer a few quick questions while they work out their notice', 'Guests a few nights, not a year-long tenancy'],
    hooks: { a: 'Tenant handed in their notice?', b: 'Tenant just *moved out*?' },
    screen: ['Before your agent lines up the next one', 'Rent from a tenant, or a short-term let?', 'And no tenancy at the end of it'],
    script: [
      "Has your tenant handed in their notice? We're {company}, and before your agent lines up the next one, there's another way to let it.",
      "It's a short-term let, like an Airbnb. Guests book a few nights at a time, and we run it all for you.",
      '{figure|Our free report puts rent from a tenant next to a short-term let, after every fee.}',
      "And when guests check out, there's no tenancy to get stuck in. You stay the owner. {fee}",
      'So while they work out their notice, get your free income report. It will tell you if a tenant still makes more sense. Get your free income report.',
    ],
    stills: {
      hook: 'Tenant just *moved out*?',
      sub: 'Before you sign the next one up for a year, see what it could earn as a short-term let, like an Airbnb.',
      benefits: ['No tenancy to get stuck in', 'You stay the owner'],
      card1: ['Tenant handed in their *notice*?', 'Before your agent lines up the next one, there is another way to let it.'],
      object: 'tenancy',
      card4: 'Free, in under a minute. It will tell you if a *long let is still better*.',
    },
  },

  '1': {
    id: '1',
    name: 'Money not working',
    label: 'Long let or Airbnb',
    source: 'kit: copy/video_money_ads_manager_copy.md, register C03/C04/C06 (Long let or Airbnb? Find out which earns more; Worth it after the mortgage?)',
    proposed: false,
    persona: 'long-let-landlord',
    message: 'long-vs-short-compare',
    hookType: 'comparison',
    telling: 'compare',
    prefer: ['photo', 'carousel', 'video'],
    concept: {
      sentence: 'Landlord wondering if the rental is still worth it after the mortgage sees which earns more, a long let or a short let.',
      doubt: 'Would a short let really leave more?',
      forWho: 'For landlords who want to know which earns more',
    },
    primary: [
      `Landlords: is your rental still worth it after the mortgage? {company} manages short-term lets, like an Airbnb. {figure|} Every property is different. {manage} You stay the owner. {fee} ${CTA}`,
      `Wondering what your rental really leaves you each month? {company} turns it into a short-term let, like an Airbnb, and runs it for you. {opt|If a long let still works better, the report will say so.} {manage} You stay the owner. {fee} ${CTA}`,
      `Long let or Airbnb? Find out which earns more for your property, after fees, before the next rent review. {manage} You stay the owner. {fee} ${CTA}`,
    ],
    headlines: ['Long let or Airbnb? Find out', 'Compare your long let, free', 'Worth it after the mortgage?', 'Could it earn more as an Airbnb?'],
    coverageHeadline: { uk: 'Long let or Airbnb, UK landlords', areas: 'Long let or Airbnb in {places}?' },
    descriptions: ['Answer a few quick questions to see what it could earn', 'Long let next to a short let, free', 'If a long let wins, the report says so'],
    hooks: { a: 'Long let or Airbnb? Find out which earns more', b: 'Is your rental still worth it after the mortgage?' },
    screen: ['Long let or short-term let?', 'Rent from a tenant on one side', 'A short-term let, after fees, on the other'],
    script: [
      "Is your rental still worth it after the mortgage? We're {company}, and we can show you which earns more: a long let or a short-term let, like an Airbnb.",
      '{figure|The free report puts the rent from a tenant next to a short-term let, after fees.}',
      'We run the guests for you, and you stay the owner. {fee}',
      'And if a long let still works better, the report will say so.',
      'Long let or Airbnb? Find out which earns more. Get your free income report.',
    ],
    stills: {
      hook: 'Long let or *Airbnb*?',
      sub: 'Is your rental still worth it after the mortgage? Find out which earns more.',
      benefits: ['Both, after fees', 'You stay the owner'],
      card1: ['Worth it after the *mortgage*?', 'Long let or Airbnb: find out which earns more for your property.'],
      object: 'compare',
      card4: 'Your free report shows *which earns more*, after fees.',
    },
  },

  '2': {
    id: '2',
    name: 'Done with tenants',
    label: 'Done with tenants',
    source: 'kit: copy/video_tenants_ads_manager_copy.md, register C01/C07/N04 (No tenancy to get stuck in; Had enough of tenants?)',
    proposed: false,
    persona: 'tired-landlord',
    message: 'no-tenancy-risk',
    hookType: 'question',
    telling: 'ledger',
    prefer: ['video', 'photo', 'carousel'],
    concept: {
      sentence: 'Landlord worn out by late rent and damage lets to guests instead, with no tenancy to get stuck in.',
      doubt: 'Is it more work than a tenant?',
      forWho: 'For landlords who have had enough of tenants',
    },
    primary: [
      `Late rent, damage, a tenant you can't get out? {company} lets it as a short-term let, like an Airbnb, so guests stay a few nights{opt| and there's no tenancy to get stuck in}. {manage} You stay the owner. {fee} ${CTA}`,
      `Had enough of tenants? Let it to guests instead, a few nights at a time, with {company} running it for you. {figure|} {manage} You stay the owner. {fee} ${CTA}`,
      `No tenancy to get stuck in. Guests, not tenants, and every cost shown before you decide. {manage} You stay the owner. {fee} ${CTA}`,
    ],
    headlines: ['No tenancy to get stuck in', 'Let it to guests, not tenants', 'Had enough of tenants?', 'Guests instead of tenants'],
    coverageHeadline: { uk: 'Guests, not tenants, UK landlords', areas: 'Guests, not tenants, in {places}' },
    descriptions: ['Answer a few quick questions and see what it could earn with guests', 'Guests stay a few nights, then leave', 'No tenancy, no notice periods'],
    hooks: { a: 'Had enough of *tenants*?', b: "Late rent, damage, a tenant you can't get out?" },
    screen: ['Late rent. Damage. Notice periods.', 'Guests stay a few nights, then leave', 'No tenancy to get stuck in'],
    script: [
      "Late rent, damage, a tenant you can't get out? We're {company}, and there's another way to let it.",
      "A short-term let, like an Airbnb. Guests stay a few nights at a time, so there's no tenancy to get stuck in.",
      '{figure|The free report shows every cost, then what is left.}',
      'We run it for you, and you stay the owner. {fee}',
      'Had enough of tenants? Get your free income report.',
    ],
    stills: {
      hook: 'Had enough of *tenants*?',
      sub: 'Let it to guests instead: a few nights at a time, and no tenancy to get stuck in.',
      benefits: ['No tenancy to get stuck in', 'You stay the owner'],
      card1: ['Late rent, damage, a tenant you *can’t get out*?', 'There is a way to let it with no tenancy at all.'],
      object: 'tenancy',
      card4: 'Your free report shows *every cost*, then what is left.',
    },
  },

  '3a': {
    id: '3a',
    name: 'Moving abroad, coming back',
    label: 'Moving abroad',
    source: 'kit: copy/ad3a_abroad_script.md (v3), copy/ad3a_abroad_carousel_copy.md, register N02/N03 (Moving abroad but keeping your home)',
    proposed: false,
    persona: 'owner-abroad',
    message: 'hands-off-management',
    hookType: 'story',
    telling: 'year',
    prefer: ['carousel', 'video', 'photo'],
    concept: {
      sentence: 'Homeowner moving abroad keeps the home for their trips back, with guests booking the weeks in between.',
      doubt: 'Will I lose my home to a tenant?',
      forWho: 'For homeowners moving abroad who want their home back',
    },
    primary: [
      `Moving abroad, but want to keep your home here for when you come back? {opt|Rent it to a tenant and it's their home all year.} {company} runs it as a short-term let, like an Airbnb, instead. {manage} You stay the owner. {fee} ${CTA}`,
      `Moving abroad but keeping your home? Block out the weeks you're home, and guests book the rest. {figure|} {manage} You stay the owner. {fee} ${CTA}`,
      `Heading abroad for a while? While you're away, {company} looks after the guests for you, and your home is there when you fly back. {manage} You stay the owner. {fee} ${CTA}`,
    ],
    headlines: ['Moving abroad but keeping your home', 'Your weeks blocked, guests the rest', 'Somewhere to stay when you fly back', 'Abroad for a while? Keep it yours'],
    coverageHeadline: { uk: 'Moving abroad? Keep it yours', areas: 'Leaving {places} for abroad?' },
    descriptions: ['Free, in under a minute', 'It will tell you if a tenant would work out better', 'Block out the weeks you are home'],
    hooks: { a: 'Moving abroad, but want *your home* when you’re back?', b: 'Moving abroad but *keeping your home*?' },
    screen: ["With a tenant, it's their home all year", "You block out the weeks you're home", 'Guests book the rest'],
    script: [
      'Moving abroad, but want to keep your home here for when you come back? {company} can help.',
      "If you rent it to a tenant, it's their home all year, so there's nowhere to stay when you fly back. We run it as a short-term let instead, like an Airbnb.",
      "You block out the weeks you're home, and guests book the rest. {figure|}",
      "While you're away, we look after the guests, and you're still the owner. {fee}",
      "Find out what yours could earn around your trips home. It's free, and it will tell you if a tenant would work out better. Get your free income report.",
    ],
    stills: {
      hook: 'Moving abroad, *coming back*?',
      sub: "Rent it to a tenant and it's their home all year. Block out your weeks, and guests book the rest.",
      benefits: ['Your weeks blocked out', 'You stay the owner'],
      card1: ['Moving abroad, but want *your home* when you’re back?', "With a tenant, it's their home all year. There's another way."],
      object: 'away',
      card4: 'Your free report shows the year, *around your trips home*.',
    },
  },

  '3b': {
    id: '3b',
    name: 'Selling, or it will not sell',
    label: 'On the market',
    source: 'kit: outputs/B002/v7 (copy.json, copy_pack_5x5x5.json, script.txt), register C09',
    proposed: false,
    persona: 'seller',
    message: 'earnings-estimate',
    hookType: 'number',
    telling: 'empty',
    prefer: ['video', 'photo', 'carousel'],
    concept: {
      sentence: 'Owner whose house is on the market and sitting empty lets it to guests while it waits for a buyer, around viewings.',
      doubt: 'Will guests get in the way of viewings?',
      forWho: 'For owners whose property is on the market',
    },
    primary: [
      `On the market and sitting empty? {company} can run it as a short-term let, like an Airbnb. {figure|} {opt|Days kept back for viewings reduce it.} Block out dates for viewings, and when it sells, give notice. {manage} You stay the owner. {fee} ${CTA}`,
      `Selling your house? While it waits for a buyer, {company} can run it as a short-term let, like an Airbnb. Block out dates for viewings, and when it sells, give notice. {manage} You stay the owner. {fee} ${CTA}`,
      `A house on the market doesn't have to sit empty. {company} can run it as a short-term let, like an Airbnb, in the meantime. {manage} You stay the owner. {fee} ${CTA}`,
      `On the market and not moving? {company} runs it as a short-term let, like an Airbnb, and you keep dates free for viewings. {manage} You stay the owner. {fee} ${CTA}`,
      `Waiting for a buyer doesn't have to mean an empty house. {company} runs it as a short-term let around your viewings. When it sells, give notice. {manage} You stay the owner. {fee} ${CTA}`,
    ],
    headlines: ['Earning nothing while it waits?', 'On the market and sitting empty?', 'A short-term let while it sells', 'Block out dates for viewings', 'Selling? You stay the owner'],
    coverageHeadline: { uk: 'Selling a house in the UK?', areas: 'Selling in {places}?' },
    descriptions: ['A few quick questions', 'Viewings first, guests after', 'Give notice when it sells'],
    hooks: { a: "On the market and sitting empty? Right now it's earning *nothing*.", b: 'Earning *nothing* while it waits?' },
    screen: ['On the market? Sitting empty?', 'Block out dates for viewings', 'When it sells, give notice'],
    script: [
      'On the market and sitting empty? {company} can run it as a short-term let, like an Airbnb.',
      '{figure|The free report shows what it could take home while it is on the market.}',
      'Days kept back for viewings reduce that. Block out dates for viewings, and when it sells, give notice.',
      'You stay the owner. {fee}',
      'Answer a few quick questions to see what yours could take home. Get your free income report.',
    ],
    stills: {
      hook: 'Earning *nothing* while it waits?',
      sub: 'On the market and sitting empty? Let it to guests around your viewings, and give notice when it sells.',
      benefits: ['Viewings first, guests after', 'You stay the owner'],
      card1: ['On the market? *Sitting empty?*', "Right now it's earning nothing."],
      object: 'empty',
      card4: 'Block out dates for viewings. When it sells, *give notice*.',
    },
  },

  '9': {
    id: '9',
    name: 'Honest numbers',
    label: 'Honest numbers',
    source: 'kit: outputs/B008/v10 (copy.json, copy_pack_5x5x5.json, script.txt), register C10',
    proposed: false,
    persona: 'sceptic',
    message: 'cost-clarity',
    hookType: 'accusation',
    telling: 'ledger',
    prefer: ['video', 'photo', 'carousel'],
    concept: {
      sentence: 'Landlord who has seen forecasts that looked too good sees every cost taken off before the take-home.',
      doubt: 'Is this another inflated forecast?',
      forWho: 'For landlords who want the numbers after every cost',
    },
    primary: [
      `Most companies say your house could earn a fortune. We're {company}, and we tell you when it can't. {figure|The report shows the take-home after platform fees and cleaning.} {manage} You stay the owner. {fee} ${CTA}`,
      `Most forecasts leave out the costs. Ours shows them: platform fees and cleaning, then the take-home. {manage} You stay the owner. {fee} ${CTA}`,
      `We only take on properties where the numbers stack up. The report shows what yours could take home, or tells you if a long let works better. {manage} You stay the owner. {fee} ${CTA}`,
      `A short-term let, like an Airbnb, only makes sense if the numbers still work after the costs. {opt|The report shows every cost before you decide.} {manage} You stay the owner. {fee} ${CTA}`,
    ],
    headlines: ['What does your house really take home?', 'Every cost shown before you decide', "We'll tell you if a long let wins", 'The costs, not just the big number', 'Honest numbers. You stay the owner.'],
    coverageHeadline: { uk: 'Honest numbers for UK landlords', areas: 'Honest numbers in {places}' },
    descriptions: ['Every cost shown', 'Only where the numbers work', 'A few quick questions, then the costs'],
    hooks: { a: 'Most companies say your house could earn a *fortune*.', b: 'What does your house *really* take home?' },
    screen: ['What guests pay', 'Take off platform fees and cleaning', 'What is left: the take-home'],
    script: [
      "Most companies will tell you your house could earn a fortune. We are {company}, and we tell you when it cannot.",
      'Here is how a real figure works. A short-term let, like an Airbnb. Take off the platform fees, then the cleaning.',
      '{figure|What is left is the take-home.}',
      'We only take on properties where the numbers stack up, and you stay the owner. {fee}',
      'Answer a few quick questions, and we will show you what yours could take home, or tell you if a long let works better. Get your free income report.',
    ],
    stills: {
      hook: 'What does your house *really* take home?',
      sub: 'Most forecasts leave out the costs. This one takes off platform fees and cleaning first.',
      benefits: ['Every cost shown', 'You stay the owner'],
      card1: ['Most companies say your house could earn a *fortune*.', 'We tell you when it can’t.'],
      object: 'breakdown',
      card4: 'We will tell you if a *long let wins*.',
    },
  },

  // ── Angles with no approved ad yet: the hooks drafted in ANGLES.md (PROPOSED until Zac approves them) ──

  '7': {
    id: '7',
    name: 'The empty house',
    label: 'Empty house',
    source: 'proposed: ANGLES.md 7 draft hooks ("An empty house still costs you every month." / "Not ready to sell, not ready to rent it to a tenant?")',
    proposed: true,
    persona: 'empty-home-owner',
    message: 'earnings-estimate',
    hookType: 'story',
    telling: 'empty',
    prefer: ['photo', 'video', 'carousel'],
    concept: {
      sentence: 'Owner of a house sitting empty sees nothing coming in against a short let, and keeps it to use or sell later.',
      doubt: 'Is it worth the bother?',
      forWho: 'For owners of a house that is sitting empty',
    },
    primary: [
      `An empty house still costs you every month. {company} can run it as a short-term let, like an Airbnb, and you keep it to use or sell later. {figure|} {manage} You stay the owner. {fee} ${CTA}`,
      `Not ready to sell, not ready to rent it to a tenant? Let guests book it a few nights at a time while you decide. {manage} You stay the owner. {fee} ${CTA}`,
      `A house sitting empty brings nothing in. As a short-term let it could pay its way, and it stays yours. {manage} You stay the owner. {fee} ${CTA}`,
    ],
    headlines: ['An empty house still costs you', 'Not ready to sell or rent it out?', 'Keep it, and let it to guests'],
    coverageHeadline: { uk: 'An empty house in the UK?', areas: 'An empty house in {places}?' },
    descriptions: ['Nothing in, or a take-home', 'Keep it to use or sell later', 'Let guests book it while you decide'],
    hooks: { a: 'An empty house still *costs you* every month.', b: 'Not ready to sell, not ready to *rent it out*?' },
    screen: ['Sitting empty, nothing coming in', 'Guests book it a few nights at a time', 'Keep it to use or sell later'],
    script: [
      "An empty house still costs you every month. We're {company}, and there's a way to let it pay its way.",
      'A short-term let, like an Airbnb: guests book it a few nights at a time, and it stays yours.',
      '{figure|The free report shows what it could take home.}',
      'Keep it to use or sell later, and you stay the owner. {fee}',
      'Not ready to sell, not ready to rent it to a tenant? Get your free income report.',
    ],
    stills: {
      hook: 'An empty house still *costs you*',
      sub: 'Not ready to sell, not ready to rent it to a tenant? Let guests book it while you decide.',
      benefits: ['Keep it, use it, sell it later', 'You stay the owner'],
      card1: ['An empty house still *costs you* every month.', 'Nothing is coming in, and it is still yours to keep.'],
      object: 'empty',
      card4: 'Your free report shows what it could take home, *while you decide*.',
    },
  },

  '8': {
    id: '8',
    name: 'It only has to pay for itself',
    label: 'Pays its own way',
    source: 'proposed: ANGLES.md 8 draft hooks ("It doesn\'t have to make a fortune. It just has to pay its own way." / "What would your property leave you in its quietest month?")',
    proposed: true,
    persona: 'modest-goal-owner',
    message: 'earnings-estimate',
    hookType: 'number',
    telling: 'quietest',
    needs: 'quietest_month',
    prefer: ['photo', 'carousel', 'video'],
    concept: {
      sentence: 'Owner who only needs the property to pay its own way sees the take-home in its quietest month.',
      doubt: 'What about the quiet months?',
      forWho: 'For landlords who want the property to pay its own way',
    },
    primary: [
      `It doesn't have to make a fortune. It just has to pay its own way. {company} shows you the quietest month, not just the busiest. {figure|} {manage} You stay the owner. {fee} ${CTA}`,
      `What would your property leave you in its quietest month? Find out, and whether a long let does better. {manage} You stay the owner. {fee} ${CTA}`,
      `Not the busiest month of the year: the slowest one, after costs. See it before you decide how to let it. {manage} You stay the owner. {fee} ${CTA}`,
    ],
    headlines: ['It just has to pay its own way', 'Its quietest month, shown first', 'Not just the busy months'],
    coverageHeadline: { uk: 'Quiet months shown, UK landlords', areas: 'Quiet months in {places}' },
    descriptions: ['The slowest month, shown', 'Month by month, free', 'And whether a long let does better'],
    hooks: { a: 'It doesn’t have to make a fortune. It just has to *pay its own way*.', b: 'What would it leave you in its *quietest month*?' },
    screen: ['Not the busiest month: the quietest', 'Every month of the year, shown', 'Does it pay its own way?'],
    script: [
      "It doesn't have to make a fortune. It just has to pay its own way. We're {company}.",
      'Our free report shows the quietest month of the year, not just the busiest, after costs.',
      '{figure|You see every month, so you know if it pays its own way.}',
      'We run it all year, and you stay the owner. {fee}',
      'Find out what it would leave you, even in a quiet month. Get your free income report.',
    ],
    stills: {
      hook: 'Just has to *pay its own way*',
      sub: 'Not the busiest month of the year: the slowest one, after costs.',
      benefits: ['Quiet months shown', 'You stay the owner'],
      card1: ['It doesn’t have to make a fortune. It just has to *pay its own way*.', 'Most forecasts show the busy months. This one starts with the quiet one.'],
      object: 'quiet',
      card4: 'Your free report shows *every month*, quiet ones included.',
    },
  },

  '12': {
    id: '12',
    name: 'Fixed rate ending',
    label: 'Fixed rate ending',
    source: 'proposed: ANGLES.md 12 draft hook ("When the fixed rate ends, the rent doesn\'t go up with it.")',
    proposed: true,
    persona: 'remortgage-owner',
    message: 'earnings-estimate',
    hookType: 'number',
    telling: 'quietest',
    needs: 'quietest_month',
    prefer: ['photo', 'video', 'carousel'],
    concept: {
      sentence: 'Landlord whose fixed rate is ending sees what the property could take home, even in its quietest month.',
      doubt: 'Will the rent keep up?',
      forWho: 'For landlords whose fixed rate is coming to an end',
    },
    primary: [
      `When the fixed rate ends, the rent doesn't go up with it. See what your property could take home as a short-term let, like an Airbnb, even in its quietest month. {figure|} {manage} You stay the owner. {fee} ${CTA}`,
      `Fixed rate coming to an end? Before you remortgage, see the property as a short-term let, month by month. {manage} You stay the owner. {fee} ${CTA}`,
      `The fixed rate is ending and the rent from a tenant stays where it is. Check another way to let it first. {manage} You stay the owner. {fee} ${CTA}`,
    ],
    headlines: ['Fixed rate ending? See the report', 'When the rate goes up, rent does not', 'Before you remortgage, see this'],
    coverageHeadline: { uk: 'Fixed rate ending, UK landlords?', areas: 'Fixed rate ending in {places}?' },
    descriptions: ['Before the remortgage', 'The property, in its slowest month', 'Ahead of the rate change'],
    hooks: { a: 'When the fixed rate ends, the rent doesn’t *go up with it*.', b: 'Fixed rate *coming to an end*?' },
    screen: ['The fixed rate is ending', 'The property, in its quietest month', 'Before you sign the remortgage'],
    script: [
      "When the fixed rate ends, the rent doesn't go up with it. We're {company}.",
      'A short-term let, like an Airbnb, is another way to let it. Our free report shows even the quietest month.',
      '{figure|You see the take-home, month by month.}',
      'We run it through every season, and you stay the owner. {fee}',
      'Before you remortgage, get your free income report.',
    ],
    stills: {
      hook: 'Fixed rate *ending*?',
      sub: "When the fixed rate ends, the rent doesn't go up with it. See the property in its quietest month.",
      benefits: ['Quietest month shown', 'You stay the owner'],
      card1: ['When the fixed rate ends, the rent doesn’t *go up with it*.', 'There is another way to let it.'],
      object: 'quiet',
      card4: 'Your free report shows the property *in every month*.',
    },
  },

  '13': {
    id: '13',
    name: 'Done with student lets or an HMO',
    label: 'Done with student lets',
    source: 'proposed: ANGLES.md 13 lead-with (whole property, summer is peak not a void)',
    proposed: true,
    persona: 'student-hmo-landlord',
    message: 'long-vs-short-compare',
    hookType: 'question',
    telling: 'year',
    prefer: ['carousel', 'photo', 'video'],
    concept: {
      sentence: 'Student or HMO landlord lets the whole property to guests, with summer the busiest season.',
      doubt: 'What about the summer gap?',
      forWho: 'For landlords who are done with student lets',
    },
    primary: [
      `Done with student lets? Let the whole property to guests instead, and summer becomes the busy season, not a gap. {figure|} {manage} You stay the owner. {fee} ${CTA}`,
      `An HMO with rooms to fill one by one? A short-term let, like an Airbnb, lets the whole property to guests. {manage} You stay the owner. {fee} ${CTA}`,
      `The whole property, not room by room, and no summer void. See it as a short-term let first. {manage} You stay the owner. {fee} ${CTA}`,
    ],
    headlines: ['Done with student lets?', 'Summer busy, not empty', 'The whole property, not room by room'],
    coverageHeadline: { uk: 'Student landlords across the UK', areas: 'Student landlords in {places}' },
    descriptions: ['No rooms to fill one by one', 'Summer as the busy season', 'The whole property, guests'],
    hooks: { a: 'Done with *student lets*?', b: 'Summer *busy*, not empty' },
    screen: ['Rooms to fill, one by one', 'The whole property, to guests', 'Summer is the busy season'],
    script: [
      "Done with student lets? We're {company}, and there's another way to let the house.",
      'Let the whole property to guests, like an Airbnb, with no rooms to fill one by one.',
      '{figure|Summer becomes the busy season instead of a gap.}',
      'We look after the guests, and you stay the owner. {fee}',
      'Get your free income report.',
    ],
    stills: {
      hook: 'Done with *student lets*?',
      sub: 'Let the whole property to guests, and summer is the busy season, not a gap.',
      benefits: ['Summer is the busy season', 'You stay the owner'],
      card1: ['Done with *student lets*?', 'Let the whole property instead, with no rooms to fill one by one.'],
      object: 'year',
      card4: 'Your free report shows *the summer*, and the rest of the year.',
    },
  },

  '15': {
    id: '15',
    name: 'Fund a life change',
    label: 'A year out',
    source: 'proposed: ANGLES.md 15 draft hook ("Taking a year out? Let the house pay for it.")',
    proposed: true,
    persona: 'life-change-owner',
    message: 'earnings-estimate',
    hookType: 'story',
    telling: 'year',
    prefer: ['carousel', 'video', 'photo'],
    concept: {
      sentence: 'Homeowner planning a year out lets the house help pay for it, and keeps it to come back to.',
      doubt: 'Can I come back to it?',
      forWho: 'For homeowners planning a year out',
    },
    primary: [
      `Taking a year out? Let the house pay for it. {company} can run it as a short-term let, like an Airbnb, while you're away. {figure|} {manage} You stay the owner. {fee} ${CTA}`,
      `Planning a big change? Guests book the house a few nights at a time, and you keep weeks for yourself. {manage} You stay the owner. {fee} ${CTA}`,
      `A year away, and the house still yours to come back to. See what it could take home first. {manage} You stay the owner. {fee} ${CTA}`,
    ],
    headlines: ['Taking a year out?', 'Let the house pay for it', 'The house, still yours to come back to'],
    coverageHeadline: { uk: 'A year out, for UK homeowners', areas: 'A year out from {places}?' },
    descriptions: ['For the year away', 'The house to come back to', 'Keep your own weeks in it'],
    hooks: { a: 'Taking a year out? Let the *house pay for it*.', b: 'A year away, and the *house still yours*' },
    screen: ['A year out, a change of pace', 'The house booked while you are away', 'Still yours to come back to'],
    script: [
      "Taking a year out? Let the house pay for it. We're {company}.",
      'Guests book it a few nights at a time, like an Airbnb, and you can keep weeks for yourself.',
      '{figure|The free report shows the year, month by month.}',
      "We run it while you're gone, and you stay the owner. {fee}",
      'Get your free income report.',
    ],
    stills: {
      hook: 'Taking a *year out*?',
      sub: 'Let the house help pay for it, and keep it to come back to.',
      benefits: ['Your own weeks kept', 'You stay the owner'],
      card1: ['Taking a year out? Let the *house pay for it*.', 'Guests book it while you are away, and it is still yours.'],
      object: 'year',
      card4: 'Your free report shows *the year ahead*, month by month.',
    },
  },

  '16': {
    id: '16',
    name: 'Renovation just finished',
    label: 'Renovation finished',
    source: 'proposed: ANGLES.md 16 draft hook ("Just finished the refurb? Decide how to let it before you furnish it.")',
    proposed: true,
    persona: 'refurb-owner',
    message: 'earnings-estimate',
    hookType: 'story',
    telling: 'empty',
    prefer: ['carousel', 'photo', 'video'],
    concept: {
      sentence: 'Owner who has just finished a refurb decides how to let it before furnishing, with guests rather than a tenant in the new finish.',
      doubt: 'Will a tenant wreck the new finish?',
      forWho: 'For owners who have just finished a refurb',
    },
    primary: [
      `Just finished the refurb? Decide how to let it before you furnish it. Guests, not a tenant, in your new finish. {figure|} {manage} You stay the owner. {fee} ${CTA}`,
      `The work is done. Before it sits empty, see what it could take home as a short-term let, like an Airbnb. {manage} You stay the owner. {fee} ${CTA}`,
      `New kitchen, new bathroom, new finish. Choose how you let it before you spend on furniture. {manage} You stay the owner. {fee} ${CTA}`,
    ],
    headlines: ['Just finished the refurb?', 'Decide before you furnish', 'The new finish, guests not a tenant'],
    coverageHeadline: { uk: 'Just renovated in the UK?', areas: 'Just renovated in {places}?' },
    descriptions: ['Decide before you furnish', 'For the newly finished home', 'Before it sits empty'],
    hooks: { a: 'Just finished the refurb? Decide *before you furnish it*.', b: 'The work is *done*. Now what?' },
    screen: ['The work is done. Now what?', 'Decide how to let it before you furnish', 'Guests in the new finish, not a tenant'],
    script: [
      "Just finished the refurb? We're {company}. Decide how to let it before you furnish it.",
      'A short-term let, like an Airbnb, keeps guests rather than a tenant in your new finish.',
      '{figure|The free report shows what the finished property could take home.}',
      'We set it up and run it, and you stay the owner. {fee}',
      'Before you buy the furniture, get your free income report.',
    ],
    stills: {
      hook: 'Refurb *finished*?',
      sub: 'Decide how to let it before you furnish it, rather than letting it sit empty.',
      benefits: ['Guests, not a tenant', 'You stay the owner'],
      card1: ['Just finished the refurb? Decide *before you furnish it*.', 'Guests, not a tenant, in your new finish.'],
      object: 'empty',
      card4: 'Your free report shows the finished property *as a short let*.',
    },
  },

  '17': {
    id: '17',
    name: 'Renting rules changed',
    label: 'Renting rules changed',
    source: 'proposed: ANGLES.md 17 lead-with (no tenancy, guests stay days not years; you stay in control)',
    proposed: true,
    persona: 'long-let-landlord',
    message: 'no-tenancy-risk',
    hookType: 'question',
    telling: 'compare',
    prefer: ['video', 'carousel', 'photo'],
    concept: {
      sentence: 'Landlord unsure about the new renting rules sees a short let, where guests stay days not years, against another tenancy.',
      doubt: 'What if I cannot get the property back?',
      forWho: 'For landlords unsure about the new renting rules',
    },
    primary: [
      `The rules for renting to tenants have changed. With a short-term let, like an Airbnb, guests stay days, not years, and you keep control of your property. {figure|} {manage} You stay the owner. {fee} ${CTA}`,
      `Tenancy ending and unsure about the new rules? See a short-term let next to the rent before you sign another one. {manage} You stay the owner. {fee} ${CTA}`,
      `Guests for days, not a tenancy for years. You can still sell it or use it. {manage} You stay the owner. {fee} ${CTA}`,
    ],
    headlines: ['Renting rules changed?', 'Guests for days, not a tenancy', 'Tenancy ending? Compare it first'],
    coverageHeadline: { uk: 'New renting rules, UK landlords', areas: 'Renting rules changed in {places}?' },
    descriptions: ['Days, not a tenancy', 'Before another tenancy', 'Keep control of your property'],
    hooks: { a: 'Renting rules *changed*?', b: 'Guests for days, *not a tenancy*' },
    screen: ['The rules for renting have changed', 'Guests stay days, not years', 'You can still sell or use it'],
    script: [
      "The rules for renting to tenants have changed. We're {company}, and there's another way to let it.",
      'With a short-term let, like an Airbnb, guests stay days, not years.',
      '{figure|The free report puts the short let next to the rent.}',
      'You keep control, and you stay the owner. {fee}',
      'Before you sign another tenancy, get your free income report.',
    ],
    stills: {
      hook: 'Renting rules *changed*?',
      sub: 'With a short-term let, guests stay days, not years, and you keep control.',
      benefits: ['Guests for days, not years', 'You stay the owner'],
      card1: ['Renting rules *changed*?', 'Before you sign another tenancy, there is another way to let it.'],
      object: 'rules',
      card4: 'Your free report shows the *short let next to the rent*.',
    },
  },

  '6': {
    id: '6',
    name: 'Moving for work in the UK',
    label: 'Moving for work',
    source: 'proposed: ANGLES.md 6 draft hook ("Moving for a new job, but not ready to sell the house?")',
    proposed: true,
    persona: 'owner-relocating',
    message: 'hands-off-management',
    hookType: 'story',
    telling: 'year',
    prefer: ['video', 'carousel', 'photo'],
    concept: {
      sentence: 'Homeowner moving away for work keeps the home and lets it to guests, run locally while they are hours away.',
      doubt: 'How can I run it from hours away?',
      forWho: 'For homeowners moving away for work',
    },
    primary: [
      `Moving for a new job, but not ready to sell the house? {company} can run it as a short-term let, like an Airbnb, while you're hours away. {figure|} {manage} You stay the owner. {fee} ${CTA}`,
      `New job somewhere else? Keep the house, let guests book it, and come back to it when you want. {manage} You stay the owner. {fee} ${CTA}`,
      `Hours away, and the house still earns its keep. See what it could take home before you sell or let it to a tenant. {manage} You stay the owner. {fee} ${CTA}`,
    ],
    headlines: ['Moving for work? Keep your home', 'Not ready to sell the house?', 'Hours away, and it still runs'],
    coverageHeadline: { uk: 'Moving for work in the UK?', areas: 'Leaving {places} for work?' },
    descriptions: ['Keep it while you are away', 'Run for you, hands-off', 'Come back to it when you want'],
    hooks: { a: 'Moving for a new job, but not ready to *sell the house*?', b: 'New job, hours away, *house still yours*' },
    screen: ['New job, hours away', 'The house runs without you', 'Come back to it when you want'],
    script: [
      "Moving for a new job, but not ready to sell the house? We're {company}.",
      "Keep it, and let guests book it a few nights at a time, like an Airbnb, while you're hours away.",
      '{figure|The free report shows the bookings across the year.}',
      'We run it on the ground, and you stay the owner. {fee}',
      'Before you sell, get your free income report.',
    ],
    stills: {
      hook: 'Moving for *work*?',
      sub: 'Not ready to sell the house? Keep it, let guests book it, and come back to it when you want.',
      benefits: ['Run for you', 'You stay the owner'],
      card1: ['Moving for a new job, but not ready to *sell the house*?', 'Keep it, and let guests book it while you are away.'],
      object: 'away',
      card4: 'Your free report shows *the year ahead* while you are away.',
    },
  },
};

export function angleCard(id: StoryAngle): AngleCard {
  return ANGLE_CARDS[id];
}

/** The concept id stored on the ad row (concepts.ts CONCEPT_ID_RE): `<angle>-<label slug>`, at most 40 characters. */
export function storyConceptId(id: StoryAngle): string {
  const slug = ANGLE_CARDS[id].label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${id}-${slug}`.slice(0, 40).replace(/-$/, '');
}
