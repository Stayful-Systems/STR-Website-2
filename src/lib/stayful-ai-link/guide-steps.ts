/**
 * "Show me how" (batch 22, phase 3c): this site's copy of the academy's guide registry
 * (`src/lib/stayful-ai/guides.ts` in the academy repo; pinned there by `guides.snapshot.json`). Only these jobs and steps are ever
 * shown: a `guide` event from the stream just picks a job by key, and its own steps and words are ignored, so nothing the model or
 * a message says can point the overlay at an element. `guideSteps.test` checks every selector below is a marker in this repo's
 * source, so moving or deleting a marked button fails the build. NO IMPORTS (the panel, a client component, uses it).
 */
export type GuideStep = { selector: string; say: string };
export type GuideJobCopy = { job: string; page: string; title: string; steps: GuideStep[] };
export type GuideRunCopy = { job: string; title: string; steps: GuideStep[] };

/** The site name the academy puts on a `guide` event for jobs on this site. */
export const GUIDE_SITE = "intelligence";

export const GUIDE_STEPS: readonly GuideJobCopy[] = [
  {
    "job": "create_deal_feed",
    "page": "intel_feeds",
    "title": "Save a deal feed",
    "steps": [
      {
        "selector": "[data-ai-guide=\"create_deal_feed.new\"]",
        "say": "Press New feed to start one."
      },
      {
        "selector": "[data-ai-guide=\"create_deal_feed.name\"]",
        "say": "Give it a name you will recognise, for example Manchester two-beds."
      },
      {
        "selector": "[data-ai-guide=\"create_deal_feed.filters\"]",
        "say": "Choose the deal types, bedrooms, prices and areas you want."
      },
      {
        "selector": "[data-ai-guide=\"create_deal_feed.save\"]",
        "say": "Press Save feed. It is free, and you can have up to three."
      }
    ]
  }
];

/** The jobs to list in the panel's "Show me how" menu. */
export const guideJobs = (): { job: string; title: string }[] => GUIDE_STEPS.map((j) => ({ job: j.job, title: j.title }));

/** A job by key, or null. */
export function guideRunFor(job: unknown): GuideRunCopy | null {
  const j = typeof job === "string" ? GUIDE_STEPS.find((x) => x.job === job) : undefined;
  return j ? { job: j.job, title: j.title, steps: j.steps.map((s) => ({ ...s })) } : null;
}

/** A `guide` event from the stream: kept only for a job of this site; the steps are always this file's own. */
export function acceptGuideEvent(e: { job?: unknown; site?: unknown }): GuideRunCopy | null {
  return e.site === GUIDE_SITE ? guideRunFor(e.job) : null;
}
