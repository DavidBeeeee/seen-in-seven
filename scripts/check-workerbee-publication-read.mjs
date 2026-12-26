#!/usr/bin/env node
// WBR-522: static contract and offline parity checks for the fast
// workerbee_publication_read migration. Never connects to Studio and never
// uses credentials. The PGlite sandbox runs only when PGLITE_MODULE points at
// an installed PGlite ESM module, the same convention as
// scripts/check-bundle-course-book-grants.mjs.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const FAST = 'supabase_migrations/2026-12-09-workerbee-publication-read-fast.sql';
const OLD = 'supabase_migrations/2026-10-25-workerbee-publication-read.sql';

const sql = read(FAST);
const code = sql.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');
const norm = s => s.replace(/\s+/g, ' ').trim().toLowerCase();
const flat = norm(code);

// 1. Expression index on metadata->>'source', idempotent.
assert.match(flat, /create index if not exists workerbee_updates_metadata_source_idx on public\.workerbee_updates \(\(metadata->>'source'\)\);/,
  'expression index workerbee_updates_metadata_source_idx on (metadata->>source)');

// 2. Function signature, volatility, security definer, empty search_path.
assert.match(flat, /create or replace function public\.workerbee_publication_read\(p_profile text, p_server_secret text default null::text\) returns jsonb/,
  'same signature as the function it replaces');
assert.match(flat, /language plpgsql stable security definer set search_path to ''/, 'stable security definer with empty search_path');

// 3. Authorization runs first and raises 42501.
const body = flat.slice(flat.indexOf('as $$'), flat.lastIndexOf('$$;'));
const authAt = body.indexOf('if not public.workerbee_authorized(p_server_secret) then raise exception');
assert(authAt > 0, 'checks public.workerbee_authorized(p_server_secret)');
assert.match(body, /workerbee access denied' using errcode = '42501'/, 'access denied uses errcode 42501');
assert(authAt < body.indexOf('sources :='), 'authorization check runs before profile handling');
assert(authAt < body.indexOf('from public.workerbee_updates'), 'authorization check runs before any read');

// 4. Profile allow list is unchanged from the function it replaces.
const profiles = sqlText => Object.fromEntries([...norm(sqlText).matchAll(/when '([a-z-]+)' then array\[([^\]]*)\]/g)]
  .map(([, key, list]) => [key, list.split(',').map(s => s.trim().replace(/'/g, '')).sort()]));
assert.deepEqual(profiles(code), {
  'publication-health': ['runtime-health-gate'],
  'publication-grade': ['evolution-grade'],
  'publication-reports': ['daily-report', 'runtime-health-gate', 'this-week'],
}, 'profile allow list');
assert.deepEqual(profiles(code), profiles(read(OLD)), 'profile allow list matches 2026-10-25 version');
assert.match(body, /else null end; if sources is null then raise exception 'unknown publication profile' using errcode = '22023'/,
  'unknown profile raises 22023');

// 5. No recursion into the heavy readers.
assert(!/workerbee_read\s*\(/.test(flat), 'never calls workerbee_read');
assert(!/workerbee_bootstrap\s*\(/.test(flat), 'never calls workerbee_bootstrap');
assert(!/workerbee_(sections|tasks|journal|clients|events|products|change_history|read_state)\b/.test(flat),
  'touches no private table other than updates and task notes');

// 6. Row window, notes and order match workerbee_bootstrap.
const bootstrapFiles = fs.readdirSync(path.join(root, 'supabase_migrations'))
  .filter(name => /function public\.workerbee_bootstrap\(/.test(read('supabase_migrations/' + name)));
const bootstrapUpdates = bootstrapFiles.map(name => {
  const text = norm(read('supabase_migrations/' + name));
  const start = text.lastIndexOf("'updates', coalesce(");
  return start < 0 ? '' : text.slice(start, text.indexOf("'journal'", start));
});
const latestBootstrap = bootstrapUpdates[bootstrapUpdates.length - 1];
const WINDOW = "coalesce(nullif(metadata->>'completed_at', '')::timestamptz, updated_at) >= now() - interval '90 days'";
const DEFERRED_WINDOW = "(u.status <> 'deferred' or u.updated_at >= now() - interval '14 days')";
assert(latestBootstrap.includes("where status = 'active' union select * from public.workerbee_updates where status <> 'active' and " + WINDOW),
  'committed workerbee_bootstrap files use the active-or-90-day window');
assert(body.includes("where (u.metadata->>'source') = any(sources)"), 'filters by indexed metadata->>source expression');
assert(body.includes("u.status = 'active' or (u.status <> 'active' and " + WINDOW.replace(/metadata/, 'u.metadata').replace(/updated_at\)/, 'u.updated_at)') + " and " + DEFERRED_WINDOW + ')'),
  'same active-or-90-day-and-14-day-deferred row window as live workerbee_bootstrap');
assert(body.includes("jsonb_build_object('notes', coalesce(( select jsonb_agg(to_jsonb(n) order by n.created_at) from public.workerbee_task_notes n where n.update_id = u.id ), '[]'::jsonb))"),
  'attaches notes ordered by created_at, empty array when none');
assert(body.includes('order by u.created_at desc'), 'updates ordered newest first');
assert.match(body, /'_partialupdates', true, 'generatedat', to_jsonb\(now\(\)\), 'updates', coalesce\(/, 'response shape unchanged');
assert(body.includes("), '[]'::jsonb) );"), 'updates defaults to an empty array');

// 7. Grants.
assert.match(flat, /revoke all on function public\.workerbee_publication_read\(text, text\) from public;/, 'revokes from public');
assert.match(flat, /grant execute on function public\.workerbee_publication_read\(text, text\) to anon, authenticated;/, 'grants anon and authenticated');
assert(!/\bdrop\b|\bdelete\b|\btruncate\b|\bupdate public\.|\binsert into\b/.test(flat), 'additive only: no drop, delete, truncate, update or insert');
assert(!sql.includes('\u2014'), 'no em dashes');

// 8. Behaviour model: the window predicate agrees with bootstrap union semantics.
{
  const now = Date.parse('2026-12-09T15:00:00Z');
  const day = 86400000;
  const inWindow = row => {
    const done = row.metadata.completed_at ? Date.parse(row.metadata.completed_at) : Date.parse(row.updated_at);
    const deferredOk = row.status !== 'deferred' || Date.parse(row.updated_at) >= now - 14 * day;
    return done >= now - 90 * day && deferredOk;
  };
  const bootstrapRows = rows => [...rows.filter(r => r.status === 'active'), ...rows.filter(r => r.status !== 'active' && inWindow(r))];
  const fastRows = (rows, sources) => rows.filter(r => sources.includes(r.metadata.source) && (r.status === 'active' || (r.status !== 'active' && inWindow(r))));
  const iso = ago => new Date(now - ago * day).toISOString();
  const rows = [
    { id: 1, status: 'active', updated_at: iso(400), metadata: { source: 'daily-report' } },
    { id: 2, status: 'completed', updated_at: iso(10), metadata: { source: 'daily-report' } },
    { id: 3, status: 'completed', updated_at: iso(120), metadata: { source: 'daily-report' } },
    { id: 4, status: 'completed', updated_at: iso(1), metadata: { source: 'this-week', completed_at: iso(95) } },
    { id: 5, status: 'deferred', updated_at: iso(10), metadata: { source: 'runtime-health-gate', completed_at: '' } },
    { id: 6, status: 'deferred', updated_at: iso(30), metadata: { source: 'runtime-health-gate', completed_at: '' } },
    { id: 7, status: 'active', updated_at: iso(1), metadata: { source: 'evolution-grade' } },
    { id: 8, status: 'active', updated_at: iso(1), metadata: {} },
  ];
  for (const sources of [['runtime-health-gate'], ['evolution-grade'], ['daily-report', 'runtime-health-gate', 'this-week']]) {
    const expected = bootstrapRows(rows).filter(r => sources.includes(r.metadata.source)).map(r => r.id).sort();
    assert.deepEqual(fastRows(rows, sources).map(r => r.id).sort(), expected, `model parity for ${sources.join(',')}`);
  }
  assert.deepEqual(fastRows(rows, ['daily-report', 'runtime-health-gate', 'this-week']).map(r => r.id).sort(), [1, 2, 5]);
}

if (!process.env.PGLITE_MODULE) {
  console.log('SKIP PGlite sandbox: PGLITE_MODULE environment variable is not configured (static SQL contract and model parity verified).');
  console.log('WorkerBee publication read checks passed.');
  process.exit(0);
}

// 9. PGlite parity: old path (via workerbee_read -> workerbee_bootstrap) versus the fast path.
const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href);
const db = new PGlite();
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table public.workerbee_updates (id uuid primary key default gen_random_uuid(), kind text not null default 'summary',
      title text not null default 't', body text not null default '', status text not null default 'active', action_id text,
      due_at timestamptz, metadata jsonb not null default '{}'::jsonb, created_at timestamptz not null default now(),
      updated_at timestamptz not null default now());
    create table public.workerbee_task_notes (id uuid primary key default gen_random_uuid(), task_id uuid, update_id uuid,
      author text, body text, acknowledged_at timestamptz, created_at timestamptz not null default now());
    create function public.workerbee_authorized(p text) returns boolean language sql stable as $$ select p = 'ok' $$;
    create function public.workerbee_read(p_profile text, p_server_secret text default null) returns jsonb language plpgsql
    set search_path = '' as $f$ begin
      if not public.workerbee_authorized(p_server_secret) then raise exception 'WorkerBee access denied' using errcode = '42501'; end if;
      return jsonb_build_object('generatedAt', to_jsonb(now()), 'updates', coalesce((select jsonb_agg(to_jsonb(u) || jsonb_build_object('notes', coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at) from public.workerbee_task_notes n where n.update_id = u.id), '[]'::jsonb)) order by u.created_at desc) from (select * from public.workerbee_updates where status = 'active' union select * from public.workerbee_updates where status <> 'active' and coalesce(nullif(metadata->>'completed_at', '')::timestamptz, updated_at) >= now() - interval '90 days' and (status <> 'deferred' or updated_at >= now() - interval '14 days')) u), '[]'::jsonb));
    end $f$;
    insert into public.workerbee_updates (status, metadata, created_at, updated_at) values
      ('active', '{"source":"daily-report"}', now() - interval '400 days', now() - interval '400 days'),
      ('completed', '{"source":"daily-report"}', now() - interval '10 days', now() - interval '10 days'),
      ('completed', '{"source":"daily-report"}', now() - interval '120 days', now() - interval '120 days'),
      ('completed', '{"source":"this-week","completed_at":"2026-01-01T00:00:00Z"}', now() - interval '1 day', now() - interval '1 day'),
      -- Keep created_at unique for ordered parity; updated_at still exercises the same deferred window.
      ('deferred', '{"source":"runtime-health-gate","completed_at":""}', now() - interval '10 days 1 second', now() - interval '10 days'),
      ('deferred', '{"source":"runtime-health-gate","completed_at":""}', now() - interval '30 days', now() - interval '30 days'),
      ('active', '{"source":"evolution-grade"}', now() - interval '2 days', now() - interval '2 days'),
      ('active', '{}', now(), now());
    insert into public.workerbee_task_notes (update_id, author, body, created_at)
      select id, 'david', 'second', now() from public.workerbee_updates where metadata->>'source' = 'daily-report' and status = 'active';
    insert into public.workerbee_task_notes (update_id, author, body, created_at)
      select id, 'david', 'first', now() - interval '1 hour' from public.workerbee_updates where metadata->>'source' = 'daily-report' and status = 'active';
  `);
  await db.exec(read(OLD).replaceAll('public.workerbee_publication_read', 'public.old_publication_read').replace(/notify pgrst.*$/m, ''));
  await db.exec(sql.replace(/notify pgrst.*$/m, ''));
  const idx = await db.query(`select indexdef from pg_indexes where indexname = 'workerbee_updates_metadata_source_idx'`);
  assert.equal(idx.rows.length, 1, 'index created');
  for (const profile of ['publication-health', 'publication-grade', 'publication-reports']) {
    const oldRes = (await db.query('select public.old_publication_read($1, $2) as r', [profile, 'ok'])).rows[0].r;
    const fastRes = (await db.query('select public.workerbee_publication_read($1, $2) as r', [profile, 'ok'])).rows[0].r;
    assert.equal(fastRes._partialUpdates, true);
    assert.deepEqual(fastRes.updates, oldRes.updates, `PGlite parity for ${profile}`);
  }
  await assert.rejects(db.query('select public.workerbee_publication_read($1, $2)', ['publication-health', 'nope']), /access denied/);
  await assert.rejects(db.query('select public.workerbee_publication_read($1, $2)', ['full', 'ok']), /Unknown publication profile/);
  console.log('PGlite sandbox parity passed.');
} finally {
  await db.close();
}
console.log('WorkerBee publication read checks passed.');
