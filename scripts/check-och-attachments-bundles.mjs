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
