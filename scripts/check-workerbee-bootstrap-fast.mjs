#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const read = name => readFileSync(new URL('../supabase_migrations/' + name, import.meta.url), 'utf8');
const sql = read('2026-12-10-workerbee-bootstrap-fast.sql');
const code = sql.replace(/^--.*$/gm, '').replace(/\s+/g, ' ').trim().toLowerCase();
assert.match(code, /create index if not exists workerbee_updates_created_at_desc_idx on public\.workerbee_updates \(created_at desc\)/);
assert.match(code, /function public\.workerbee_bootstrap\s*\(p_server_secret text default null::text\) returns jsonb language plpgsql stable security definer set search_path to ''/);
assert.match(code, /if not public\.workerbee_authorized\(p_server_secret\) then raise exception 'workerbee access denied' using errcode = '42501'/);
assert(code.indexOf('workerbee_authorized') < code.indexOf('with task_notes'));
assert.doesNotMatch(code, /\bunion\b/);
assert.match(code, /with task_notes as \( select n.task_id, jsonb_agg\(to_jsonb\(n\) order by n.created_at\) as notes from public.workerbee_task_notes n where n.task_id is not null group by n.task_id \), update_notes as/);
assert.match(code, /group by n.update_id \) select jsonb_build_object/);
assert.match(code, /left join task_notes n on n.task_id = t.id/);
assert.match(code, /left join update_notes n on n.update_id = u.id/);
assert.match(code, /where u.status = 'active' or \(u.status <> 'active' and coalesce\(nullif\(u.metadata->>'completed_at', ''\)::timestamptz, u.updated_at\) >= now\(\) - interval '90 days' and \(u.status <> 'deferred' or u.updated_at >= now\(\) - interval '14 days'\)\)/);
assert.match(code, /revoke all on function public\.workerbee_bootstrap\s*\(text\) from public, anon, authenticated/);
assert.match(code, /grant execute on function public\.workerbee_bootstrap\s*\(text\) to anon, authenticated/);
const keys = ['sections', 'tasks', 'updates', 'journal', 'clients', 'events', 'products', 'changes', 'readState', 'generatedAt'];
assert.deepEqual([...sql.matchAll(/^\s{4}'(\w+)', (?:coalesce|\(select)/gm)].map(m => m[1]), keys.slice(0, -1));
assert.match(sql, /'generatedAt', to_jsonb\(now\(\)\)/);
assert.match(code, /limit 60/);
assert.match(code, /limit 100/);
assert.match(code, /to_jsonb\(h\) - 'before_state' - 'after_state'/);

if (!process.env.PGLITE_MODULE) {
  console.log('Bootstrap SQL static contract passed; PGlite parity skipped (module not configured).');
} else {
  const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE).href);
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role outsider;
      create schema auth;
      create function auth.uid() returns uuid stable language sql as 'select nullif(current_setting(''fixture.uid'', true), '''')::uuid';
      create function public.workerbee_authorized(secret text) returns boolean stable language sql as
        'select coalesce(secret = ''offline-fixture'', false) or auth.uid() is not null';
      create table public.workerbee_sections (id int, sort_order int, created_at timestamptz default now(), archived_at timestamptz);
      create table public.workerbee_tasks (id int, sort_order int, created_at timestamptz default now(), deleted_at timestamptz);
      create table public.workerbee_updates (id int primary key, status text, metadata jsonb default '{}', updated_at timestamptz, created_at timestamptz);
      create table public.workerbee_task_notes (id int, task_id int, update_id int, created_at timestamptz, body text);
      create table public.workerbee_journal (id int, entry_date date, created_at timestamptz default now());
      create table public.workerbee_clients (id int, archived_at timestamptz, display_order int, name text);
      create table public.workerbee_client_notes (id int, client_id int, created_at timestamptz default now());
      create table public.workerbee_client_changes (id int, client_id int, created_at timestamptz default now());
      create table public.workerbee_events (id int, starts_at timestamptz, title text, archived_at timestamptz);
      create table public.workerbee_products (id int, priority text, name text, archived_at timestamptz);
      create table public.workerbee_change_history (id int, before_state jsonb, after_state jsonb);
      create table public.workerbee_read_state (viewer_id uuid, seen_at timestamptz default now());
      insert into public.workerbee_sections(id,sort_order,archived_at) values (1,2,null),(2,1,now());
      insert into public.workerbee_tasks(id,sort_order,deleted_at) values (1,2,null),(2,1,null),(3,3,now());
      insert into public.workerbee_updates values
        (1,'active','{}',now()-interval '400 days', now()-interval '10 days'),
        (2,'deferred','{}',now()-interval '13 days', now()-interval '9 days'),
        (3,'deferred','{}',now()-interval '15 days', now()-interval '8 days'),
        (4,'completed','{}',now()-interval '91 days', now()-interval '7 days'),
        (5,'completed','{"completed_at":""}',now()-interval '89 days', now()-interval '6 days'),
        (6,'completed',jsonb_build_object('completed_at',now()-interval '91 days'),now(), now()-interval '5 days'),
        (7,'completed',jsonb_build_object('completed_at',now()-interval '1 days'),now()-interval '100 days', now()-interval '4 days'),
        (8,null,'{}',now(),now());
      insert into public.workerbee_task_notes values
        (1,1,null,now()-interval '1 minute','task later'),(2,1,null,now()-interval '2 minutes','task earlier'),
        (3,null,1,now()-interval '1 minute','update later'),(4,null,1,now()-interval '2 minutes','update earlier'),
        (5,3,null,now(),'hidden');
      insert into public.workerbee_journal(id,entry_date) select i,current_date-i from generate_series(1,65) i;
      insert into public.workerbee_clients values (1,null,1,'Example'),(2,now(),null,'Archive');
      insert into public.workerbee_client_notes(id,client_id) values (1,1);
      insert into public.workerbee_client_changes(id,client_id) values (1,1);
      insert into public.workerbee_events values (1,now(),'Current',null),(2,null,'Hidden',now());
      insert into public.workerbee_products values (1,'high','Current',null),(2,'low','Hidden',now());
      insert into public.workerbee_change_history select i,'{"private":1}','{"title":"fixture","status":"active","private":1}' from generate_series(1,105) i;
      insert into public.workerbee_read_state(viewer_id) values ('7d132c66-d23d-45a0-ad92-2d82820d2810');
    `);
    // Use the source-shaped predecessor, with both production differences read
    // back on December 10 (deferred retention and reduced history snapshots).
    let baseline = read('2026-09-24-workerbee-client-plan-continuity.sql')
      .match(/create or replace function public\.workerbee_bootstrap\([\s\S]*?\$\$;/i)?.[0];
    assert(baseline, 'fixture must load the previous bootstrap definition');
    baseline = baseline.replace(">= now() - interval '90 days') u", ">= now() - interval '90 days' and (status <> 'deferred' or updated_at >= now() - interval '14 days')) u")
      .replace("jsonb_agg(to_jsonb(h) order by h.id desc)", "jsonb_agg((to_jsonb(h) - 'before_state' - 'after_state') || jsonb_build_object('after_state', jsonb_build_object('title', h.after_state->'title', 'status', h.after_state->'status')) order by h.id desc)");
    await db.exec(baseline);
    await db.exec("set fixture.uid = '7d132c66-d23d-45a0-ad92-2d82820d2810'");
    const fetchReport = async () => (await db.query("select public.workerbee_bootstrap('offline-fixture') as r")).rows[0].r;
    const before = await fetchReport();
    await db.exec(sql);
    const after = await fetchReport();
    const omitClock = ({ generatedAt, ...r }) => r;
    assert.deepEqual(omitClock(after), omitClock(before));
    assert.deepEqual(Object.keys(after).sort(), [...keys].sort());
    assert.deepEqual(after.updates.map(r => r.id), [7, 5, 2, 1]);
    assert.deepEqual(after.tasks.find(t => t.id === 1).notes.map(r => r.id), [2, 1]);
    assert.deepEqual(after.updates.find(t => t.id === 1).notes.map(r => r.id), [4, 3]);
    assert.equal(after.journal.length, 60);
    assert.equal(after.changes.length, 100);
    assert.deepEqual(after.changes[0].after_state, { title: 'fixture', status: 'active' });
    assert(!('before_state' in after.changes[0]));
    await db.exec("reset fixture.uid; set role anon");
    await assert.rejects(db.query('select public.workerbee_bootstrap()'), e => e.code === '42501');
    const server = await fetchReport();
    assert.equal(server.readState, null);
    await db.exec("reset role; set role authenticated; set fixture.uid = '7d132c66-d23d-45a0-ad92-2d82820d2810'");
    assert.equal((await db.query('select public.workerbee_bootstrap() as r')).rows[0].r.readState.viewer_id, after.readState.viewer_id);
    await db.exec('reset role; set role outsider');
    await assert.rejects(db.query("select public.workerbee_bootstrap('offline-fixture')"), e => e.code === '42501');
    console.log('Bootstrap migration: static contract plus PGlite full JSON parity, note order, history limits, privacy projection, auth and ACL passed.');
  } finally { await db.close(); }
}
