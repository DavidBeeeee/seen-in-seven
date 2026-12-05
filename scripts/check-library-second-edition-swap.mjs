import assert from 'node:assert/strict';
import { editions, stageManifest } from './stage-library-second-edition-swap.mjs';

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
console.log('Nine-book offline swap checks passed: missing draft and missing rollback block, old object retained, live web book untouched.');
