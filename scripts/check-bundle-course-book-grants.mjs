// Offline PGlite fixture. Supply the installed PGlite ESM module via
// PGLITE_MODULE. This check never connects to Studio or uses credentials.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const migrationSql = fs.readFileSync(new URL('../supabase_migrations/2026-12-04-bundle-course-book-grants.sql', import.meta.url), 'utf8');
assert.match(migrationSql, /create function public\.sync_vault_bundle_course_books\(\)/);
assert.match(migrationSql, /security invoker\s+set search_path = ''/);
assert.match(migrationSql, /revoke all on function public\.sync_vault_bundle_course_books\(\) from public, anon, authenticated;/);
assert.match(migrationSql, /after insert or update of status, expires_at, grant_kind, course_id, user_id or delete\s+on public\.solution_vault_course_grants/);
for (const pair of [
  "('content-clarity-gift-pack', '5e-framework')",
  "('content-clarity-gift-pack', 'content-toolkit')",
  "('digital-guide-bundle', 'idk-wtf-im-doing')",
  "('digital-guide-bundle', 'mastermind-action-document')",
  "('digital-guide-bundle', 'goal-setting-workbook')",
]) {
  assert.ok(migrationSql.includes(pair), `bundle migration includes ${pair}`);
}
assert.ok(!migrationSql.includes('evening-reflection-guide'), 'retired Evening Reflection Guide is excluded');

if (!process.env.PGLITE_MODULE) {
  console.log('SKIP PGlite sandbox: PGLITE_MODULE environment variable is not configured (static SQL contract verified).');
  process.exit(0);
}
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const db = new PGlite();
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create table solution_vault_courses(id int primary key, slug text unique, status text);
    create table solution_vault_books(id int primary key, slug text unique, status text);
    create table solution_vault_course_grants(id int primary key, course_id int, user_id int, grant_kind text, status text, expires_at timestamptz);
    create table solution_vault_book_grants(user_id int, book_id int, grant_kind text, source_kind text, source_ref text,
      status text, expires_at timestamptz, revoked_at timestamptz, updated_at timestamptz,
      unique(user_id, book_id, source_kind, source_ref));
    insert into solution_vault_courses values (1,'content-clarity-gift-pack','published'),(2,'digital-guide-bundle','published'),(3,'other','published');
    insert into solution_vault_books values (1,'5e-framework','published'),(2,'content-toolkit','published'),
      (3,'idk-wtf-im-doing','published'),(4,'mastermind-action-document','published'),(5,'goal-setting-workbook','published'),
      (6,'evening-reflection-guide','unpublished');
    insert into solution_vault_book_grants (user_id,book_id,grant_kind,source_kind,source_ref,status)
      values (7,1,'gift','admin','other-source','active');
  `);
  await db.exec(fs.readFileSync(new URL('../supabase_migrations/2026-12-04-bundle-course-book-grants.sql', import.meta.url), 'utf8'));
  const list = async (ref, status = 'active') => (await db.query(
    'select book_id from solution_vault_book_grants where source_ref=$1 and status=$2 order by book_id', [ref, status])).rows.map(x => x.book_id);
  await db.exec(`insert into solution_vault_course_grants values
    (11,1,7,'gift','active',null),(12,2,7,'conditional','active',now()+interval '1 day'),(13,3,7,'gift','active',null),
    (14,1,7,'conditional','active',now()-interval '1 day');`);
  assert.deepEqual(await list('bundle-course:11'), [1,2]);
  assert.deepEqual(await list('bundle-course:12'), [3,4,5]);
  assert.deepEqual(await list('bundle-course:13'), []);
  assert.deepEqual(await list('bundle-course:14'), []);
  assert.equal((await db.query(`select bool_and(bg.expires_at = cg.expires_at and bg.grant_kind = cg.grant_kind) as matched
    from solution_vault_book_grants bg cross join solution_vault_course_grants cg
    where bg.source_ref = 'bundle-course:12' and cg.id=12`)).rows[0].matched, true);
  await db.exec(`update solution_vault_course_grants set status='revoked' where id=11`);
  assert.deepEqual(await list('bundle-course:11', 'revoked'), [1,2]);
  assert.deepEqual(await list('other-source'), [1]);
  await db.exec(`update solution_vault_course_grants set status='active' where id=11`);
  assert.deepEqual(await list('bundle-course:11'), [1,2]);
  await db.exec(`update solution_vault_course_grants set course_id=3 where id=11`);
  assert.deepEqual(await list('bundle-course:11'), []);
  await db.exec(`delete from solution_vault_course_grants where id=12`);
  assert.deepEqual(await list('bundle-course:12', 'revoked'), [3,4,5]);
  assert.equal((await db.query("select has_function_privilege('authenticated','public.sync_vault_bundle_course_books()','EXECUTE') as allowed")).rows[0].allowed, false);
  console.log('Bundle grant SQL passed in local Postgres: exact mapping, independent grant preserved, expiry, revoke/reissue, unrelated and retired guides excluded.');
} finally {
  await db.close();
}
