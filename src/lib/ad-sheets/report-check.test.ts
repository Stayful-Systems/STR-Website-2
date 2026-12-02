import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bedroomsFromAnswers, decideRow, formInput, type CheckFacts, type CheckRow } from './report-check.ts';
import { runReportCheck, type ReportCheckDeps } from './report-check-run.ts';
import { questionsForCalculator } from './messages.ts';
import { findCodeInText } from './rows.ts';

/** Facebook lead-form leads of lead database customers (Zac, 2 Dec 2026): the daily check. */

const NOW = new Date('2026-12-03T09:43:00Z');
const row = (o: Partial<CheckRow> = {}): CheckRow => ({ rowId: 'r1', ownerId: 'o1', leadId: 'l1', createdAt: '2026-12-02T08:00:00Z', answers: { 'How many bedrooms does it have?': '3' }, ...o });
const facts = (o: Partial<CheckFacts> = {}): CheckFacts => ({ leadHasReport: false, calculatorLeadId: null, postcode: 'NG7 1AA', stopped: false, overCap: false, ...o });

test('the bedrooms answer is read from any bedrooms column: numbers, "5 or more", studio; none is null', () => {
  assert.equal(bedroomsFromAnswers({ 'How many bedrooms does it have?': '2' }), 2);
  assert.equal(bedroomsFromAnswers({ bedrooms: '5 or more' }), 5);
  assert.equal(bedroomsFromAnswers({ 'Number of beds': 'Studio' }), 0);
  assert.equal(bedroomsFromAnswers({ 'Where are you with the tenancy?': 'Notice has been given' }), null);
  assert.equal(bedroomsFromAnswers(null), null);
});

test('nothing happens before the wait; a landlord who used the calculator (this lead or another) is left alone', () => {
  assert.deepEqual(decideRow(row({ createdAt: '2026-12-03T08:00:00Z' }), facts(), NOW, 24), { kind: 'not_yet' });
  assert.deepEqual(decideRow(row(), facts({ leadHasReport: true }), NOW, 24), { kind: 'used_calculator', leadId: 'l1' });
  assert.deepEqual(decideRow(row(), facts({ calculatorLeadId: 'l9' }), NOW, 24), { kind: 'used_calculator', leadId: 'l9' });
});

test('otherwise the report runs from the form; it waits when stopped or the day is full; skipped without bedrooms or postcode', () => {
  assert.deepEqual(decideRow(row(), facts(), NOW, 24), { kind: 'run', bedrooms: 3, postcode: 'NG7 1AA' });
  assert.deepEqual(decideRow(row(), facts({ stopped: true }), NOW, 24), { kind: 'wait', code: 'stopped' });
  assert.deepEqual(decideRow(row(), facts({ overCap: true }), NOW, 24), { kind: 'wait', code: 'day_full' });
  assert.deepEqual(decideRow(row({ answers: {} }), facts(), NOW, 24), { kind: 'skip', code: 'no_bedrooms' });
  assert.deepEqual(decideRow(row(), facts({ postcode: null }), NOW, 24), { kind: 'skip', code: 'no_postcode' });
});

test('the report input: the postcode as the address line, the form bedrooms, guests from bedrooms, never a street', () => {
  const i = formInput({ postcode: 'NG7 1AA', bedrooms: 3, email: 'a@b.test' });
  assert.equal(i.property.address, 'Property in NG7 1AA');
  assert.equal(i.property.postcode, 'NG7 1AA');
  assert.equal(i.property.bedrooms, 3);
  assert.equal(i.property.guests, 6);
  assert.equal(formInput({ postcode: 'X1 1XX', bedrooms: 0, email: null }).property.guests, 2);
});

function deps(rows: CheckRow[], f: (r: CheckRow) => CheckFacts, perRun = 6) {
  const calls: string[] = [];
  const states = new Map<string, string>();
  const d: ReportCheckDeps = {
    waitHours: async () => 24,
    perRun: async () => perRun,
    waitingRows: async () => rows.filter((r) => !states.has(r.rowId)),
    facts: async (r) => f(r),
    leadEmail: async () => 'x@y.test',
    prepareReport: async (r, input) => (calls.push(`prepare:${r.leadId}:${input.property.bedrooms}`), true),
    runReport: async (id) => (calls.push(`run:${id}`), 'done'),
    recordUnrunnable: async (r) => (calls.push(`unrunnable:${r.leadId}`), true),
    pushAdLead: async (id) => calls.push(`push:${id}`),
    notifyOperator: async (id) => calls.push(`notify:${id}`),
    markRow: async (id, state, code) => {
      if (states.has(id)) return false;
      states.set(id, code ? `${state}:${code}` : state);
      return true;
    },
    now: () => NOW,
  };
  return { d, calls, states };
}

test('a run: used the calculator → marked, nothing sent; not used → prepared, marked, run once; no bedrooms → sent as unrunnable', async () => {
  const rows = [row({ rowId: 'a', leadId: 'la' }), row({ rowId: 'b', leadId: 'lb' }), row({ rowId: 'c', leadId: 'lc', answers: {} })];
  const { d, calls, states } = deps(rows, (r) => facts(r.rowId === 'a' ? { leadHasReport: true } : {}));
  const s = await runReportCheck(d);
  assert.deepEqual({ used: s.usedCalculator, ran: s.ran, skipped: s.skipped }, { used: 1, ran: 1, skipped: 1 });
  assert.deepEqual(Object.fromEntries(states), { a: 'used_calculator', b: 'report_run', c: 'report_skipped:no_bedrooms' });
  assert.deepEqual(calls, ['prepare:lb:3', 'run:lb', 'unrunnable:lc', 'push:lc', 'notify:lc']);
  // a second run finds nothing waiting: never twice
  const again = await runReportCheck(d);
  assert.equal(again.looked, 0);
});

test('at most perRun reports a run (the rest wait); a dry run decides and runs, writes and sends nothing', async () => {
  const rows = ['a', 'b', 'c'].map((id) => row({ rowId: id, leadId: `l${id}` }));
  const one = deps(rows, () => facts(), 2);
  const s = await runReportCheck(one.d);
  assert.equal(s.ran, 2);
  assert.equal(s.waiting, 1);
  const dry = deps(rows, () => facts(), 6);
  const ds = await runReportCheck(dry.d, { dry: true });
  assert.deepEqual(ds.would?.map((w) => w.decision), ['run', 'run', 'run']);
  assert.deepEqual(dry.calls, []);
  assert.equal(dry.states.size, 0);
});

test('every lead database form asks bedrooms, before the postcode; a form that already asks it is unchanged', () => {
  const q = [{ id: 'leaving', label: 'When?', kind: 'choice' as const, options: ['Soon'], required: true }, { id: 'postcode', label: 'Postcode?', kind: 'text' as const, required: true }];
  assert.deepEqual(questionsForCalculator(q).map((x) => x.id), ['leaving', 'bedrooms', 'postcode']);
  const has = [...q.slice(0, 1), { id: 'bedrooms', label: 'Beds?', kind: 'choice' as const, options: ['1'], required: true }];
  assert.deepEqual(questionsForCalculator(has).map((x) => x.id), ['leaving', 'bedrooms']);
});

test('the sheet reads the newer ad codes too (story angles), not only 5B, 3A and 17', () => {
  assert.equal(findCodeInText('SI-3F9A2C-9-2 · Honest numbers'), 'SI-3F9A2C-9-2');
  assert.equal(findCodeInText('SI-3F9A2C-3B-1'), 'SI-3F9A2C-3B-1');
  assert.equal(findCodeInText('SI-3F9A2C-12-4'), 'SI-3F9A2C-12-4');
  assert.equal(findCodeInText('SI-3F9A2C-5B-1'), 'SI-3F9A2C-5B-1');
});
