// Offline only. No upload, database query, mutation or approval is performed here;
// the live swap itself ran through the admin Studio (see liveSwaps).
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const editions = Object.freeze({
  'idk-wtf-im-doing': 'idkwtf-new-edition-draft-2026-12-01.pdf',
  'mastermind-action-document': 'mastermind-action-document-draft-2026-12-02.pdf',
  'ez-8-steps': 'ez-8-steps-draft-2026-12-02.pdf',
  'six-fix': 'six-fix-draft-2026-12-04.pdf',
  '5e-framework': '5e-framework-draft-2026-12-04.pdf',
  'content-toolkit': 'content-toolkit-draft-2026-12-04.pdf',
  'goal-setting-workbook': 'goal-setting-workbook-2027-draft-2026-12-04.pdf',
  'social-media-reply-strategy': 'social-reply-strategy-draft-2026-12-05.pdf',
  'content-lies': null,
});
// WBR-507 (2026-12-08 evening): the seven approved files went live through the
// admin Studio "Replace book file" flow, which uploads under a new versioned key,
// reads the stored bytes back, and keeps the old file as previous_* for restore.
// Content Toolkit is held for the Option 1 rebuild (DECISIONS fe9cabb, c4d8b8c).
export const liveSwaps = Object.freeze({
  'idk-wtf-im-doing': { content_path: 'idk-wtf-im-doing/v3/idk-wtf-im-doing.pdf', sha256: '21d2a4e5999d7bcd5973c694b826f04231bb78bd518730a9e04ab2c2fecdba42', previous_content_path: 'idk-wtf-im-doing/v2/idk-wtf-im-doing.pdf', previous_sha256: 'b97efc503c3b6b6b4d186546ef7f07753a4a8d5d698b3789c856f8818aac7616' },
  'mastermind-action-document': { content_path: 'mastermind-action-document/v3/mastermind-action-document.pdf', sha256: '8d6f55917a5e5e887a6b61cff9e25ac1df2ec0c1354cce609ff5801bc109454a', previous_content_path: 'mastermind-action-document/v2/mastermind-action-guide.pdf', previous_sha256: '064ed36738723be7c8b1b602800df778dc4979d6b941db133a7dcdef34db7417' },
  'ez-8-steps': { content_path: 'ez-8-steps/v2/ez-8-steps.pdf', sha256: '84a396012d7109d5b3f284b5566d0c05c11015d4292ac63f437f947acd1ae643', previous_content_path: 'ez-8-steps/v1/the-ez-8-steps-to-start-your-company.pdf', previous_sha256: '204ebd31051f7ba17994d3f9f2016b718682a15980f5c1980f5bd607644d778f' },
  'six-fix': { content_path: 'six-fix/v2/six-fix.pdf', sha256: 'f718ef85d69d8136c2cde4fe4d40e28b3c03b9f83226f8cacc7195aaf794c138', previous_content_path: 'six-fix/v1/6-steps-to-increase-your-credit-score.pdf', previous_sha256: '04bc636987c1ff83d6a1dd6fc7a4308feb8edaee1d36d1f971572dc1bb65360b' },
  '5e-framework': { content_path: '5e-framework/v4/5e-framework.pdf', sha256: '374d4bbba378f3543f8f8aa2bddf20c0ed63949cb3a97ef9353fa622024fb08c', previous_content_path: '5e-framework/v1/the-5e-framework.pdf', previous_sha256: '7392961c0f492eaa4fe8eab517870efc19a7548cf2ec74619dc82772adf3e386' },
  'goal-setting-workbook': { content_path: 'goal-setting-workbook/v4/goal-setting-workbook-2027.pdf', sha256: '60882616ea8aebd909d0768e5014ba45b8f795c17d8c90d08fee641b1b67474b', previous_content_path: 'goal-setting-workbook/v3/Ultimate-Goal-Setting-Workbook-2027.pdf', previous_sha256: 'a50d8fe6183c5ca3751484ff9112a3c0d1bc9357125dbb5b09a00b34b85fe6c6' },
  'social-media-reply-strategy': { content_path: 'social-media-reply-strategy/v3/social-reply-strategy.pdf', sha256: '5134593ccac1929bdc3918ffd4315222118540646b66398587005b23e5194729', previous_content_path: 'social-media-reply-strategy/v2/Social-Media-Reply-Strategy.pdf', previous_sha256: 'c0b1dbf9033d9fe7c22dbff3924f87a18fc623808792da69eeabe244c7256b63' },
});
export const heldForRebuild = Object.freeze(['content-toolkit']);

// Compare a read-back catalog against the recorded live swaps. Returns one
// problem string per mismatch; an empty list means every swap is live with its
// rollback file kept and nothing held was touched.
export function verifyLiveSwaps(catalogRows) {
  const bySlug = new Map((catalogRows || []).map(r => [r.slug, r]));
  const problems = [];
  for (const [slug, want] of Object.entries(liveSwaps)) {
    const row = bySlug.get(slug);
    if (!row) { problems.push(slug + ': missing from catalog'); continue; }
    for (const key of ['content_path', 'sha256', 'previous_content_path', 'previous_sha256']) {
      if (row[key] !== want[key]) problems.push(slug + ': ' + key + ' is ' + row[key] + ', expected ' + want[key]);
    }
  }
  for (const slug of heldForRebuild) {
    const row = bySlug.get(slug);
    if (row && Object.values(liveSwaps).some(w => w.content_path === row.content_path)) problems.push(slug + ': held book points at a swapped file');
  }
  return problems;
}

export function stageManifest(draftRoot, catalog, read = file => fs.readFileSync(file)) {
  if (catalog && (!Number.isFinite(Date.parse(catalog.observedAt)) || !Array.isArray(catalog.rows) ||
      new Set(catalog.rows.map(x => x.slug)).size !== catalog.rows.length)) throw new Error('Invalid or duplicate catalog snapshot.');
  const rows = Object.entries(editions).map(([slug, filename]) => {
    const current = catalog?.rows.find(x => x.slug === slug);
    if (!filename) return { slug, status: 'leave-live', proposedStorageKey: null };
    const proposedStorageKey = `${slug}/second-edition-2026-12-04/${slug}.pdf`;
    let bytes;
    try { bytes = read(path.join(draftRoot, filename)); } catch (err) { if (err.code !== 'ENOENT') throw err; }
    if (bytes && !bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new Error(`Not a PDF: ${filename}`);
    const prior = current?.content_path && Number.isInteger(current.content_version) && current.format === 'pdf'
      ? { content_path: current.content_path, content_version: current.content_version,
        page_count: current.page_count ?? null, file_size_bytes: current.file_size_bytes ?? null,
        sha256: current.sha256 ?? null } : null;
    if (prior?.content_path === proposedStorageKey) throw new Error(`Proposed key already live: ${slug}`);
    const blocked = [
      ...(!bytes ? ['draft PDF missing'] : []),
      ...(!prior ? ['current PDF storage path and version must be read back from Studio'] : []),
    ];
    return { slug, filename, proposedStorageKey, previous: prior, status: blocked.length ? 'blocked' : 'prepared-for-review',
      sha256: bytes ? createHash('sha256').update(bytes).digest('hex') : null, bytes: bytes?.length ?? null, blocked };
  });
  return { mode: 'offline-dry-run-only', catalogObservedAt: catalog?.observedAt ?? null, rows };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [draftRoot, catalogPath, ...rest] = process.argv.slice(2);
  if (!draftRoot || draftRoot.startsWith('-') || catalogPath?.startsWith('-') || rest.length) {
    throw new Error('Usage: node scripts/stage-library-second-edition-swap.mjs <draft-directory> [readback-catalog.json]');
  }
  const catalog = catalogPath ? JSON.parse(fs.readFileSync(catalogPath, 'utf8')) : null;
  console.log(JSON.stringify(stageManifest(draftRoot, catalog), null, 2));
}
