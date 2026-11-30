#!/usr/bin/env node
// Static verification for WBR-508 Vadoo library to Classroom course mapping.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

const mapDoc = read('docs/library/vadoo-map-2026-11-30.md');
const migration = read('supabase_migrations/2026-11-30-classroom-vadoo.sql');
const vaultJs = read('js/vault.js');
const preview = JSON.parse(read('assets/vault/samples/och-courses-preview.json'));

const activeSlugs = [
  'welcome-package',
  'science-based-mindset-toolkit',
  '3-reasons-youve-failed',
  'content-clarity-gift-pack',
  'digital-guide-bundle'
];

const expectedMatched = [
  ['welcome-package', 'lesson-2', 'gUkrR2SiJxdgQGiEaRUqBbqWXRyCZyE9'],
  ['science-based-mindset-toolkit', 'smt-01', 'xWAOR9guvN9XsfhFjGvPmTx6We8oLnbT'],
  ['science-based-mindset-toolkit', 'smt-03', 'v1TprVJvFGMT1j1B6ErzMF117NSHIwtu'],
  ['science-based-mindset-toolkit', 'smt-04', 'jHsMtPSL0FXJPt0TtHT7BsK6HRacKVCv'],
  ['science-based-mindset-toolkit', 'smt-05', 'GYEoB6WuK82WZGHak1ukhemWYvVDbqXc'],
  ['science-based-mindset-toolkit', 'smt-06', 'ocM7sarD8dtcFRp6GK6uou3B921XeEO4'],
  ['science-based-mindset-toolkit', 'smt-07', 'VM7BAE8YZXM7jLBbut5lmOdVhH18fRZP'],
  ['science-based-mindset-toolkit', 'smt-08', 'bx3V0aQe5zbhAOvrjMNrpzjZy2EmYU0b'],
  ['science-based-mindset-toolkit', 'smt-09', 'eJCiL9x2a8Vbxvmm2H61WzuVX0E8kvmc'],
  ['science-based-mindset-toolkit', 'smt-10', 'gKvdjqfRKSHTlrVlCSmgMsiA0GFM96cd'],
  ['3-reasons-youve-failed', '3r-01', 'u0cNIA3J5H4VIijkkHhez94C7gwLfz2B'],
  ['3-reasons-youve-failed', '3r-02', 'Gel4UQ00E0sBwM2X7IZHle47moI5cjY0'],
  ['3-reasons-youve-failed', '3r-03', 'KOW1Evy1ncO4CXS8YU7xMpiTPAnigKtk'],
  ['3-reasons-youve-failed', '3r-04', 'wBbriNhUI9rxscBrHtBE78oF4KDbZhej'],
  ['3-reasons-youve-failed', '3r-05', 'vsL6KhHzyiuHM6jAuxG2IqoAVJn0bhXE']
];

const matchedSet = new Set(expectedMatched.map(([slug, id]) => `${slug}:${id}`));
let totalLessons = 0;
let unmatchedCount = 0;

for (const slug of activeSlugs) {
  const course = preview.find(c => c.slug === slug);
  assert(course, `Missing course ${slug} in och-courses-preview.json`);
  assert(mapDoc.includes(`\`${slug}\``), `vadoo-map-2026-11-30.md missing course ${slug}`);
  for (const lesson of course.lessons) {
    totalLessons += 1;
    assert(mapDoc.includes(`\`${lesson.id}\``), `vadoo-map-2026-11-30.md missing lesson ${lesson.id}`);
    if (!matchedSet.has(`${slug}:${lesson.id}`)) {
      unmatchedCount += 1;
    }
  }
}

assert.equal(totalLessons, 26, 'Expected 26 lessons across the 5 published Classroom courses');
assert.equal(expectedMatched.length, 15, 'Expected 15 matched Vadoo lessons');
assert.equal(unmatchedCount, 11, 'Expected 11 unmatched lessons');

for (const [slug, lessonId, vid] of expectedMatched) {
  const url = `https://api.vadoo.tv/landing_page?vid=${vid}`;
  assert(mapDoc.includes(vid), `vadoo-map-2026-11-30.md missing vid ${vid}`);
  assert(migration.includes(`('${slug}', '${lessonId}', '${url}'`), `Migration missing mapping for ${slug}/${lessonId}`);
  assert(/^[A-Za-z0-9_-]{8,80}$/.test(vid), `Invalid Vadoo ID format: ${vid}`);
}

assert(vaultJs.includes('function vadooEmbedUrl(rawUrl)'), 'js/vault.js must include vadooEmbedUrl');
assert(migration.includes('jsonb_array_elements(c.lessons)'), 'Migration must merge additively via jsonb_array_elements');
assert(!/\bdelete\s+from\b/i.test(migration), 'Additive migration must never delete rows');
assert(!/\bstatus\s*=/.test(migration), 'Additive migration must not overwrite course status');
assert(mapDoc.includes('2026-11-30'), 'Map doc must give a concrete date for David');

for (const [name, content] of [
  ['docs/library/vadoo-map-2026-11-30.md', mapDoc],
  ['supabase_migrations/2026-11-30-classroom-vadoo.sql', migration],
  ['scripts/check-classroom-vadoo-map.mjs', read('scripts/check-classroom-vadoo-map.mjs')]
]) {
  assert(!content.includes('\u2014'), `Em dash found in ${name}`);
}

console.log('Classroom Vadoo map checks passed (15 matched, 11 unmatched across 26 lessons).');
