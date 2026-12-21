import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const covers = [
  ['3-reasons-youve-failed', 563, 374, '48fffe385205f92fbed18a860f20c39bbd1991ac9c8b7fe84b2e011680f40c22'],
  ['science-based-mindset-toolkit', 563, 317, '486258b01637279cfca464d1086a77cf861acc8b2ef3415d13342a8e66ff8bb4'],
  ['content-clarity-gift-pack', 1200, 1200, '058de2f8077e9cf5293a72491775083ccbfcf043e458493548f0c37f80752960'],
  // Three-book cover David accepted on /todo, 2026-12-20. It replaced the four-book original.
  ['digital-guide-bundle', 1200, 675, 'fa20a1cb137971db399be3ba0dd723d59815713f2f027b48d43b8ea4f76cebc5'],
];
const read = path => readFileSync(new URL(path, import.meta.url));
const sql = read('../supabase_migrations/2026-12-17-unpublished-course-covers.sql').toString();
const update = sql.replace(/^--.*$/gm, '').trim();
const statement = /^update public\.solution_vault_courses as c\s+set cover_url = art\.replacement\s+from \(values\s+([\s\S]+)\s+\) as art\(slug, legacy, replacement\)\s+where c\.slug = art\.slug\s+and c\.status = 'unpublished'\s+and c\.cover_url = art\.legacy;$/;
const parsed = update.match(statement);
assert.ok(parsed, 'Only replace matching unpublished legacy course cover URLs');
const mappings = [...parsed[1].matchAll(/\('([^']+)', '([^']+)', '([^']+)'\)/g)];
assert.equal(mappings.length, covers.length);
for (const [slug, width, height, digest] of covers) {
  const matches = mappings.filter(([, id]) => id === slug);
  assert.equal(matches.length, 1, slug);
  const [[, , legacy, replacement]] = matches;
  assert.match(legacy, /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/onlinecoursehost-prod/);
  assert.equal(replacement, `/assets/covers/courses/${slug}.webp`);
  const image = read(`..${replacement}`);
  assert.equal(createHash('sha256').update(image).digest('hex'), digest, slug);
  assert.equal(image.toString('ascii', 0, 4), 'RIFF');
  assert.equal(image.toString('ascii', 8, 12), 'WEBP');
  const kind = image.toString('ascii', 12, 16);
  let size;
  if (kind === 'VP8X') size = [1 + image.readUIntLE(24, 3), 1 + image.readUIntLE(27, 3)];
  else if (kind === 'VP8 ') size = [image.readUInt16LE(26) & 0x3fff, image.readUInt16LE(28) & 0x3fff];
  else if (kind === 'VP8L') {
    const bits = image.readUInt32LE(21);
    size = [1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff)];
  }
  assert.deepEqual(size, [width, height], slug);
  console.log(`PASS ${slug} cover WebP ${width}×${height}`);
}
