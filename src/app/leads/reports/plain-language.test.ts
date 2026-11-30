import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/** Batch 70: the Reports tab uses plain words. Same scanner and banned words as the ads screens. */
const BANNED = /\b(?:packs?|versions?|regenerat\w*|checks|render\w*|codes?|allowance|hash|type-only)\b|primary text/i;

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** The words in a source file that a person could read: text between tags, and strings with a space and a letter in them. */
function visibleStrings(src: string): string[] {
  const body = code(src)
    .split('\n')
    .filter((line) => !/^\s*(?:import|export) .* from /.test(line) && !/^\s*import /.test(line) && !/eslint-disable/.test(line))
    .join('\n');
  const out: string[] = [];
  for (const m of body.matchAll(/>([^<>{}=;]*[A-Za-z][^<>{}=;]*)</g)) out.push(m[1].trim());
  for (const m of body.matchAll(/"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)) {
    const s = (m[1] ?? m[2] ?? m[3] ?? '').replace(/\$\{[^}]*\}/g, ' ');
    if (/\s/.test(s) && /[A-Za-z]{3}/.test(s)) out.push(s);
  }
  return out.filter((s) => s !== '');
}

const FILES = ['page.tsx', 'ReportsList.tsx', 'zip/route.ts', 'pdf/[id]/route.ts'];

test('no page, list or route message writes an internal word in a sentence', () => {
  let scanned = 0;
  for (const f of FILES) {
    for (const s of visibleStrings(read(`./${f}`))) {
      scanned += 1;
      assert.doesNotMatch(s, BANNED, `${f}: "${s}"`);
    }
  }
  assert.ok(scanned > 15, `scanned ${scanned} strings`);
});

test('the scanner itself catches an internal word in text and in a string', () => {
  assert.ok(visibleStrings('<p>Your pack is ready</p>').some((s) => BANNED.test(s)));
  assert.ok(visibleStrings('const a = "Make a new version of it";').some((s) => BANNED.test(s)));
  assert.ok(visibleStrings('const a = `Regenerate now`;').some((s) => BANNED.test(s)));
  assert.equal(visibleStrings('import x from "the pack of things";').length, 0);
  assert.equal(visibleStrings('const k = "version";').length, 0, 'a single word is a field name, not a sentence');
});

/** A string of style classes ("flex min-h-12 gap-2"), not a sentence. */
const looksLikeClasses = (s: string) => s.split(/\s+/).filter((t) => /^(?:[a-z0-9-]+:)*-?[a-z]+-[\w[\]/.#()%,-]+$/.test(t) || /^(?:flex|block|inline|hidden|grid|static|fixed|sr-only|shrink-0|truncate|underline)$/.test(t)).length >= 3;

test('the reading level stays low: no sentence on the screen is long', () => {
  const long: string[] = [];
  for (const f of FILES) {
    for (const s of visibleStrings(read(`./${f}`))) {
      if (looksLikeClasses(s)) continue;
      for (const sentence of s.split(/[.!?]\s+/)) if (sentence.trim().split(/\s+/).length > 30) long.push(`${f}: ${sentence}`);
    }
  }
  assert.deepEqual(long, []);
});
