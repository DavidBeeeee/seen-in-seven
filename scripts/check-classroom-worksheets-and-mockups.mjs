// WBR-499: the three mirrored Mindset Toolkit worksheets, the lesson migration that points at them,
// and the proposed three-book Digital Guide Bundle cover.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url));
const sha256 = data => createHash('sha256').update(data).digest('hex');
const DIR = 'assets/courses/science-based-mindset-toolkit';
const LIVE = 'https://studio.coloradomastermind.com/';
const sql = read('supabase_migrations/2026-12-19-classroom-worksheets-and-typo-polish.sql')
  .toString().replace(/^\s*--.*$/gm, '');

// 1. Worksheets are the exact files the lessons already use, complete and readable.
const worksheets = [
  ['smt-04', 'greater-than-less-than-workbook.pdf', 153469, 6, '057b8d21779ee82f8d949e7cd59c13f78f73bb949189f83e9e7ebf2a71d9b41f'],
  ['smt-05', 'ego-states-worksheet.pdf', 211634, 8, '5f3bed83e6054ebb996705a4f49ca6345b23d3c38a8742d5477d94f1935278d7'],
  ['smt-07', 'family-dynamics-and-influence-exercise.pdf', 236502, 8, '72bc7094e9415483b24216750d72429b202bc771c1c00225c4b5707361597bf6'],
];
for (const [lesson, file, bytes, pages, digest] of worksheets) {
  const pdf = read(`${DIR}/${file}`);
  const text = pdf.toString('latin1');
  assert.ok(text.startsWith('%PDF-'), `${file} starts with a PDF header`);
  assert.ok(text.slice(-1024).includes('%%EOF'), `${file} is not cut off`);
  assert.equal(pdf.length, bytes, `${file} byte size`);
  assert.equal((text.match(/\/Type\s*\/Page(?![A-Za-z])/g) || []).length, pages, `${file} page count`);
  assert.equal(sha256(pdf), digest, `${file} matches the original`);
  assert.ok(sql.includes(`'${lesson}', array['resources', '0', 'url']`), `${lesson} link is repointed`);
  assert.ok(sql.includes(`'${LIVE}${DIR}/${file}'`), `${lesson} links to the committed file`);
  console.log(`PASS ${lesson} ${file} (${pages} pages)`);
}
// .vercelignore drops *.pdf, which would leave every one of these links answering 404.
const ignore = read('.vercelignore').toString().split('\n').map(line => line.trim());
assert.ok(ignore.indexOf('!assets/courses/**/*.pdf') > ignore.indexOf('*.pdf'), 'Course PDFs are deployed');
console.log('PASS course PDFs are exempt from the deploy ignore list');

// 2. The migration edits only the seven audited lessons of two courses, and publishes nothing.
const rows = [...sql.matchAll(/^\s*\('([a-z-]+)', '([a-z]+-\d+)', array\[/gm)].map(([, slug, id]) => `${slug}/${id}`);
assert.deepEqual([...new Set(rows)].sort(), [
  'digital-guide-bundle/dgb-01', 'digital-guide-bundle/dgb-03',
  ...['02', '04', '05', '07', '08'].map(n => `science-based-mindset-toolkit/smt-${n}`),
]);
assert.ok(!/\bpublished\b/i.test(sql), 'Nothing is published');
assert.ok(!/\b(insert|delete|drop|alter|truncate|grant)\b/i.test(sql), 'Only an update');
assert.equal((sql.match(/\bupdate\s+public\./gi) || []).length, 1, 'One update statement');
assert.match(sql, /set lessons = r\.lessons, updated_at = now\(\)\s+from rebuilt as r\s+where c\.slug = r\.slug\s+and c\.status = 'unpublished'\s+and c\.lessons is distinct from r\.lessons;\s*$/);
assert.ok(!/'smt-08', array\['resources'/.test(sql), 'smt-08 attachment stays untouched');
for (const fixed of ['medical regimen, lifestyle', 'This might be the best tool', "And it''s okay!", 'Mastermind Action Document']) {
  assert.ok(sql.includes(fixed), `Copy fix: ${fixed}`);
}
console.log('PASS migration touches seven lessons and keeps every course unpublished');

// 3. The cover is a proposal; David accepted it on 2026-12-20 and the course cover is made from it.
const png = read('assets/covers/proposals/course-digital-guide-bundle-3books.png');
assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a', 'PNG header');
assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1600, 900]);
assert.equal(sha256(read('assets/covers/courses/digital-guide-bundle.webp')),
  'fa20a1cb137971db399be3ba0dd723d59815713f2f027b48d43b8ea4f76cebc5', 'Bundle cover is the accepted three-book art');
console.log('PASS three-book cover proposal 1600x900, accepted art is the course cover');
