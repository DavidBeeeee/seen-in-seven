// Offline only. No upload, database query, mutation or approval is performed.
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
  'social-media-reply-strategy': 'social-media-reply-strategy-draft-2026-12-05.pdf',
  'content-lies': null,
});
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
