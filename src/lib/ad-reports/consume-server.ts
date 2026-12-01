import 'server-only';

import { chargeNextBlock } from './charge-hook.ts';
import {
  adReportStatus,
  consumeAdReport as consume,
  failAdReport as fail,
  holdAdReport as hold,
  isAdLead as isLead,
  startAdReport as start,
  type AdReportStatus,
  type ConsumeOutcome,
} from './consume.ts';
import { stripeTaxOn } from './rules.ts';
import { readAdReportSettings } from './settings-server.ts';
import { liveAdReportStore, type ReserveResult } from './store.ts';

export type { AdReportStatus, ConsumeOutcome } from './consume.ts';

export const isAdLead = (leadId: string): Promise<boolean> => isLead(leadId, { store: liveAdReportStore() });

export const startAdReport = (leadId: string): Promise<ReserveResult> => start(leadId, { store: liveAdReportStore() });

export const consumeAdReport = (leadId: string, quality: { complete: boolean; trustworthy: boolean }) =>
  consume(leadId, quality, { store: liveAdReportStore(), chargeNextBlock });

export const failAdReport = (leadId: string, reason: string): Promise<void> => fail(leadId, reason, { store: liveAdReportStore() });

export const holdAdReport = (leadId: string): Promise<void> => hold(leadId, { store: liveAdReportStore() });

/** For Batch B: the member's ad report standing. */
export const getAdReportStatus = (ownerId: string): Promise<AdReportStatus> =>
  adReportStatus(ownerId, { store: liveAdReportStore(), settings: readAdReportSettings, stripeTax: stripeTaxOn() });
