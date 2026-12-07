import assert from 'node:assert/strict';
import { previewDelivery } from './preview-studio-delivery.mjs';

for (const [scenario, path] of [
  ['guide-claim', '/free-guides/ez-8-steps'],
  ['book-grant', '/vault?book=5e-framework'],
  ['course-unlock', '/vault?course=welcome-package'],
  ['classroom-course-unlock', '/vault?course=welcome-package'],
  ['post-claim-day2', '/free-guides/ez-8-steps'],
  ['post-claim-day5', '/free-guides/ez-8-steps'],
]) {
  const draft = previewDelivery(scenario);
  assert.equal(draft.status, 'draft-only');
  assert.equal(draft.url, 'https://studio.coloradomastermind.com' + path);
  assert.match(draft.text, /^DRAFT ONLY - DO NOT SEND/);
  for (const key of ['to', 'from', 'recipient', 'sender']) assert.ok(!Object.hasOwn(draft, key));
  assert.doesNotMatch(draft.text + draft.subject, /\{[\w]+\}/);
  if (scenario !== 'post-claim-day5') assert.ok(draft.text.includes(draft.url));
}
assert.throws(() => previewDelivery('constructor'), /Unknown/);
console.log('PASS: six delivery draft previews; no sender, recipient or unresolved merge fields.');

// WBR-505 readiness (2026-12-05 evening): every preview destination resolves to
// a real Studio route, the guide claim has a rollback path, and nothing in the
// preview path can send, store or address mail.
import { readFileSync } from 'node:fs';
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const vercel = JSON.parse(read('vercel.json'));
const rewrites = new Map((vercel.rewrites || []).map(rule => [rule.source, rule.destination]));
assert.equal(rewrites.get('/free-guides/:guide'), '/api/hub-page?tool=free-guide&guide=:guide');
assert.equal(rewrites.get('/vault'), '/api/hub-page?tool=vault');

const hubPage = read('api/hub-page.js');
const guideBlock = hubPage.slice(hubPage.indexOf('FREE_GUIDES'), hubPage.indexOf('});', hubPage.indexOf('FREE_GUIDES')));
const { editions } = await import('./stage-library-second-edition-swap.mjs');
const migrations = ['2026-12-01-classroom-welcome-package-lessons.sql'].map(file => read('supabase_migrations/' + file)).join('\n');
const destinations = new Set();
for (const scenario of ['guide-claim', 'book-grant', 'course-unlock', 'classroom-course-unlock', 'post-claim-day2', 'post-claim-day5']) {
  const { pathname, searchParams } = new URL(previewDelivery(scenario).url);
  destinations.add(pathname + '?' + searchParams);
  if (pathname.startsWith('/free-guides/')) {
    const slug = pathname.split('/')[2];
    assert.match(guideBlock, new RegExp(`'${slug}': \\['STUDIO_[A-Z0-9_]+_PUBLIC_CLAIM', '[a-z0-9-]+'\\]`), `guide ${slug} has a claim env and legacy fallback`);
  } else {
    assert.equal(pathname, '/vault');
    if (searchParams.has('book')) assert.ok(Object.hasOwn(editions, searchParams.get('book')), 'book slug is a Library title');
    if (searchParams.has('course')) assert.match(migrations, new RegExp(`'${searchParams.get('course')}'`), 'course slug is seeded');
  }
}
// Rollback: with no valid claim code the guide route falls back to the legacy
// coupon page instead of a dead claim link.
assert.match(hubPage, /\/\^\[a-f0-9\]\{18,64\}\$\/\.test\(code\)\s*\n?\s*\? '\/vault\?claim=' \+ code\s*\n?\s*: 'https:\/\/coloradomastermind\.onlinecoursehost\.com\/courses\/' \+ legacy/);

// Zero-send gates: no transport, network, secrets, writes or addresses.
const previewSource = read('scripts/preview-studio-delivery.mjs');
const fixtureSource = read('scripts/fixtures/bfcm-delivery-drafts.json');
assert.doesNotMatch(previewSource, /\bfetch\(|resend|RESEND_API_KEY|nodemailer|smtp|signInWithOtp|writeFile|appendFile|process\.env/i);
assert.doesNotMatch(previewSource.replace(/^import .*$/gm, ''), /\bimport\(/);
assert.deepEqual([...previewSource.matchAll(/^import .* from '([^']+)';$/gm)].map(m => m[1]).sort(), ['node:fs', 'node:url']);
assert.doesNotMatch(fixtureSource, /[\w.+-]+@[\w-]+\.[\w.]+/);
console.log(`PASS: WBR-505 readiness; ${destinations.size} destinations route to real Studio paths, guide claim keeps its legacy rollback, preview path has no transport, secrets, writes or addresses.`);
