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
  concept: { sentence: string; doubt: string; forWho: string };
  // The copy, in ld-angles.ts's slots ({in_area}, {manage}, {fee}, {figure|x}, {opt|x}, {company}, {short_in}, {spoken_in}, {places}).
  primary: readonly [string, string, string];
  headlines: readonly [string, string, string];
  coverageHeadline: { uk: string; areas: string };
  descriptions: readonly [string, string, string];
  hooks: { a: string; b: string };
  /** The three on-screen lines after frame one (the CTA is added last). */
  screen: readonly [string, string, string];
  /** The voiceover, if this ad is the pack's video: first line the offer, last line the CTA, numbers in words. */
  script: readonly [string, string, string, string, string];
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
const TAIL = '{manage} You stay the owner. {fee} ' + CTA;

export const ANGLE_CARDS: Record<StoryAngle, AngleCard> = {
  '3a': {
    id: '3a',
    name: 'Moving abroad, coming back',
    label: 'Moving abroad',
    persona: 'owner-abroad',
    message: 'hands-off-management',
    hookType: 'story',
    telling: 'year',
    prefer: ['carousel', 'video', 'photo'],
    concept: {
      sentence: 'Homeowner moving abroad for a while sees how the home can earn around their own visits back, and stay theirs.',
      doubt: 'Will I lose my home to a tenant?',
      forWho: 'For homeowners moving abroad who want their home back',
    },
    primary: [
      `Homeowners {in_area} moving abroad: a free report shows what your home could take home as a short let while you are away. {opt|You block out the weeks you want it back.} ${TAIL}`,
      `Homeowners {in_area} heading abroad for a year or two: get a free income report on your home before you hand it to a tenant. ${TAIL}`,
      `Homeowners {in_area} working abroad: free income report, around your own trips home. {figure|It shows the bookings month by month.} ${TAIL}`,
    ],
    headlines: ['Moving abroad? Keep it for your visits', 'Your home, ready for your trips back', 'Abroad for a while, home stays yours'],
    coverageHeadline: { uk: 'For UK homeowners heading abroad', areas: 'Heading abroad from {places}' },
    descriptions: ['Your weeks blocked, the rest booked', 'A free report before you go', 'Keep it for your trips back'],
    hooks: {
      a: 'Homeowners {short_in} moving abroad: a free report on your home while you are away',
      b: 'Moving abroad? A free income report for homeowners {short_in}',
    },
    screen: ['Block out the weeks you fly back', 'Guests book the weeks in between', 'Someone local looks after it'],
    script: [
      'Homeowners {spoken_in} moving abroad, here is a free report on what your home could take home while you are away.',
      'Block out the weeks you come back, and let guests book the rest, a few nights at a time.',
      '{figure|The report shows the bookings, month by month, across the year.}',
      'Someone from {company} looks after it on the ground, and you stay the owner. {fee}',
      'Get your free income report.',
    ],
    stills: {
      hook: 'Moving abroad, *coming back*?',
      sub: 'Keep your home for your visits, and let guests book the weeks in between.',
      benefits: ['Your weeks blocked out', 'You stay the owner'],
      card1: ['Moving abroad, *coming back*?', 'Keep your home, and let guests book it a few nights at a time while you are away.'],
      object: 'away',
      card4: 'Your free report shows the year ahead, *around your own visits*.',
    },
  },

  '9': {
    id: '9',
    name: 'Honest numbers',
    label: 'Honest numbers',
    persona: 'sceptic',
    message: 'cost-clarity',
    hookType: 'accusation',
    telling: 'ledger',
    prefer: ['photo', 'video', 'carousel'],
    concept: {
      sentence: 'Landlord who has seen forecasts that looked too good gets a free report with every cost taken off before the take-home.',
      doubt: 'Is this another inflated forecast?',
      forWho: 'For landlords who want the numbers after every cost',
    },
    primary: [
      `Landlords {in_area}: a free report with every cost taken off, before you weigh up a short let. {opt|No fairy-tale numbers: cleaning and platform fees come off first.} ${TAIL}`,
      `Landlords {in_area}: get a free income report that shows the costs, not just the bookings. ${TAIL}`,
      `Landlords {in_area}: free short-let report, costs shown line by line. {figure|It shows what is left after the costs.} ${TAIL}`,
    ],
    headlines: ['Every cost shown, before you decide', 'The take-home, after every cost', 'Not just the bookings: the costs too'],
    coverageHeadline: { uk: 'Costs shown, for UK landlords', areas: 'Costs shown, for {places}' },
    descriptions: ['Costs first, then the take-home', 'Every line on one page', 'Line by line, free'],
    hooks: {
      a: 'Landlords {short_in}: a free report with every cost taken off',
      b: 'Every cost shown: a free income report for landlords {short_in}',
    },
    screen: ['Platform fees, taken off', 'Cleaning and laundry, taken off', 'What is left: the take-home'],
    script: [
      'Landlords {spoken_in}, here is a free report with every cost taken off, not just the bookings.',
      'Platform fees come off, then cleaning and laundry, so you see what is really left.',
      '{figure|The report shows the take-home after every cost.}',
      '{company} tells you the fee up front, and you stay the owner. {fee}',
      'Get your free income report.',
    ],
    stills: {
      hook: 'Every cost, *taken off*',
      sub: 'Not just the bookings: platform fees and cleaning come off before the take-home.',
      benefits: ['Every cost on one page', 'You stay the owner'],
      card1: ['Seen a forecast that *looked too good*?', 'This one takes every cost off first.'],
      object: 'breakdown',
      card4: 'Your free report shows *every line*, before you decide.',
    },
  },

  '5': {
    id: '5',
    name: 'Tenant just left or handed in notice',
    label: 'Tenant just left',
    persona: 'tenant-left-landlord',
    message: 'long-vs-short-compare',
    hookType: 'question',
    telling: 'compare',
    prefer: ['video', 'photo', 'carousel'],
    concept: {
      sentence: 'Landlord whose tenant has just left sees a short-term let against another year-long tenancy, before the agent relets it.',
      doubt: 'Is a short let really worth more?',
      forWho: 'For landlords whose tenant has just left',
    },
    primary: [
      `Landlords {in_area}: a free report puts a short let next to another tenant, before you relet. {opt|Tenant just moved out? There is time to compare.} ${TAIL}`,
      `Landlords {in_area} with a property empty after a tenant: see a free income report before the next year-long tenancy. ${TAIL}`,
      `Landlords {in_area}: free report, short let against long let, while the property is between tenants. {figure|It shows both side by side.} ${TAIL}`,
    ],
    headlines: ['Tenant moved out? Compare first', 'Between tenants? See a short let', 'Before the agent relets it'],
    coverageHeadline: { uk: 'Between tenants in the UK?', areas: 'Between tenants in {places}?' },
    descriptions: ['Compare before you relet', 'Short let next to long let', 'While it is between tenants'],
    hooks: {
      a: 'Landlords {short_in}: a free report before you relet',
      b: 'Tenant just left? A free income report for landlords {short_in}',
    },
    screen: ['Tenant moved out? Answer a few questions', 'A short let next to another tenancy', 'Both side by side, before you relet'],
    script: [
      'Landlords {spoken_in}, before you relet, here is a free report on the property as a short let.',
      'Has your tenant just moved out? The report puts a short-term let next to another year-long tenancy.',
      '{figure|You see both, side by side.}',
      '{company} runs the short let, and you stay the owner. {fee}',
      'Get your free income report.',
    ],
    stills: {
      hook: 'Tenant just *moved out*?',
      sub: 'Before the next one signs up for a year, see it as a short-term let, like an Airbnb.',
      benefits: ['No tenancy to get stuck in', 'You stay the owner'],
      card1: ['Tenant just *moved out*?', 'Before you sign the next one up for a year, there is another way to let it.'],
      object: 'tenancy',
      card4: 'Your free report puts *both side by side*.',
    },
  },

  '16': {
    id: '16',
    name: 'Renovation just finished',
    label: 'Renovation finished',
    persona: 'refurb-owner',
    message: 'earnings-estimate',
    hookType: 'story',
    telling: 'empty',
    prefer: ['carousel', 'photo', 'video'],
    concept: {
      sentence: 'Owner who has just finished a renovation decides how to let it before furnishing, with guests rather than a tenant in the new finish.',
      doubt: 'Will a tenant wreck the new finish?',
      forWho: 'For owners who have just finished a renovation',
    },
    primary: [
      `Landlords {in_area} with a renovation just finished: get a free income report before you furnish it. {opt|Guests, not a tenant, in the new finish.} ${TAIL}`,
      `Landlords {in_area}: the work is done, so see a free report on letting it as a short let before it sits empty. ${TAIL}`,
      `Landlords {in_area} after a refurb: free short-let income report, ready in about a minute. {figure|It shows what the finished property could take home.} ${TAIL}`,
    ],
    headlines: ['Renovation done? Decide how to let it', 'Before you furnish, see the report', 'The new finish, guests not a tenant'],
    coverageHeadline: { uk: 'Just renovated in the UK?', areas: 'Just renovated in {places}?' },
    descriptions: ['Decide before you furnish', 'For the newly finished home', 'Before it sits empty'],
    hooks: {
      a: 'Landlords {short_in}: renovation done? A free income report before you furnish',
      b: 'Just finished the work? Free income report for landlords {short_in}',
    },
    screen: ['The work is done. Now what?', 'Decide how to let it before you furnish', 'Guests in the new finish, not a tenant'],
    script: [
      'Landlords {spoken_in}, renovation finished? Here is a free report before you furnish it.',
      'Decide how to let it now, while it is empty, and keep guests rather than a tenant in the new finish.',
      '{figure|The report shows what the finished property could take home.}',
      '{company} sets it up and runs it, and you stay the owner. {fee}',
      'Get your free income report.',
    ],
    stills: {
      hook: 'Renovation *finished*?',
      sub: 'Before you furnish it, see what it could take home as a short-term let, rather than sitting empty.',
      benefits: ['Guests, not a tenant', 'You stay the owner'],
      card1: ['The renovation is *finished*.', 'Before you furnish it, decide how you will let it.'],
      object: 'empty',
      card4: 'Your free report shows the finished property *as a short let*.',
    },
  },

  '17': {
    id: '17',
    name: 'Renting rules changed',
    label: 'Renting rules changed',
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
      `Landlords {in_area}: a free income report on letting to guests for a few nights at a time, not a tenant for years. {opt|The rules for renting to tenants have changed.} ${TAIL}`,
      `Landlords {in_area} with a tenancy ending: get a free report on a short let before you sign another one. ${TAIL}`,
      `Landlords {in_area}: free short-let income report, guests for days rather than a tenancy. {figure|It shows the short let next to the rent.} ${TAIL}`,
    ],
    headlines: ['Renting rules changed? See a short let', 'Guests for days, not a tenancy', 'Tenancy ending? Compare it first'],
    coverageHeadline: { uk: 'New renting rules, UK landlords', areas: 'Renting rules changed in {places}?' },
    descriptions: ['Days, not a tenancy', 'Before another tenancy', 'Keep control of your property'],
    hooks: {
      a: 'Landlords {short_in}: a free report on guests, not a tenancy',
      b: 'Renting rules changed? A free income report for landlords {short_in}',
    },
    screen: ['The rules for renting have changed', 'Guests stay days, not years', 'You can still sell or use it'],
    script: [
      'Landlords {spoken_in}, here is a free income report on letting to guests, not a tenant.',
      'The rules for renting to tenants have changed. With a short let, guests stay days, not years.',
      '{figure|The report puts the short let next to the rent.}',
      'With {company} running it, you keep control, and you stay the owner. {fee}',
      'Get your free income report.',
    ],
    stills: {
      hook: 'Renting rules *changed*?',
      sub: 'Before you sign another tenancy, see it as a short-term let, where guests stay days, not years.',
      benefits: ['Guests for days, not years', 'You stay the owner'],
      card1: ['Renting rules *changed*?', 'Before you sign another tenancy, there is another way to let it.'],
      object: 'rules',
      card4: 'Your free report shows the *short let next to the rent*.',
    },
  },

  '8': {
    id: '8',
    name: 'It only has to pay for itself',
    label: 'Pays its own way',
    persona: 'modest-goal-owner',
    message: 'earnings-estimate',
    hookType: 'number',
    telling: 'quietest',
    needs: 'quietest_month',
    prefer: ['photo', 'carousel', 'video'],
    concept: {
      sentence: 'Owner who only needs the property to pay its own way sees the take-home in the quietest month of the year.',
      doubt: 'What about the quiet months?',
      forWho: 'For landlords who want the property to pay its own way',
    },
    primary: [
      `Landlords {in_area}: a free report shows the quietest month of the year, not just the busiest one. {opt|Does the property pay its own way all year?} ${TAIL}`,
      `Landlords {in_area}: get a free income report on the property month by month, quiet months included. ${TAIL}`,
      `Landlords {in_area}: free short-let report, with the slowest month shown. {figure|It shows the take-home in the quietest month.} ${TAIL}`,
    ],
    headlines: ['Pays its own way, even in winter?', 'The quietest month, shown first', 'Not just the busy months'],
    coverageHeadline: { uk: 'Quiet months shown, UK landlords', areas: 'Quiet months in {places}' },
    descriptions: ['The slowest month, shown', 'Month by month, free', 'Quiet months included'],
    hooks: {
      a: 'Landlords {short_in}: a free report on the quietest month',
      b: 'The quietest month, shown: free income report for landlords {short_in}',
    },
    screen: ['Not the busiest month: the quietest', 'Every month of the year, shown', 'Does it pay its own way?'],
    script: [
      'Landlords {spoken_in}, here is a free report that shows the quietest month, not just the busiest.',
      'You see every month of the year, so you know if the property pays its own way.',
      '{figure|The report shows the take-home, month by month.}',
      '{company} looks after the guests in the busy months and the quiet ones, and you stay the owner. {fee}',
      'Get your free income report.',
    ],
    stills: {
      hook: 'Even in the *quietest month*',
      sub: 'Not the busiest month of the year: the slowest one, after costs.',
      benefits: ['Quiet months shown', 'You stay the owner'],
      card1: ['Does it pay its own way in the *quietest month*?', 'Most forecasts show the busy months. This one starts with the quiet one.'],
      object: 'quiet',
      card4: 'Your free report shows *every month*, quiet ones included.',
    },
  },

  '7': {
    id: '7',
    name: 'The empty house',
    label: 'Empty house',
    persona: 'empty-home-owner',
    message: 'earnings-estimate',
    hookType: 'story',
    telling: 'empty',
    prefer: ['photo', 'video', 'carousel'],
    concept: {
      sentence: 'Owner of a house sitting empty sees nothing coming in against a short let, and keeps the house to use or sell later.',
      doubt: 'Is it worth the bother?',
      forWho: 'For owners of a house that is sitting empty',
    },
    primary: [
      `Homeowners {in_area} with a house sitting empty: a free report shows what it could take home as a short let. {opt|Keep it, use it, or sell it later.} ${TAIL}`,
      `Homeowners {in_area}: an empty house brings nothing in, so see a free income report on letting it to guests. ${TAIL}`,
      `Homeowners {in_area} with an empty property: free short-let income report, in about a minute. {figure|It shows what it could take home.} ${TAIL}`,
    ],
    headlines: ['House sitting empty? See the report', 'Empty, or earning its keep', 'Keep it, and let it to guests'],
    coverageHeadline: { uk: 'An empty house in the UK?', areas: 'An empty house in {places}?' },
    descriptions: ['Nothing in, or a take-home', 'Keep it to use or sell later', 'For a house sitting empty'],
    hooks: {
      a: 'Homeowners {short_in}: a free report on the house sitting empty',
      b: 'House sitting empty? A free income report for homeowners {short_in}',
    },
    screen: ['Sitting empty, nothing coming in', 'Guests book it a few nights at a time', 'Keep it to use or sell later'],
    script: [
      'Homeowners {spoken_in}, here is a free report on the house that is sitting empty.',
      'Empty, it brings nothing in. Let to guests a few nights at a time, it can pay its way.',
      '{figure|The report shows what it could take home.}',
      '{company} does everything, and you stay the owner, free to use it or sell it later. {fee}',
      'Get your free income report.',
    ],
    stills: {
      hook: 'Sitting *empty*?',
      sub: 'An empty house brings nothing in. Let to guests, it could pay its way, and it stays yours.',
      benefits: ['Keep it, use it, sell it later', 'You stay the owner'],
      card1: ['The house is *sitting empty*.', 'Nothing is coming in, and it is still yours to keep.'],
      object: 'empty',
      card4: 'Your free report shows what it could take home, *while you decide*.',
    },
  },

  '3b': {
    id: '3b',
    name: 'Selling, or it will not sell',
    label: 'Not selling yet',
    persona: 'seller',
    message: 'earnings-estimate',
    hookType: 'question',
    telling: 'big',
    prefer: ['photo', 'carousel', 'video'],
    concept: {
      sentence: 'Owner whose property is on the market, or will not sell, sees what it could take home as a short let while it waits.',
      doubt: 'Will guests get in the way of viewings?',
      forWho: 'For owners whose property is on the market or will not sell',
    },
    primary: [
      `Homeowners {in_area} with a property that will not sell: a free report shows what it could take home while it waits. {opt|Viewings are booked around the guests.} ${TAIL}`,
      `Homeowners {in_area} selling up: get a free income report on letting it to guests until it sells. ${TAIL}`,
      `Homeowners {in_area} with a property on the market and not moving: free short-let income report, in about a minute. {figure|It shows the take-home while it waits.} ${TAIL}`,
    ],
    headlines: ['Not selling? Let it earn while it waits', 'On the market, and still paying its way', 'Viewings booked around the guests'],
    coverageHeadline: { uk: 'Selling a property in the UK?', areas: 'Selling in {places}?' },
    descriptions: ['While it waits to sell', 'Viewings around the guests', 'Until the right buyer comes'],
    hooks: {
      a: 'Homeowners {short_in}: a free report while it waits to sell',
      b: 'Not selling yet? A free income report for homeowners {short_in}',
    },
    screen: ['On the market, and not moving', 'Guests in, viewings around them', 'Earning while it waits to sell'],
    script: [
      'Homeowners {spoken_in}, if your property will not sell, here is a free report on letting it while it waits.',
      'Guests book it a few nights at a time, and viewings are booked around them.',
      '{figure|The report shows the take-home while it waits.}',
      '{company} runs it until it sells, and you stay the owner. {fee}',
      'Get your free income report.',
    ],
    stills: {
      hook: 'Not selling *yet*?',
      sub: 'While it waits for the right buyer, guests can book it, and viewings fit around them.',
      benefits: ['Viewings around the guests', 'You stay the owner'],
      card1: ['On the market, and *not moving*?', 'It does not have to sit there costing you while it waits.'],
      object: 'big',
      card4: 'Your free report shows the take-home *while it waits to sell*.',
    },
  },

  '1': {
    id: '1',
    name: 'Money not working',
    label: 'Long let or short let',
    persona: 'long-let-landlord',
    message: 'long-vs-short-compare',
    hookType: 'comparison',
    telling: 'compare',
    prefer: ['photo', 'carousel', 'video'],
    concept: {
      sentence: 'Landlord whose rent seems to disappear after the bills sees which earns more: the long let or a short let.',
      doubt: 'Would a short let really leave more?',
      forWho: 'For landlords who want to know which earns more',
    },
    primary: [
      `Landlords {in_area}: a free report shows which earns more for your property, a long let or a short let. {opt|See it before the next rent review.} ${TAIL}`,
      `Landlords {in_area}: get a free income report that puts your rent against a short-term let, like an Airbnb. ${TAIL}`,
      `Landlords {in_area}: free report, the rent you get now against a short let. {figure|It shows both, after costs.} ${TAIL}`,
    ],
    headlines: ['Long let or Airbnb? See which earns more', 'Your rent against a short let', 'Which earns more for your property'],
    coverageHeadline: { uk: 'Long or short let, UK landlords', areas: 'Long or short let in {places}' },
    descriptions: ['Which earns more, free', 'Rent next to a short let', 'See it before the rent review'],
    hooks: {
      a: 'Landlords {short_in}: long let or short let? A free report',
      b: 'Which earns more? A free income report for landlords {short_in}',
    },
    screen: ['Long let or short let?', 'Your rent on one side, guests on the other', 'See which earns more'],
    script: [
      'Landlords {spoken_in}, long let or short let? Here is a free report that shows which earns more.',
      'It puts the rent from a tenant on one side and a short-term let, like an Airbnb, on the other.',
      '{figure|You see both, after costs.}',
      'If you choose the short let, {company} runs it, and you stay the owner. {fee}',
      'Get your free income report.',
    ],
    stills: {
      hook: 'Long let or *short let*?',
      sub: 'Is your rental still worth it? See the rent next to a short-term let, like an Airbnb.',
      benefits: ['Both, side by side', 'You stay the owner'],
      card1: ['Long let or *short let*?', 'Is your rental still worth it after the bills? Find out which earns more.'],
      object: 'compare',
      card4: 'Your free report shows *which earns more*, before you choose.',
    },
  },

  '2': {
    id: '2',
    name: 'Done with tenants',
    label: 'Done with tenants',
    persona: 'tired-landlord',
    message: 'no-tenancy-risk',
    hookType: 'question',
    telling: 'ledger',
    prefer: ['video', 'photo', 'carousel'],
    concept: {
      sentence: 'Landlord worn out by difficult tenants sees a way to let without a tenancy, with every cost shown.',
      doubt: 'Is it more work than a tenant?',
      forWho: 'For landlords who are done with tenants',
    },
    primary: [
      `Landlords {in_area} done with tenants: a free report on letting to guests instead, with every cost shown. {opt|No tenancy, and someone else handles the guests.} ${TAIL}`,
      `Landlords {in_area} who have had enough of tenants: get a free income report on a short-term let, like an Airbnb. ${TAIL}`,
      `Landlords {in_area}: free short-let income report, for when you are done with tenancies. {figure|It shows the costs and the take-home.} ${TAIL}`,
    ],
    headlines: ['Done with tenants? There is another way', 'No tenancy, guests instead', 'Had enough of tenancies?'],
    coverageHeadline: { uk: 'Done with tenants, UK landlords?', areas: 'Done with tenants in {places}?' },
    descriptions: ['No tenancy, guests instead', 'Someone else handles the guests', 'When tenants have worn you out'],
    hooks: {
      a: 'Landlords {short_in}: done with tenants? A free income report',
      b: 'No tenancy: a free income report for landlords {short_in}',
    },
    screen: ['Done with tenants?', 'No tenancy, guests a few nights at a time', 'Every cost shown, then the take-home'],
    script: [
      'Landlords {spoken_in}, done with tenants? Here is a free report on letting to guests instead.',
      'There is no tenancy. Guests stay a few nights at a time, and someone else looks after them.',
      '{figure|The report shows every cost, then the take-home.}',
      '{company} handles the guests, and you stay the owner. {fee}',
      'Get your free income report.',
    ],
    stills: {
      hook: 'Done with *tenants*?',
      sub: 'No tenancy: guests stay a few nights at a time, and someone else handles them.',
      benefits: ['No tenancy', 'You stay the owner'],
      card1: ['Done with *tenants*?', 'There is a way to let it with no tenancy at all.'],
      object: 'tenancy',
      card4: 'Your free report shows *every cost*, then what is left.',
    },
  },

  '6': {
    id: '6',
    name: 'Moving for work in the UK',
    label: 'Moving for work',
    persona: 'owner-relocating',
    message: 'hands-off-management',
    hookType: 'story',
    telling: 'year',
    prefer: ['video', 'carousel', 'photo'],
    concept: {
      sentence: 'Homeowner moving away for work keeps the home and lets it to guests, run by someone local while they are hours away.',
      doubt: 'How can I run it from hours away?',
      forWho: 'For homeowners moving away for work',
    },
    primary: [
      `Homeowners {in_area} moving for work: a free report shows what your home could take home while you are hours away. {opt|Keep it, and come back to it when you want.} ${TAIL}`,
      `Homeowners {in_area} relocating for a job: get a free income report before you sell or let to a tenant. ${TAIL}`,
      `Homeowners {in_area} with a new job in a new town: free short-let income report for the home you leave behind. {figure|It shows the bookings across the year.} ${TAIL}`,
    ],
    headlines: ['Moving for work? Keep your home', 'New job, and the home still yours', 'Hours away, and it still runs'],
    coverageHeadline: { uk: 'Moving for work in the UK?', areas: 'Leaving {places} for work?' },
    descriptions: ['Keep it while you are away', 'Run locally, hands-off for you', 'Come back to it when you want'],
    hooks: {
      a: 'Homeowners {short_in} moving for work: a free income report',
      b: 'New job somewhere else? A free report for homeowners {short_in}',
    },
    screen: ['New job, hours away', 'Someone local runs it for you', 'Come back to it when you want'],
    script: [
      'Homeowners {spoken_in} moving for work, here is a free report on keeping your home and letting it to guests.',
      'You are hours away, so someone local runs it, and you can come back to it when you want.',
      '{figure|The report shows the bookings across the year.}',
      '{company} does everything on the ground, and you stay the owner. {fee}',
      'Get your free income report.',
    ],
    stills: {
      hook: 'Moving for *work*?',
      sub: 'Keep your home, let guests book it, and have someone local run it while you are away.',
      benefits: ['Run locally for you', 'You stay the owner'],
      card1: ['Moving away for *work*?', 'You do not have to sell, or hand it to a tenant for years.'],
      object: 'away',
      card4: 'Your free report shows *the year ahead* while you are away.',
    },
  },

  '12': {
    id: '12',
    name: 'Fixed rate ending',
    label: 'Fixed rate ending',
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
      `Landlords {in_area}: a free report shows the property's take-home in its quietest month, before your fixed rate ends. {opt|When the rate goes up, the rent does not.} ${TAIL}`,
      `Landlords {in_area} with a fixed rate ending: get a free income report on the property as a short let. ${TAIL}`,
      `Landlords {in_area}: free short-let report before the remortgage, quiet months included. {figure|It shows the take-home in the slowest month.} ${TAIL}`,
    ],
    headlines: ['Fixed rate ending? See the report', 'When the rate goes up, rent does not', 'Before you remortgage, see this'],
    coverageHeadline: { uk: 'Fixed rate ending, UK landlords?', areas: 'Fixed rate ending in {places}?' },
    descriptions: ['Before the remortgage', 'The property, in its slowest month', 'Ahead of the rate change'],
    hooks: {
      a: 'Landlords {short_in}: a free report before your fixed rate ends',
      b: 'Fixed rate ending? A free income report for landlords {short_in}',
    },
    screen: ['The fixed rate is ending', 'The property, in its quietest month', 'Before you sign the remortgage'],
    script: [
      'Landlords {spoken_in}, before your fixed rate ends, here is a free report on the property as a short let.',
      'When the fixed rate ends, the rent does not go up with it. The report shows even the quietest month.',
      '{figure|You see the take-home, month by month.}',
      '{company} runs it all year, and you stay the owner. {fee}',
      'Get your free income report.',
    ],
    stills: {
      hook: 'Fixed rate *ending*?',
      sub: 'When the fixed rate ends, the rent does not go up with it. See the property in its quietest month.',
      benefits: ['Quietest month shown', 'You stay the owner'],
      card1: ['Fixed rate *coming to an end*?', 'When it does, the rent from a tenant does not go up with it.'],
      object: 'quiet',
      card4: 'Your free report shows the property *in every month*.',
    },
  },

  '13': {
    id: '13',
    name: 'Done with student lets or an HMO',
    label: 'Done with student lets',
    persona: 'student-hmo-landlord',
    message: 'long-vs-short-compare',
    hookType: 'question',
    telling: 'year',
    prefer: ['carousel', 'photo', 'video'],
    concept: {
      sentence: 'Student or HMO landlord tired of room-by-room lets sees the whole property let to guests, with summer the busiest season.',
      doubt: 'What about the summer gap?',
      forWho: 'For landlords who are done with student lets',
    },
    primary: [
      `Landlords {in_area} done with student lets: a free report on letting the whole property to guests. {opt|Summer is the busy season, not a gap.} ${TAIL}`,
      `Landlords {in_area} with an HMO: get a free income report on the whole property as a short let. ${TAIL}`,
      `Landlords {in_area}: free short-let income report, whole property, no rooms to fill. {figure|It shows the bookings through the summer.} ${TAIL}`,
    ],
    headlines: ['Done with student lets?', 'Summer busy, not empty', 'The whole property, not room by room'],
    coverageHeadline: { uk: 'Student landlords across the UK', areas: 'Student landlords in {places}' },
    descriptions: ['No rooms to fill one by one', 'Summer as the busy season', 'The whole property, guests'],
    hooks: {
      a: 'Landlords {short_in}: done with student lets? A free report',
      b: 'Summer busy, not empty: a free income report for landlords {short_in}',
    },
    screen: ['Done with student lets?', 'The whole property, not room by room', 'Summer is the busy season'],
    script: [
      'Landlords {spoken_in}, done with student lets? Here is a free report on letting the whole property to guests.',
      'No rooms to fill one by one, and summer becomes the busy season instead of a gap.',
      '{figure|The report shows the summer bookings, and the rest of the year.}',
      '{company} looks after the guests, and you stay the owner. {fee}',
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
    persona: 'life-change-owner',
    message: 'earnings-estimate',
    hookType: 'story',
    telling: 'year',
    prefer: ['carousel', 'video', 'photo'],
    concept: {
      sentence: 'Homeowner planning a year out or a change of life lets the house help pay for it, and keeps it to come back to.',
      doubt: 'Can I come back to it?',
      forWho: 'For homeowners planning a year out',
    },
    primary: [
      `Homeowners {in_area} taking a year out: a free report shows what the house could take home while you are away. {opt|Keep it, and keep your own weeks in it.} ${TAIL}`,
      `Homeowners {in_area} planning a change: get a free income report on letting the house to guests. ${TAIL}`,
      `Homeowners {in_area} with a big change ahead: free short-let income report, in about a minute. {figure|It shows the year, month by month.} ${TAIL}`,
    ],
    headlines: ['Taking a year out? Let the house help', 'A year away, the house still yours', 'The house, still yours to come back to'],
    coverageHeadline: { uk: 'A year out, for UK homeowners', areas: 'A year out from {places}?' },
    descriptions: ['For the year away', 'The house to come back to', 'Keep your own weeks in it'],
    hooks: {
      a: 'Homeowners {short_in}: taking a year out? A free income report',
      b: 'A year away: a free report for homeowners {short_in}',
    },
    screen: ['A year out, a change of pace', 'The house booked while you are away', 'Still yours to come back to'],
    script: [
      'Homeowners {spoken_in} taking a year out, here is a free report on letting the house while you are away.',
      'Guests book it a few nights at a time, and you can keep weeks for yourself.',
      '{figure|The report shows the year, month by month.}',
      '{company} runs it while you are gone, and you stay the owner. {fee}',
      'Get your free income report.',
    ],
    stills: {
      hook: 'Taking a *year out*?',
      sub: 'Let the house help pay for it, and keep it to come back to.',
      benefits: ['Your own weeks kept', 'You stay the owner'],
      card1: ['Taking a *year out*?', 'The house can be booked by guests while you are away, and still be yours.'],
      object: 'year',
      card4: 'Your free report shows *the year ahead*, month by month.',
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
