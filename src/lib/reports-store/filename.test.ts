import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reportFileName, uniqueNames } from './filename.ts';

const BAD = /[\\/:*?"<>|\u0000-\u001f]/;

test('plain address with London date', () => {
  assert.equal(reportFileName('12 High Street, Leeds', '2026-11-30T10:00:00Z'), '12 High Street, Leeds – 30 Nov 2026.pdf');
  assert.equal(reportFileName('1 A Rd', '2026-06-30T23:30:00Z'), '1 A Rd – 1 Jul 2026.pdf');
  assert.equal(reportFileName('1 A Rd', new Date('2026-09-05T10:00:00Z')), '1 A Rd – 5 Sep 2026.pdf');
});

test('unsafe characters never survive', () => {
  const nasty = ['a/b\\c:d*e?f"g<h>i|j', 'x\u0000y\nz\tw', '../../etc/passwd', '..', 'a..b', '...hidden', 'Flat 2/3 ..\\x'];
  for (const n of nasty) {
    const name = reportFileName(n, '2026-11-30T10:00:00Z');
    const stem = name.slice(0, name.lastIndexOf(' – '));
    assert.ok(!BAD.test(name), name);
    assert.ok(!name.includes('..'), name);
    assert.ok(!stem.startsWith('.') && !stem.endsWith('.') && !stem.startsWith(' '), name);
  }
});

test('keeps unicode letters and allowed punctuation', () => {
  assert.equal(reportFileName("Flat 2, O'Brien & Sons (Café) St-Ives", '2026-11-30T10:00:00Z'), "Flat 2, O'Brien & Sons (Café) St-Ives – 30 Nov 2026.pdf");
});

test('empty or null becomes Report', () => {
  assert.equal(reportFileName(null, '2026-11-30T10:00:00Z'), 'Report – 30 Nov 2026.pdf');
  assert.equal(reportFileName('  /// ', '2026-11-30T10:00:00Z'), 'Report – 30 Nov 2026.pdf');
  assert.equal(reportFileName('....', '2026-11-30T10:00:00Z'), 'Report – 30 Nov 2026.pdf');
});

test('capped at 120 characters', () => {
  const name = reportFileName('a'.repeat(300), '2026-11-30T10:00:00Z');
  const stem = name.slice(0, name.lastIndexOf(' – '));
  assert.equal(stem.length, 120);
});

test('uniqueNames numbers duplicates and avoids collisions', () => {
  assert.deepEqual(uniqueNames(['A.pdf', 'B.pdf', 'a.pdf', 'A.pdf']), ['A.pdf', 'B.pdf', 'a (2).pdf', 'A (3).pdf']);
  assert.deepEqual(uniqueNames(['A.pdf', 'A.pdf', 'A (2).pdf']), ['A.pdf', 'A (3).pdf', 'A (2).pdf']);
  assert.deepEqual(uniqueNames([]), []);
});
