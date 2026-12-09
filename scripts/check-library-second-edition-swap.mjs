import assert from 'node:assert/strict';
import fs from 'node:fs';
import { editions, stageManifest, liveSwaps, heldForRebuild, verifyLiveSwaps } from './stage-library-second-edition-swap.mjs';

const pdf = Buffer.from('%PDF-1.7\nfixture\n%%EOF');
const observedAt = '2026-12-04T18:00:00Z';
const rows = Object.keys(editions).map(slug => ({ slug, format: 'pdf', content_path: slug + '/v1/old.pdf', content_version: 1 }));
const fixture = stageManifest('/fixture', { observedAt, rows }, file => {
  if (file.endsWith('/social-reply-strategy-draft-2026-12-05.pdf')) throw Object.assign(new Error('not rendered'), { code: 'ENOENT' });
  return pdf;
});
assert.equal(fixture.rows.length, 9);
assert.equal(fixture.rows.filter(x => x.status === 'prepared-for-review').length, 7);
assert.equal(fixture.rows.find(x => x.slug === 'social-media-reply-strategy').status, 'blocked');
assert.equal(fixture.rows.find(x => x.slug === 'content-lies').proposedStorageKey, null);
assert.equal(new Set(fixture.rows.map(x => x.proposedStorageKey)).size, 9);
assert.match(fixture.rows[0].sha256, /^[a-f0-9]{64}$/);
assert.equal(fixture.rows[0].previous.content_version, 1);
assert.equal(editions['social-media-reply-strategy'], 'social-reply-strategy-draft-2026-12-05.pdf');
const complete = stageManifest('/fixture', { observedAt, rows }, () => pdf);
assert.equal(complete.rows.filter(x => x.status === 'prepared-for-review').length, 8);
assert.equal(complete.rows.filter(x => x.status === 'blocked').length, 0);
assert.equal(stageManifest('/fixture', null, () => pdf).rows.filter(x => x.status === 'blocked').length, 8);
assert.throws(() => stageManifest('/fixture', { observedAt, rows: [...rows, rows[0]] }, () => pdf), /duplicate catalog/);
assert.throws(() => stageManifest('/fixture', { observedAt, rows }, () => Buffer.from('HTML error')), /Not a PDF/);
console.log('PASS Nine-book offline swap checks passed: missing draft and missing rollback block, old object retained, live web book untouched.');

// WBR-507: the seven live swaps, as read back from Studio on 2026-12-08 evening.
assert.equal(Object.keys(liveSwaps).length, 7);
assert.deepEqual(heldForRebuild, ['content-toolkit']);
assert.ok(!('content-toolkit' in liveSwaps), 'Content Toolkit waits for the Option 1 rebuild');
for (const [slug, s] of Object.entries(liveSwaps)) {
  assert.ok(slug in editions, slug + ' is a catalog book');
  assert.match(s.sha256, /^[a-f0-9]{64}$/);
  assert.match(s.previous_sha256, /^[a-f0-9]{64}$/);
  assert.notEqual(s.content_path, s.previous_content_path, slug + ' keeps a distinct rollback file');
  assert.ok(s.content_path.startsWith(slug + '/v'), slug + ' new file sits under its own versioned key');
}
const liveRows = Object.entries(liveSwaps).map(([slug, s]) => ({ slug, ...s }))
  .concat([{ slug: 'content-toolkit', content_path: 'content-toolkit/v1/the-content-toolkit.pdf' }]);
assert.deepEqual(verifyLiveSwaps(liveRows), []);
assert.equal(verifyLiveSwaps(liveRows.map(r => r.slug === 'six-fix' ? { ...r, sha256: 'f'.repeat(64) } : r)).length, 1);
assert.equal(verifyLiveSwaps(liveRows.map(r => r.slug === 'ez-8-steps' ? { ...r, previous_content_path: null } : r)).length, 1);
assert.equal(verifyLiveSwaps(liveRows.filter(r => r.slug !== 'idk-wtf-im-doing')).length, 1);
console.log('PASS Seven live Second Edition swaps recorded with rollback files kept; Content Toolkit held.');

// WBR-509: Admin Cover Mockups Review panel renders with DOM nodes only.
const adminHtml = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
const adminJs = fs.readFileSync(new URL('../js/admin-studio.js', import.meta.url), 'utf8');
const adminCss = fs.readFileSync(new URL('../css/admin-studio.css', import.meta.url), 'utf8');
assert.ok(adminHtml.includes('id="cover-mockups-panel"') && adminHtml.includes('href="#cover-mockups"'), 'admin has the panel and nav link');
const panelSrc = adminJs.slice(adminJs.indexOf('const COVER_FALLBACK_BOOK'), adminJs.indexOf('function renderStudioAdmin()'));
assert.ok(panelSrc.length > 500, 'panel code present');
assert.ok(!/\.innerHTML\s*=/.test(panelSrc), 'panel never assigns innerHTML');
assert.ok(adminJs.includes('renderCoverMockups();'), 'panel renders with the admin data');
assert.ok(adminJs.includes("'id,slug,title,status,cover_url'"), 'course covers load');
for (const src of ['/assets/covers/welcome-package-cover.png', '/assets/covers/vip-vault-recording-cover.png', '/assets/covers/library-book-cover.png']) {
  assert.ok(panelSrc.includes(src), 'panel shows ' + src);
  assert.ok(fs.existsSync(new URL('..' + src, import.meta.url)), src + ' exists');
}
assert.ok(/@media \(max-width: 640px\)[\s\S]*\.cover-mockup-pair \{ grid-template-columns: 1fr; \}/.test(adminCss), 'pairs stack on phones');
for (const [name, text] of [['admin.html', adminHtml], ['panel', panelSrc], ['admin-studio.css', adminCss]]) assert.ok(!text.includes('\u2014'), name + ' has no em dash');
console.log('PASS Cover Mockups Review panel: 3 new-vs-old pairs, shelf and course covers, DOM-only, stacks at phone width.');
