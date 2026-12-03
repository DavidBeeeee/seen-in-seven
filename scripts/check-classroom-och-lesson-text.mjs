// WBR-499 / WBR-501: the OCH lesson-text migration matches its recorded extract,
// covers exactly the lessons the Classroom import created, and changes nothing else.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
execFileSync(process.execPath, [path.join(root, 'scripts/build-och-lesson-text.mjs'), '--check'], { stdio: 'inherit' });

const data = JSON.parse(read('docs/library/och-lesson-text-2026-12-02.json'));
const sql = read('supabase_migrations/2026-12-02-classroom-och-lesson-text.sql');
const statements = sql.split('\n').filter(line => !line.startsWith('--')).join('\n').replace(/\$och_[a-z0-9_]+\$[\s\S]*?\$och_[a-z0-9_]+\$/g, '<patch>');
const imported = read('supabase_migrations/2026-11-29-classroom-och-courses.sql');
const vadoo = read('supabase_migrations/2026-11-30-classroom-vadoo.sql');

const expected = {
  'science-based-mindset-toolkit': Array.from({ length: 10 }, (_, i) => 'smt-' + String(i + 1).padStart(2, '0')),
  '3-reasons-youve-failed': Array.from({ length: 5 }, (_, i) => '3r-' + String(i + 1).padStart(2, '0')),
};
for (const [slug, ids] of Object.entries(expected)) {
  const lessons = data.courses[slug].lessons;
  assert.deepEqual(lessons.map(l => l.id), ids, slug + ' lesson ids in order');
  for (const l of lessons) {
    assert.ok(imported.includes('"id": "' + l.id + '"') || imported.includes('"id":"' + l.id + '"'), l.id + ' exists in the Classroom import');
    assert.ok(l.body.trim().length > 0, l.id + ' has a body');
    assert.doesNotMatch(l.body, /coming soon|OnlineCourseHost sign-in/i, l.id + ' carries no placeholder');
    for (const a of l.ochAttachments || []) assert.ok(!l.body.includes(a), l.id + ' does not print an unlinked attachment label: ' + a);
    if (l.ochVadoo) assert.ok(vadoo.includes(`'${l.id}', 'https://api.vadoo.tv/landing_page?vid=${l.ochVadoo}'`), l.id + ' OCH video matches the Studio Vadoo map');
  }
}
assert.equal((sql.match(/^update public\.solution_vault_courses/gm) || []).length, 2, 'two course updates');
assert.doesNotMatch(statements, /\bstatus\s*=|price|cover_url|grant|delete from|drop |insert into/i, 'touches only lessons and updated_at');
assert.doesNotMatch(sql.replace(/^--.*$/gm, ""), /coming soon/i, "no placeholder text in the statements");
console.log('PASS check-classroom-och-lesson-text: 15 OCH lesson bodies (10 toolkit, 5 video-only mini course), ids match the import, videos match the Vadoo map, no status/price/grant change.');
