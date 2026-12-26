// WBR-499, 2026-12-25. The post-reset Classroom publish: four approved courses
// and the archived PTSI worksheet on smt-08. Static checks always run; set
// PGLITE_MODULE to an installed PGlite ESM entry to execute the SQL for real.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const sql = fs.readFileSync(new URL('../supabase_migrations/2026-12-27-classroom-publish-four-courses.sql', import.meta.url), 'utf8');
const code = sql.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');
const PTSI_URL = 'https://web.archive.org/web/20210509203706id_/https://traumatest.com/Original-Post-Tramatic-Stress-Index-PTSI-Test-by-Patrick-Carnes.pdf';
const PTSI_TITLE = 'Post Traumatic Stress Index (PTSI) by Patrick J. Carnes, Ph.D. & David L. Delmonico, M.Ed. (Archived PDF)';
const FOUR = ['3-reasons-youve-failed', 'content-clarity-gift-pack', 'digital-guide-bundle', 'science-based-mindset-toolkit'];

test('the migration is zero-DROP, transactional and names only the four approved courses', () => {
  assert.doesNotMatch(code, /\bdrop\b/i);
  assert.doesNotMatch(code, /\b(delete|truncate|alter)\b/i);
  assert.match(code, /^begin;/m);
  assert.match(code, /^commit;/m);
  assert(code.includes(`'${PTSI_URL}'`), 'the verified archive URL, exactly');
  assert(code.includes(`'${PTSI_TITLE}'`), 'the full author credit, exactly');
  const publish = code.slice(code.indexOf("set status = 'published'"));
  const slugs = [...publish.slice(0, publish.indexOf(';')).matchAll(/'([a-z0-9-]+)'/g)].map(m => m[1]).filter(s => !['published', 'retired'].includes(s));
  assert.deepEqual([...new Set(slugs)].sort(), FOUR);
  assert.match(publish, /status not in \('published', 'retired'\)/);
  for (const banned of ['price', 'cover', 'grant', 'video_url', 'sort_order']) assert(!new RegExp(`set[^;]*\\b${banned}\\b`, 'i').test(code), `${banned} is never set`);
});

const pgliteModule = process.env.PGLITE_MODULE;
test('executed twice in Postgres: four published, smt-08 keeps every key and gains one worksheet', { skip: pgliteModule ? false : 'set PGLITE_MODULE to execute the SQL (static checks above still ran)' }, async () => {
  const { PGlite } = await import(pathToFileURL(pgliteModule));
  const db = new PGlite();
  await db.exec(`
    create table public.solution_vault_courses (
      id uuid primary key default gen_random_uuid(),
      slug text unique not null,
      status text not null default 'draft' check (status in ('draft', 'published', 'unpublished', 'retired')),
      price_cents integer, cover_url text, sort_order integer,
      lessons jsonb not null default '[]'::jsonb,
      updated_at timestamptz not null default now()
    );`);
  const smt = [
    { id: 'smt-07', module: 'Module 04', title: 'Family', format: 'text', body: 'b7', resources: [{ title: 'Family Dynamics Exercise (PDF)', url: 'https://studio.example/fam.pdf' }] },
    { id: 'smt-08', module: 'Module 05', title: 'Science Based Tools', format: 'text', body: 'This might be the best tool', video_url: 'https://api.vadoo.tv/x', duration: '5:54', text_source: 'och' },
    { id: 'smt-09', module: 'Module 06', title: 'Money', format: 'text', body: 'b9' }
  ];
  const insert = (slug, status, lessons = []) => db.query('insert into public.solution_vault_courses (slug, status, price_cents, cover_url, sort_order, lessons) values ($1, $2, 900, $3, 4, $4::jsonb)', [slug, status, 'cover-' + slug, JSON.stringify(lessons)]);
  for (const slug of FOUR) await insert(slug, 'unpublished', slug === 'science-based-mindset-toolkit' ? smt : [{ id: slug + '-01', body: 'x' }]);
  await insert('vip-vault-sample', 'unpublished', [{ id: 'smt-08', body: 'same id in another course' }]);
  await insert('old-retired', 'retired');
  const before = (await db.query('select slug, price_cents, cover_url, sort_order from public.solution_vault_courses order by slug')).rows;

  await db.exec(sql);
  const once = (await db.query('select slug, status, lessons from public.solution_vault_courses order by slug')).rows;
  await db.exec(sql);
  const twice = (await db.query('select slug, status, lessons from public.solution_vault_courses order by slug')).rows;
  assert.deepEqual(twice, once, 'a second run changes nothing');

  const by = Object.fromEntries(once.map(row => [row.slug, row]));
  for (const slug of FOUR) assert.equal(by[slug].status, 'published', slug);
  assert.equal(by['vip-vault-sample'].status, 'unpublished', 'no other course is published');
  assert.equal(by['old-retired'].status, 'retired', 'a retired course stays retired');
  assert.deepEqual(by['vip-vault-sample'].lessons, [{ id: 'smt-08', body: 'same id in another course' }], 'another course with an smt-08 id is untouched');

  const lessons = by['science-based-mindset-toolkit'].lessons;
  assert.deepEqual(lessons.map(l => l.id), ['smt-07', 'smt-08', 'smt-09'], 'lesson order kept');
  assert.deepEqual(lessons[0], smt[0]);
  assert.deepEqual(lessons[2], smt[2]);
  const { resources, ...rest } = lessons[1];
  assert.deepEqual(rest, smt[1], 'every existing smt-08 key preserved exactly');
  assert.deepEqual(resources, [{ title: PTSI_TITLE, url: PTSI_URL }]);

  const after = (await db.query('select slug, price_cents, cover_url, sort_order from public.solution_vault_courses order by slug')).rows;
  assert.deepEqual(after, before, 'price, cover and sort order untouched');

  // smt-08 that already has a resource keeps it and gains the worksheet after it, once.
  await db.query("update public.solution_vault_courses set lessons = jsonb_set(lessons, '{1,resources}', '[{\"title\":\"Existing\",\"url\":\"https://x.example/a.pdf\"}]'::jsonb) where slug = 'science-based-mindset-toolkit'");
  await db.exec(sql);
  await db.exec(sql);
  const kept = (await db.query("select lessons->1->'resources' as r from public.solution_vault_courses where slug = 'science-based-mindset-toolkit'")).rows[0].r;
  assert.deepEqual(kept, [{ title: 'Existing', url: 'https://x.example/a.pdf' }, { title: PTSI_TITLE, url: PTSI_URL }]);
  await db.close();
});
