// WBR-499: guard the 2026-12-03 OCH attachments + bundle courses migration.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const sql = fs.readFileSync(new URL('../supabase_migrations/2026-12-03-och-attachments-and-bundles.sql', import.meta.url), 'utf8');
const code = sql.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
const slugs = [...code.matchAll(/where c\.slug = '([^']+)'/g)].map(m => m[1]);
assert.deepEqual(slugs, ['science-based-mindset-toolkit', 'content-clarity-gift-pack', 'digital-guide-bundle'], 'touches exactly the three courses');
assert.ok(!/\b(status|price|cover_url|sort_order)\s*=/.test(code), 'no status, price, cover or sort change');
assert.ok(!/course_grants|book_grants|insert into|delete from/i.test(code), 'no grant, insert or delete');
const patches = [...code.matchAll(/\('([a-z0-9-]+)', \$(\w+)\$(\{.*?\})\$\2\$::jsonb\)/g)];
assert.equal(patches.length, 9, 'nine lesson patches');
for (const [, id, , json] of patches) {
  const p = JSON.parse(json);
  for (const r of p.resources || []) {
    assert.ok(/^https:\/\//.test(r.url), id + ' resource is https');
    assert.ok(!/token=|designrr\.page|traumatest/i.test(r.url), id + ' carries no tokenized or unreachable link');
  }
  assert.ok(!/—/.test(json), id + ' has no em dash');
}
const ids = patches.map(p => p[1]);
assert.ok(!ids.includes('smt-08'), 'unreachable traumatest attachments are not linked');
assert.ok(!(JSON.parse(patches.find(p => p[1] === 'dgb-02')[3]).resources), 'retired Evening Reflection Guide is not linked');
console.log('PASS check-och-attachments-bundles: 3 toolkit attachments, 2+4 bundle lessons, no status/grant change, no tokens, no em dashes.');

// WBR-501 (2026-12-08): David dropped dgb-02 from the Digital Guide Bundle (ee0163d).
const cleanup = fs.readFileSync(new URL('../supabase_migrations/2026-12-08-classroom-lesson5-and-bundle-cleanup.sql', import.meta.url), 'utf8');
const cleanupCode = cleanup.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
const dgbBlock = cleanupCode.slice(cleanupCode.indexOf("where elem->>'id' <> 'dgb-02'") - 400);
assert.match(dgbBlock, /where elem->>'id' <> 'dgb-02'/, 'cleanup filters out dgb-02');
assert.match(dgbBlock, /where c\.slug = 'digital-guide-bundle'/, 'dgb-02 filter is scoped to digital-guide-bundle');
assert.match(dgbBlock, /and exists \(select 1 from jsonb_array_elements\(c\.lessons\) as e where e->>'id' = 'dgb-02'\)/, 'dgb-02 removal is idempotent');
assert.match(dgbBlock, /description = 'Three digital guides: [^']*'/, 'bundle description names three guides');
assert.ok(!/Evening Reflection/i.test(dgbBlock), 'bundle description no longer names the Evening Reflection Guide');
assert.ok(!/delete from|insert into|course_grants|book_grants|course_progress|\bstatus\s*=/i.test(cleanupCode), 'cleanup deletes no rows and changes no grant, progress or status');
// Simulate the filter on the 2026-12-03 bundle lessons: three clean lessons remain, each linked to the Book Shelf.
const bundleLessons = patches.filter(p => p[1].startsWith('dgb-')).map(p => ({ id: p[1], ...JSON.parse(p[3]) }));
const remaining = bundleLessons.filter(l => l.id !== 'dgb-02');
assert.deepEqual(remaining.map(l => l.id), ['dgb-01', 'dgb-03', 'dgb-04'], 'Digital Guide Bundle keeps three lessons');
for (const l of remaining) {
  assert.ok((l.resources || []).length === 1 && /^https:\/\/studio\.coloradomastermind\.com\/vault\?book=[a-z0-9-]+$/.test(l.resources[0].url), l.id + ' opens on the Book Shelf');
}
assert.ok(!/—/.test(cleanup), 'cleanup migration has no em dash');
console.log('PASS WBR-501 bundle cleanup: dgb-02 dropped, 3 Book Shelf lessons remain, no grant or status change.');

