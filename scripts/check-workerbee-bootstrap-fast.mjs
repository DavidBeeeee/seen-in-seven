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

// WBR-529, 2026-12-16: the read returns a trimmed copy of old report and plan
// snapshots. Everything outside the updates list must still be the function
// production ran before it, so this compares against the file it replaced.
{
  const flat = text => text.replace(/--.*$/gm, '').replace(/\s+/g, ' ').trim();
  const bodies = text => [...text.matchAll(/as \$function\$([\s\S]*?)\$function\$|as \$\$([\s\S]*?)\$\$/gi)].map(m => flat(m[1] ?? m[2]));
  const once = (text, from, to) => { assert.equal(text.split(from).length, 2, `expected once: ${from}`); return text.replace(from, () => to); };
  const slimSql = read('2026-12-16-workerbee-bootstrap-updates-fast-inplace.sql');
  const [oldBootstrap, oldRead] = bodies(read('2026-12-11-workerbee-read-updates-fast.sql'));
  const [feed, slimBootstrap, slimRead] = bodies(slimSql);
  const between = (text, start, end) => { const a = text.indexOf(start); const b = text.indexOf(end, a); assert(a >= 0 && b > a, start); return text.slice(a, b); };

  let expected = once(oldBootstrap, between(oldBootstrap, ", update_notes as (", " select jsonb_build_object( 'sections'"), '');
  expected = once(expected, "select jsonb_build_object( 'sections'", "select to_jsonb(json_build_object( 'sections'");
  expected = once(expected, "'generatedAt', to_jsonb(now()) ) ); end;", "'generatedAt', to_jsonb(now()) )) ); end;");
  expected = once(expected, between(expected, "'updates', coalesce((", "'journal'"), "'updates', public.workerbee_updates_feed(), ");
  assert.equal(slimBootstrap, expected, 'only the updates list changed in workerbee_bootstrap');
  let expectedRead = once(oldRead, between(oldRead, "return ( with update_notes as (", "elsif p_profile = 'operations'"), "return to_jsonb(json_build_object('updates', public.workerbee_updates_feed(), 'generatedAt', to_jsonb(now()))); ");
  assert.equal(slimRead, expectedRead, 'only the updates profile changed in workerbee_read');
  for (const text of [slimBootstrap, slimRead]) assert(text.indexOf('workerbee_authorized') > 0 && text.indexOf('workerbee_authorized') < text.indexOf('workerbee_updates_feed'), 'the secret gate runs first');

  // In place: an unattended run cannot confirm a drop, so none may appear, even
  // in a comment, and both public functions keep their jsonb return type.
  assert.doesNotMatch(slimSql, /\bdrop\b/i, 'the migration removes nothing');
  const creates = [...slimSql.matchAll(/^CREATE\b.*$/gim)].map(m => m[0]);
  assert.equal(creates.length, 3);
  for (const line of creates) assert.match(line, /^CREATE OR REPLACE FUNCTION public\.workerbee_(updates_feed|bootstrap|read) /);
  assert.match(slimSql, /workerbee_bootstrap \(p_server_secret text DEFAULT NULL::text\)\s+RETURNS jsonb\s/);
  assert.match(slimSql, /workerbee_read \(p_profile text, p_server_secret text DEFAULT NULL::text\)\s+RETURNS jsonb\s/);

  // Same rows, same order, same notes. The two window tests swap places so an
  // old report is skipped before its metadata is unpacked; `and` is unaffected.
  const rowWindow = "where u.status = 'active' or (u.status <> 'active' and coalesce(nullif(u.metadata->>'completed_at', '')::timestamptz, u.updated_at) >= now() - interval '90 days' and (u.status <> 'deferred' or u.updated_at >= now() - interval '14 days'))";
  const ageTest = "coalesce(nullif(u.metadata->>'completed_at', '')::timestamptz, u.updated_at) >= now() - interval '90 days'";
  const deferredTest = "(u.status <> 'deferred' or u.updated_at >= now() - interval '14 days')";
  const swapped = once(rowWindow, `${ageTest} and ${deferredTest}`, `${deferredTest} and ${ageTest}`);
  assert(oldBootstrap.includes(rowWindow) && feed.endsWith(swapped + ';'), 'row window unchanged');
  assert(feed.includes(') order by u.created_at desc)') && feed.includes('json_agg(n order by n.created_at)'));
  for (const column of ['id', 'kind', 'title', 'body', 'status', 'action_id', 'due_at', 'metadata', 'created_at', 'updated_at', 'notes']) assert(feed.includes(`'${column}', `), `returns ${column}`);

  // Only these rows are trimmed, and active rows are decided first.
  const trim = between(feed, "'metadata', case", "'created_at', u.created_at");
  assert.equal(trim.trim(), "'metadata', case when u.status = 'active' then u.metadata when u.status = 'deferred' and u.kind = 'summary' and u.metadata->>'source' = 'daily-report' then jsonb_build_object('source', u.metadata->'source', 'report_date', u.metadata->'report_date') when u.kind = 'outcome' and u.metadata->>'source' = 'morning-work-order' and u.metadata->>'date' < shown.oldest_report then u.metadata - array['walkthrough', 'delivery', 'build_contract', 'done_when'] else u.metadata end,");
  assert(feed.includes("'body', case when u.status = 'deferred' and u.kind = 'summary' and u.metadata->>'source' = 'daily-report' then '' else u.body end"));
  assert(!feed.includes('work-order-history'), 'publish-plan compares history rows field by field; never trim them here');

  // The ungated helper is private, and no stored row is touched.
  const slim = flat(slimSql).toLowerCase();
  assert.match(slim, /revoke all on function public\.workerbee_updates_feed \(\) from public, anon, authenticated, service_role;/);
  assert.doesNotMatch(slim, /grant execute on function public\.workerbee_updates_feed/);
  assert.match(slim, /grant execute on function public\.workerbee_read \(text, text\) to anon, authenticated, service_role;/);
  assert.doesNotMatch(slim, /\b(delete from|truncate|insert into|alter table)\b|\bupdate public\./);
  assert.doesNotMatch(slimSql, /\u2014/);

  // The pages' own selectors, run on rows before and after the trim.
  const { dashboardPanels, boardCards, completedAt } = await import('../js/panels.mjs');
  const trimRow = (row, oldest) => {
    const meta = row.metadata;
    if (row.status === 'active') return row;
    if (row.status === 'deferred' && row.kind === 'summary' && meta.source === 'daily-report') return { ...row, body: '', metadata: { source: meta.source, report_date: meta.report_date } };
    if (row.kind === 'outcome' && meta.source === 'morning-work-order' && meta.date < oldest) {
      const { walkthrough, delivery, build_contract, done_when, ...kept } = meta;
      return { ...row, metadata: kept };
    }
    return row;
  };
  const now = Date.parse('2026-12-15T18:00:00Z');
  const row = (id, kind, status, metadata) => ({ id, kind, status, title: id, body: `${id} body`, notes: [], created_at: '2026-12-15T10:00:00Z', updated_at: '2026-12-15T10:00:00Z', metadata });
  const plan = (id, date) => row(id, 'outcome', 'completed', { source: 'morning-work-order', date, work_order_id: id, walkthrough: 'w', delivery: {}, build_contract: {}, done_when: 'd' });
  const rows = [
    row('today', 'summary', 'active', { source: 'daily-report', report_date: '2026-12-15', run_status: { runs: [1] } }),
    row('yesterday', 'summary', 'active', { source: 'daily-report', report_date: '2026-12-14', run_status: { runs: [1] } }),
    row('old-report', 'summary', 'deferred', { source: 'daily-report', report_date: '2026-12-13', run_status: { runs: [1] } }),
    plan('plan-14', '2026-12-14'), plan('plan-13', '2026-12-13'),
    row('history', 'outcome', 'completed', { source: 'work-order-history', date: '2026-12-13', walkthrough: 'w', done_when: 'd' }),
    row('card', 'commitment', 'active', { source: 'roadmap', roadmap_item_id: 'WBR-1', owner: 'david' }),
    row('done', 'commitment', 'completed', { source: 'roadmap', roadmap_item_id: 'WBR-2', completed_at: '2026-12-14T10:00:00Z' }),
  ];
  const slimRows = rows.map(entry => trimRow(entry, '2026-12-14'));
  const pick = list => Object.fromEntries(Object.entries(dashboardPanels({ updates: list }, now)).map(([key, value]) => [key, Array.isArray(value) ? value.map(entry => entry.id) : value]));
  assert.deepEqual(pick(slimRows), pick(rows));
  assert.deepEqual(boardCards({ updates: slimRows }), boardCards({ updates: rows }));
  assert.deepEqual(slimRows.map(completedAt), rows.map(completedAt), '90-day Analytics completion dates');
  assert.deepEqual(slimRows.filter((entry, i) => entry !== rows[i]).map(entry => entry.id), ['old-report', 'plan-13']);
  assert.equal(slimRows[4].metadata.work_order_id, 'plan-13');
  console.log('Slim updates read: parity with the December 11 functions, row window, trim scope, privacy and page selectors passed.');
}

// WBR-529, 2026-12-17: the json readers. Additive: two new functions beside the
// jsonb ones, which stay exactly as they are. The bootstrap body is the December
// 16 body with only the outer conversion to jsonb removed, so the payload holds
// the same rows, order and fields; only object key order may differ.
{
  const flat = text => text.replace(/--.*$/gm, '').replace(/\s+/g, ' ').trim();
  const bodies = text => [...text.matchAll(/as \$function\$([\s\S]*?)\$function\$/gi)].map(m => flat(m[1]));
  const once = (text, from, to) => { assert.equal(text.split(from).length, 2, `expected once: ${from}`); return text.replace(from, () => to); };
  const jsonSql = read('2026-12-17-workerbee-read-json-fast.sql');
  const [, liveBootstrap, liveRead] = bodies(read('2026-12-16-workerbee-bootstrap-updates-fast-inplace.sql'));
  const [jsonBootstrap, jsonRead] = bodies(jsonSql);

  let expected = once(liveBootstrap, "select to_jsonb(json_build_object( 'sections'", "select json_build_object( 'sections'");
  expected = once(expected, "'generatedAt', to_jsonb(now()) )) ); end;", "'generatedAt', to_jsonb(now()) ) ); end;");
  assert.equal(jsonBootstrap, expected, 'workerbee_bootstrap_json is workerbee_bootstrap without the outer jsonb conversion');
  assert(!/\bto_jsonb\(json_build_object\(/.test(jsonBootstrap) && !/workerbee_updates_feed\(\)\s*::\s*jsonb/.test(jsonSql), 'the updates feed is never converted to jsonb');

  // The read: same gate first, updates and full built as json, every other
  // profile answered by the existing reader unchanged.
  assert(jsonRead.indexOf('workerbee_authorized(p_server_secret)') > 0 && jsonRead.indexOf('workerbee_authorized') < jsonRead.indexOf('workerbee_updates_feed'), 'the secret gate runs first');
  assert(jsonRead.includes("raise exception 'WorkerBee access denied' using errcode = '42501'"));
  assert(jsonRead.includes("if p_profile = 'updates' then return json_build_object('updates', public.workerbee_updates_feed(), 'generatedAt', to_jsonb(now()));"));
  assert(liveRead.includes("return to_jsonb(json_build_object('updates', public.workerbee_updates_feed(), 'generatedAt', to_jsonb(now())));"), 'same updates payload as workerbee_read');
  assert(jsonRead.includes("elsif p_profile = 'full' then return public.workerbee_bootstrap_json(p_server_secret);"));
  assert(jsonRead.includes('return public.workerbee_read(p_profile, p_server_secret)::json;'));

  // Additive only: no drop anywhere (not even in a comment), no row writes,
  // and exactly the two new functions are created.
  assert.doesNotMatch(jsonSql, /\bdrop\b/i, 'the migration removes nothing');
  assert.doesNotMatch(flat(jsonSql).toLowerCase(), /\b(delete from|truncate|insert into|alter table|alter function)\b|\bupdate public\./);
  const creates = [...jsonSql.matchAll(/^CREATE\b.*$/gim)].map(m => m[0]);
  assert.deepEqual(creates, [
    'CREATE OR REPLACE FUNCTION public.workerbee_bootstrap_json (p_server_secret text DEFAULT NULL::text)',
    "CREATE OR REPLACE FUNCTION public.workerbee_read_json (p_profile text DEFAULT 'all'::text, p_server_secret text DEFAULT NULL::text)",
  ]);
  for (const name of ['workerbee_bootstrap_json', 'workerbee_read_json']) {
    const head = jsonSql.slice(jsonSql.indexOf(`FUNCTION public.${name} (`), jsonSql.indexOf('AS $function$', jsonSql.indexOf(`FUNCTION public.${name} (`)));
    for (const line of ['RETURNS json\n', 'STABLE', 'SECURITY DEFINER', "SET search_path TO ''", "SET work_mem TO '16MB'"]) assert(head.includes(line), `${name}: ${line.trim()}`);
  }
  const acl = flat(jsonSql).toLowerCase();
  assert.match(acl, /revoke all on function public\.workerbee_bootstrap_json \(text\) from public; grant execute on function public\.workerbee_bootstrap_json \(text\) to anon, authenticated, service_role;/);
  assert.match(acl, /revoke all on function public\.workerbee_read_json \(text, text\) from public; grant execute on function public\.workerbee_read_json \(text, text\) to anon, authenticated, service_role;/);
  assert.doesNotMatch(acl, /grant execute on function public\.workerbee_updates_feed/, 'the ungated helper stays private');
  assert.doesNotMatch(jsonSql, /—/);

  // The API reads through the json functions and no longer calls the jsonb ones.
  const api = readFileSync(new URL('../api/workerbee.js', import.meta.url), 'utf8');
  assert.match(api, /rpc\('workerbee_bootstrap_json', \{ p_server_secret: auth\.serverSecret \}/);
  assert.match(api, /rpc\('workerbee_read_json', \{ p_profile: 'hub-scores', p_server_secret: auth\.serverSecret \}/);
  assert.doesNotMatch(api, /rpc\('workerbee_(bootstrap|read)',/);

  // Key order is the one visible difference: parsed payloads must compare equal.
  const sortKeys = value => Array.isArray(value) ? value.map(sortKeys) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sortKeys(value[key])])) : value;
  const jsonbText = '{"tasks": [{"id": 1, "notes": []}], "updates": [{"id": 7, "metadata": {"a": 1, "b": [2]}}], "generatedAt": "2026-12-17T00:00:00+00:00"}';
  const jsonText = '{"updates" : [{"metadata": {"b": [2], "a": 1}, "id": 7}], "tasks" : [{"notes": [], "id": 1}], "generatedAt" : "2026-12-17T00:00:00+00:00"}';
  assert.deepEqual(sortKeys(JSON.parse(jsonText)), sortKeys(JSON.parse(jsonbText)));
  console.log('Json readers: additive zero-DROP migration, body parity with the live jsonb reader, 42501 gate, grants and API caller passed.');
}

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
