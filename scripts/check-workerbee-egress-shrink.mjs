#!/usr/bin/env node
// Offline contract plus optional real Postgres (PGlite) execution. No credentials.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const root=new URL('../',import.meta.url);
const sql=fs.readFileSync(new URL('supabase_migrations/2026-12-24-workerbee-egress-shrink.sql',root),'utf8');
const code=sql.replace(/--[^\n]*/g,'');
assert.doesNotMatch(code,/\b(drop|delete|truncate|insert|update)\s/i,'no destructive or table mutation statements');
for(const name of ['workerbee_publication_read','workerbee_read_json','workerbee_egress_cycle_summary']) {
  assert.match(code,new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(`));
}
for(const p of ['publication-plan','publication-queue','publication-verify','publication-health','publication-grade','publication-reports','dashboard','todo','analytics','momentum300','clients','journal','cmo-edits','cmo-desk-only']) assert(code.includes(`'${p}'`),p);
assert.equal((code.match(/IF NOT public.workerbee_authorized\(p_server_secret\)/g)||[]).length,3);
assert.equal((code.match(/errcode = '42501'/g)||[]).length,3);
assert.match(code,/REVOKE ALL ON FUNCTION public\.workerbee_page_updates\(text\) FROM public,anon,authenticated,service_role/);
assert.match(code,/RETURN public\.workerbee_read\(p_profile,p_server_secret\)::json/,'old profiles delegated unchanged');
assert.match(code,/RETURN public\.workerbee_bootstrap_json\(p_server_secret\)/,'full legacy producer retained');
assert.match(code,/public\.workerbee_updates_feed\(\)/,'updates legacy producer retained');
assert.match(code,/metadata - ARRAY\['ward_artifact','momentum_hub_artifact','ai_employee_desk'\]/);
assert.match(code,/interval '26 days'/); assert.match(code,/extract\(day FROM at_utc\)<27/);
assert.match(code,/used>=quota\*0\.60/);
assert.match(code,/workerbee_publication_read[\s\S]*?SET work_mem TO '16MB'/);
assert.match(code,/WITH update_notes AS \([\s\S]*?GROUP BY n\.update_id[\s\S]*?shown AS MATERIALIZED/);
assert.match(code,/walkthrough','delivery','build_contract','done_when/,'same old-plan trim as the live feed');
for(const key of ['firstTrippedAt','firstTrippedBytes','firstTrippedPercent']) assert(code.includes(`'${key}'`),key);
assert.match(code,/l\.event_type='studio_egress_brake_tripped'/);
assert.match(code,/ORDER BY l\.created_at,l\.detail::text LIMIT 1/,'earliest historical trip, not current total');
assert.doesNotMatch(code,/\blimit\s+1000\b/i);
assert(!sql.includes('\u2014'));
// The API's secret-read route is measured by the server, so the SQL total must
// not cap it the way it caps a self-report (WBR-444, 2026-12-27).
const {EGRESS_SECRET_READ_ROUTE}=await import('../api/_lib/egress-budget.js');
const capped=new RegExp(code.match(/m->>'route' ~ '([^']+)'/)[1]);
assert(capped.test('workerbee-tooling')&&capped.test('client:x')&&!capped.test(EGRESS_SECRET_READ_ROUTE),'secret API route stays uncapped in SQL');
console.log('PASS additive SQL, preserved legacy profiles, scoped readers, guarded cycle aggregate');
// WBR-444, 2026-12-28: the board-check view. Additive, guarded, and exactly the
// seven fields and the panel slices js/panels.mjs reads.
{
  const bc=fs.readFileSync(new URL('supabase_migrations/2026-12-28-workerbee-board-check-view.sql',root),'utf8');
  const bcode=bc.replace(/--[^\n]*/g,'');
  assert.doesNotMatch(bcode,/\b(drop|delete|truncate|insert|update)\s/i,'board-check is additive');
  assert.equal((bcode.match(/CREATE OR REPLACE FUNCTION/g)||[]).length,1,'one new function only');
  assert.match(bcode,/CREATE OR REPLACE FUNCTION public\.workerbee_board_check_json\(p_server_secret text/);
  assert.doesNotMatch(bcode,/workerbee_read_json|workerbee_bootstrap_json/,'existing readers untouched');
  assert.match(bcode,/IF NOT public\.workerbee_authorized\(p_server_secret\) THEN\s+RAISE EXCEPTION 'WorkerBee access denied' USING errcode = '42501'/);
  assert.match(bcode,/SECURITY DEFINER SET search_path TO ''/);
  assert.match(bcode,/REVOKE ALL ON FUNCTION public\.workerbee_board_check_json\(text\) FROM public/);
  // Only the seven fields dashboardPanels() and boardCards() read.
  const fields=[...bcode.matchAll(/json_build_object\(\s*'id',u\.id,([\s\S]*?)\)\s*\) ORDER BY/g)][0][0];
  for(const f of ["'kind'","'status'","'updated_at'","'source'","'owner'","'completed_at'"]) assert(fields.includes(f),f);
  for(const f of ["'title'","'body'","'notes'","'due_at'"]) assert(!fields.includes(f),`no ${f}`);
  assert(!/'metadata',u\.metadata\b/.test(bcode),'never the whole metadata');
  // The panel slices and the closed list match js/panels.mjs.
  const panels=await import(new URL('js/panels.mjs',root));
  assert.equal(panels.COMPLETED_WINDOW_DAYS,14); assert.match(bcode,/interval '14 days'[\s\S]*?LIMIT 8\)/);
  const panelSrc=fs.readFileSync(new URL('js/panels.mjs',root),'utf8');
  assert.match(panelSrc,/\.slice\(0, 8\)/); assert.equal((panelSrc.match(/\.slice\(0, 10\)/g)||[]).length,2);
  assert.equal((bcode.match(/LIMIT 10\)/g)||[]).length,2);
  assert(bcode.includes("NOT IN ('rejected','completed','deferred','approved','acknowledged')"));
  assert(panelSrc.includes("const CLOSED = ['rejected', 'completed', 'deferred', 'approved', 'acknowledged'];"));
  // The API serves it, and falls back to the todo view, never the bootstrap.
  const api=fs.readFileSync(new URL('api/workerbee.js',root),'utf8');
  const branch=api.slice(api.indexOf("req.query?.view === 'board-check'"));
  const body=branch.slice(0,branch.indexOf('\n      }\n')+8);
  assert.match(body,/rpc\('workerbee_board_check_json'/);
  assert.match(body,/missingReader\(error\)/);
  assert.match(body,/p_profile: 'todo'/);
  assert.doesNotMatch(body,/workerbee_bootstrap_json/);
  assert(api.indexOf("brakeRefusal(res, auth)")<api.indexOf("req.query?.view === 'board-check'"),'board-check stays behind the brake');
  // Panels computed from a board-check-shaped payload equal the full rows' panels.
  const now=Date.parse('2026-12-28T12:00:00Z'); const iso=d=>new Date(now-d*86400000).toISOString();
  const full=[]; let n=0;
  const row=(kind,status,meta,age)=>full.push({id:`r${n++}`,kind,status,title:'t',body:'b'.repeat(200),updated_at:iso(age),created_at:iso(age),metadata:{...meta,big:'x'.repeat(500)},notes:[{x:1}]});
  for(let i=0;i<4;i++) row('needs_david','active',{source:'roadmap'},i);
  for(let i=0;i<20;i++) row('commitment','active',{source:'roadmap'},i);
  for(let i=0;i<14;i++) row('commitment','active',{source:'commitment'},i);
  for(let i=0;i<13;i++) row('diagnostic','active',{source:'health'},i);
  for(let i=0;i<20;i++) row('outcome','completed',{source:'roadmap',completed_at:iso(i)},i);
  full.sort((a,b)=>b.created_at.localeCompare(a.created_at));
  const slim=full.map(({id,kind,status,updated_at,metadata})=>({id,kind,status,updated_at,metadata:{source:metadata.source,owner:metadata.owner,completed_at:metadata.completed_at}}));
  const a=panels.dashboardPanels({updates:full},now), b=panels.dashboardPanels({updates:slim},now);
  for(const k of ['needs','completed','commitments','diagnostics']) assert.deepEqual(b[k].map(x=>x.id),a[k].map(x=>x.id),k);
  assert.equal(panels.boardCards({updates:slim}).length,panels.boardCards({updates:full}).length);
  assert(JSON.stringify(slim).length<JSON.stringify(full).length/5,'slim rows are a fraction of full rows');
}
console.log('PASS board-check view: additive guarded function, seven fields, panel slices, todo fallback, equal panels');
if(!process.env.PGLITE_MODULE) {
  console.log('SKIP SQL execution: PGLITE_MODULE environment variable is not configured (set it to an installed PGlite ESM module). Static checks are not a database proof.');
  process.exit(0);
}
const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE));
const db=new PGlite();
try {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT '00000000-0000-4000-8000-000000000001'::uuid $$;
    CREATE TABLE workerbee_updates(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),kind text DEFAULT 'summary',title text DEFAULT 't',body text DEFAULT '',status text DEFAULT 'active',action_id text,due_at timestamptz,metadata jsonb DEFAULT '{}',created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
    CREATE TABLE workerbee_task_notes(id uuid DEFAULT gen_random_uuid(),task_id uuid,update_id uuid,created_at timestamptz DEFAULT now(),body text);
    CREATE TABLE workerbee_sections(id uuid DEFAULT gen_random_uuid(),title text,sort_order int DEFAULT 0,created_at timestamptz DEFAULT now(),archived_at timestamptz);
    CREATE TABLE workerbee_tasks(id uuid DEFAULT gen_random_uuid(),title text,sort_order int DEFAULT 0,created_at timestamptz DEFAULT now(),deleted_at timestamptz);
    CREATE TABLE cmo_desk_updates(item_key text,employee_id text,column_key text,origin text,task text,next_action text,status text,blocked boolean,evidence_latest text,pass_notes text,updated_by text,updated_at timestamptz DEFAULT now(),created_at timestamptz DEFAULT now());
    CREATE TABLE workerbee_clients(id uuid DEFAULT gen_random_uuid(),name text,stable_key text,archived_at timestamptz,display_order int,current_focus text,metadata jsonb DEFAULT '{}');
    CREATE TABLE workerbee_client_notes(id uuid DEFAULT gen_random_uuid(),client_id uuid,body text,created_at timestamptz DEFAULT now());
    CREATE TABLE workerbee_client_changes(id uuid DEFAULT gen_random_uuid(),client_id uuid,body text,created_at timestamptz DEFAULT now());
    CREATE TABLE workerbee_events(id uuid DEFAULT gen_random_uuid(),title text,starts_at timestamptz,archived_at timestamptz);
    CREATE TABLE workerbee_products(id uuid DEFAULT gen_random_uuid(),name text,priority text,archived_at timestamptz);
    CREATE TABLE workerbee_journal(id uuid DEFAULT gen_random_uuid(),entry_date date,created_at timestamptz DEFAULT now(),body text);
    CREATE TABLE workerbee_read_state(viewer_id uuid,last_dashboard_viewed_at timestamptz DEFAULT now());
    CREATE TABLE logs(event_type text,detail jsonb,created_at timestamptz DEFAULT now());
    CREATE FUNCTION workerbee_authorized(p text) RETURNS boolean LANGUAGE sql AS $$ SELECT coalesce(p='fixture',false) $$;
    CREATE FUNCTION workerbee_updates_feed() RETURNS json LANGUAGE sql AS $$ SELECT '[{"legacy":"updates"}]'::json $$;
    CREATE FUNCTION workerbee_bootstrap_json(p text) RETURNS json LANGUAGE sql AS $$ SELECT '{"legacy":"full"}'::json $$;
    CREATE FUNCTION workerbee_read(p text,server_secret text) RETURNS jsonb LANGUAGE plpgsql AS $$ BEGIN
      IF p='tasks' THEN RETURN jsonb_build_object(
        'sections',coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.sort_order,s.created_at) FROM public.workerbee_sections s WHERE s.archived_at IS NULL),'[]'::jsonb),
        'tasks',coalesce((SELECT jsonb_agg(to_jsonb(t) || jsonb_build_object('notes',coalesce((SELECT jsonb_agg(to_jsonb(n) ORDER BY n.created_at) FROM public.workerbee_task_notes n WHERE n.task_id=t.id),'[]'::jsonb)) ORDER BY t.sort_order,t.created_at) FROM public.workerbee_tasks t WHERE t.deleted_at IS NULL),'[]'::jsonb)); END IF;
      IF p IN ('notes','revisions','captures','hub-scores','cmo-questions','operations') THEN RETURN jsonb_build_object('legacy',p); END IF;
      RAISE EXCEPTION 'Unknown WorkerBee read profile' USING errcode='22023'; END $$;
    INSERT INTO workerbee_updates(kind,body,metadata) VALUES
      ('outcome','plan','{"source":"morning-work-order","date":"2026-12-24","work_order_id":"one"}'),
      ('summary','report','{"source":"daily-report","report_date":"2026-12-24"}'),
      ('commitment','card','{"source":"execution-queue","completed_at":"2026-12-20T00:00:00Z","ai_employee_desk":{"roster":[]},"ai_employee_desk_sha256":"hash"}'),
      ('needs_david','ask','{}');
    INSERT INTO workerbee_updates(kind,body,status,metadata) VALUES
      ('summary',repeat('x',10000),'deferred',jsonb_build_object('source','daily-report','report_date','2026-12-20','report',repeat('x',10000)));
    INSERT INTO workerbee_updates(kind,metadata) VALUES
      ('commitment',jsonb_build_object('source','roadmap','momentum_hub_artifact',jsonb_build_object('payload',repeat('x',800000)),'momentum_hub_artifact_sha256','mh-hash'));
    INSERT INTO cmo_desk_updates(item_key,employee_id,task) VALUES ('one','muse','review');
    INSERT INTO workerbee_journal(entry_date,body) SELECT current_date,'reflection' FROM generate_series(1,70);
    INSERT INTO workerbee_sections(title,sort_order) VALUES ('visible section',1);
    INSERT INTO workerbee_sections(title,archived_at) VALUES ('archived section',now());
    INSERT INTO workerbee_tasks(title) VALUES ('visible task');
    INSERT INTO workerbee_tasks(title,deleted_at) VALUES ('deleted task',now());
    INSERT INTO workerbee_task_notes(task_id,body) SELECT id,'task thread' FROM workerbee_tasks WHERE title='visible task';
    INSERT INTO workerbee_clients(name,stable_key,current_focus,metadata) VALUES ('active client','fixture-client','full focus','{"living_plan":{"next":"retained"}}');
    INSERT INTO workerbee_clients(name,archived_at) VALUES ('archived client',now());
    INSERT INTO workerbee_client_notes(client_id,body) SELECT id,'client note' FROM workerbee_clients WHERE stable_key='fixture-client';
    INSERT INTO workerbee_client_changes(client_id,body) SELECT id,'client change' FROM workerbee_clients WHERE stable_key='fixture-client';
    INSERT INTO workerbee_events(title,starts_at) VALUES ('visible event',now());
    INSERT INTO workerbee_events(title,archived_at) VALUES ('archived event',now());
    INSERT INTO workerbee_products(name,priority) VALUES ('normal product','normal'),('high product','high');
    INSERT INTO workerbee_products(name,archived_at) VALUES ('archived product',now());
    INSERT INTO workerbee_read_state(viewer_id) VALUES ('00000000-0000-4000-8000-000000000001');
    INSERT INTO workerbee_updates(kind,body,status,metadata) VALUES
      ('outcome','old plan','completed','{"source":"morning-work-order","date":"2026-12-20","walkthrough":"old walkthrough","delivery":{},"build_contract":{},"done_when":"old done"}'),
      ('outcome',repeat('h',20000),'deferred','{"source":"work-order-history","date":"2026-12-20","walkthrough":"keep the walkthrough"}'),
      ('diagnostic','operations catalog','active','{"source":"operations-catalog"}'),
      ('commitment','client commitment','active','{"source":"commitment"}'),
      ('summary',repeat('u',10000),'active','{"source":"not-rendered"}'),
      ('diagnostic','old metrics','active','{"source":"metrics","snapshot":{"date":"2026-12-23"}}');
    INSERT INTO workerbee_updates(kind,body,metadata,created_at) VALUES
      ('diagnostic','latest metrics','{"source":"metrics","snapshot":{"date":"2026-12-25"}}',now()-interval '2 hours'),
      ('diagnostic','newer row older snapshot','{"source":"metrics","snapshot":{"date":"2026-12-24"}}',now());
    INSERT INTO workerbee_task_notes(update_id,body,created_at) SELECT id,'second',now() FROM workerbee_updates WHERE body='plan';
    INSERT INTO workerbee_task_notes(update_id,body,created_at) SELECT id,'first',now()-interval '1 hour' FROM workerbee_updates WHERE body='plan';
    INSERT INTO workerbee_updates(kind,body,status,metadata)
      SELECT 'outcome',repeat('h',4000),'deferred',jsonb_build_object('source','work-order-history','date','2026-12-20','walkthrough','history '||g)
      FROM generate_series(1,405) g;
    INSERT INTO workerbee_updates(kind,body,metadata)
      SELECT 'diagnostic',repeat('m',4000),jsonb_build_object('source','metrics','snapshot',jsonb_build_object('date','2026-12-22','n',g))
      FROM generate_series(1,113) g;
  `);
  await db.exec(sql);
  await db.exec(sql); // idempotence, return types and grants must remain compatible
  const pub=async p=>(await db.query('SELECT workerbee_publication_read($1,$2) r',[p,'fixture'])).rows[0].r;
  const page=async p=>(await db.query('SELECT workerbee_read_json($1,$2) r',[p,'fixture'])).rows[0].r;
  const config=(await db.query("SELECT proconfig FROM pg_proc WHERE oid='workerbee_publication_read(text,text)'::regprocedure")).rows[0].proconfig;
  assert(config.includes('work_mem=16MB'),'function-local sort memory, not a global setting');
  for(const p of ['publication-health','publication-grade','publication-reports','publication-plan','publication-queue','publication-verify']) assert(Array.isArray((await pub(p)).updates));
  const queue=await pub('publication-queue');
  const card=queue.updates.find(x=>x.body==='card');
  assert.equal(card.metadata.completed_at,'2026-12-20T00:00:00Z');
  assert.equal(card.metadata.ai_employee_desk_sha256,'hash'); assert(!('ai_employee_desk' in card.metadata));
  assert(queue.updates.some(x=>x.kind==='needs_david'));
  for(const src of ['morning-work-order','daily-report']) assert(queue.updates.some(x=>x.metadata.source===src));
  const deferred=(await pub('publication-reports')).updates.find(x=>x.status==='deferred');
  assert.equal(deferred.body,'');assert.deepEqual(Object.keys(deferred.metadata).sort(),['report_date','source']);
  const verify=await pub('publication-verify');
  assert(Buffer.byteLength(JSON.stringify(verify))<2000);
  assert(verify.updates.every(x=>!('body' in x)&&!('notes' in x)));
  for(const p of ['dashboard','todo','analytics','clients','journal','cmo-edits','cmo-desk-only']) {
    const result=await page(p); assert(!JSON.stringify(result).includes('x'.repeat(1000)),p+' omits heavy artifact');
  }
  assert(JSON.stringify(await page('momentum300')).includes('x'.repeat(1000)));
  assert.equal((await page('cmo-edits')).cmoUpdates[0].key,'one');
  assert(!('employeeDesk' in await page('cmo-edits')));
  assert.deepEqual((await page('cmo-desk-only')).employeeDesk,{roster:[]});
  assert.equal((await page('journal')).journal.length,60);
  assert.deepEqual(await page('full'),{legacy:'full'});
  assert.deepEqual((await page('updates')).updates,[{legacy:'updates'}]);
  for(const p of ['notes','revisions','captures','hub-scores','cmo-questions','operations']) assert.equal((await page(p)).legacy,p);
  assert.equal((await page('tasks')).tasks[0].title,'visible task');
  const dashboard=await page('dashboard'),todo=await page('todo');
  for(const key of ['sections','tasks','clients','events','products','journal','updates','readState']) assert(key in dashboard,'dashboard:'+key);
  for(const p of [dashboard,todo]) {
    assert.deepEqual(p.sections.map(x=>x.title),['visible section']);
    assert.deepEqual(p.tasks.map(x=>x.title),['visible task']);
    assert.equal(p.tasks[0].notes[0].body,'task thread');
    assert.equal(p.clients[0].current_focus,'full focus');
    assert.deepEqual(p.clients[0].metadata.living_plan,{next:'retained'});
    assert.equal(p.clients[0].notes[0].body,'client note');
    assert.equal(p.clients[0].changes[0].body,'client change');
    assert.equal(p.clients[1].name,'archived client','archived clients remain available after active clients');
    assert.equal(p.readState.viewer_id,'00000000-0000-4000-8000-000000000001');
  }
  assert.deepEqual(dashboard.events.map(x=>x.title),['visible event']);
  assert.deepEqual(dashboard.products.map(x=>x.name),['high product','normal product']);
  assert.equal(dashboard.journal.length,60);
  assert.deepEqual(dashboard.updates.filter(x=>x.metadata.source==='metrics').map(x=>x.body),['latest metrics'],'snapshot date, not publish time');
  assert(dashboard.updates.filter(x=>x.metadata.source==='work-order-history').every(x=>x.body===''),'all old history bodies trimmed');
  assert(dashboard.updates.some(x=>x.metadata.source==='work-order-history'&&x.metadata.walkthrough==='keep the walkthrough'),'history walkthrough retained without assuming tied row order');
  const oldPlan=dashboard.updates.find(x=>x.body==='old plan');
  for(const key of ['walkthrough','delivery','build_contract','done_when']) assert(!(key in oldPlan.metadata),'old plan trim '+key);
  assert.deepEqual(dashboard.updates.find(x=>x.body==='plan').notes.map(x=>x.body),['first','second']);
  for(const source of ['metrics','work-order-history','daily-report','not-rendered']) assert(!todo.updates.some(x=>x.metadata.source===source),'todo prunes '+source);
  for(const source of ['commitment','operations-catalog','execution-queue','roadmap']) assert(todo.updates.some(x=>x.metadata.source===source),'todo retains '+source);
  assert(todo.updates.some(x=>x.kind==='needs_david'));
  assert(!dashboard.updates.some(x=>x.metadata.source==='not-rendered'));
  const analytics=await page('analytics');
  assert.equal(analytics.updates.filter(x=>x.metadata.source==='metrics').length,116,'analytics keeps its time series');
  assert(analytics.updates.some(x=>x.metadata.source==='operations-catalog'));
  // Compare retained rows to the actual live feed producer, not a fabricated
  // copy of its shown/notes expressions. Intentional page-only trims stay separate.
  const feedFile=fs.readFileSync(new URL('supabase_migrations/2026-12-16-workerbee-bootstrap-updates-fast-inplace.sql',root),'utf8');
  await db.exec(feedFile.slice(feedFile.indexOf('CREATE OR REPLACE FUNCTION public.workerbee_updates_feed'),feedFile.indexOf('REVOKE ALL ON FUNCTION public.workerbee_updates_feed')));
  const live=(await db.query('SELECT workerbee_updates_feed() r')).rows[0].r;
  assert.equal(live.filter(x=>x.metadata.source==='work-order-history').length,406,'fixture models the unrendered history population');
  assert(Buffer.byteLength(JSON.stringify(dashboard))<Buffer.byteLength(JSON.stringify(live))/2,'fixture Dashboard is smaller than unscoped live feed');
  assert(Buffer.byteLength(JSON.stringify(todo))<Buffer.byteLength(JSON.stringify(live))/2,'fixture Todo is smaller than unscoped live feed');
  const legacyPlan=live.find(x=>x.body==='old plan');
  assert.deepEqual(oldPlan.metadata,legacyPlan.metadata,'restored shown CTE agrees with live for old plans');
  assert.deepEqual(dashboard.updates.find(x=>x.body==='plan').notes,live.find(x=>x.body==='plan').notes,'grouped notes preserve every field/order');
  assert.equal((await db.query("SELECT metadata->>'walkthrough' AS v FROM workerbee_updates WHERE body='old plan'")).rows[0].v,'old walkthrough','read projection did not mutate table metadata');
  await db.exec("UPDATE workerbee_updates SET status='deferred' WHERE metadata->>'source'='daily-report'");
  assert.equal((await page('dashboard')).updates.find(x=>x.body==='old plan').metadata.walkthrough,'old walkthrough','no active report means no old-plan trim');
  for(const fn of ['workerbee_read_json','workerbee_publication_read']) {
    await assert.rejects(db.query(`SELECT ${fn}($1,$2)`,['dashboard','bad']),e=>e.code==='42501');
    await assert.rejects(db.query(`SELECT ${fn}($1,$2)`,['dashboard',null]),e=>e.code==='42501');
    await assert.rejects(db.query(`SELECT ${fn}($1,$2)`,['unknown','fixture']),e=>e.code==='22023');
  }
  await assert.rejects(db.query('SELECT workerbee_egress_cycle_summary($1)',['bad']),e=>e.code==='42501');
  await assert.rejects(db.query('SELECT workerbee_egress_cycle_summary($1)',[null]),e=>e.code==='42501');
  let sum=(await db.query("SELECT workerbee_egress_cycle_summary('fixture') r")).rows[0].r;
  assert.equal(sum.bytesUsed,0); assert.equal(sum.brakeActive,false);
  for(const k of ['firstTrippedAt','firstTrippedBytes','firstTrippedPercent']) assert.equal(sum[k],null,'no trip: '+k);
  const start=new Date(sum.cycleStart), end=new Date(sum.cycleEnd);
  assert.equal(start.getUTCDate(),27);assert.equal(start.getUTCHours(),0);assert.equal(end.getUTCDate(),27);
  // 5001 rows defeats the old REST 1000-row cap; old and warning rows do not count.
  await db.query(`INSERT INTO logs SELECT 'studio_egress_response','{"bytes":1000,"route":"server"}',now() FROM generate_series(1,5001)`);
  await db.query(`INSERT INTO logs VALUES ('studio_egress_response','{"bytes":999999999}', $1),('studio_egress_warning','{"bytes":999999999}',now()),('studio_egress_response','{"bytes":"invalid"}',now()),('studio_egress_response','{"bytes":-50}',now())`,[new Date(start.getTime()-1).toISOString()]);
  sum=(await db.query("SELECT workerbee_egress_cycle_summary('fixture') r")).rows[0].r;
  assert.equal(sum.measuredBytes,5001000);assert.equal(sum.bytesUsed,6251250);
  const firstTripAt=new Date(Date.now()-2*3600000).toISOString();
  await db.query(`INSERT INTO logs VALUES
    ('studio_egress_brake_tripped','{"bytesUsed":4000000000,"percentUsed":75}',now()-interval '1 hour'),
    ('studio_egress_brake_tripped','{"bytesUsed":3221225472,"percentUsed":60}',$3),
    ('studio_egress_brake_tripped','{"bytesUsed":9999999999,"percentUsed":190}',$1),
    ('studio_egress_brake_tripped','{"bytesUsed":9999999999,"percentUsed":190}',$2)`,[new Date(start.getTime()-1).toISOString(),end.toISOString(),firstTripAt]);
  const tripSum=(await db.query("SELECT workerbee_egress_cycle_summary('fixture') r")).rows[0].r;
  assert.equal(tripSum.firstTrippedAt,firstTripAt);
  assert.equal(tripSum.firstTrippedBytes,3221225472);assert.equal(tripSum.firstTrippedPercent,60);
  assert.equal(tripSum.measuredBytes,sum.measuredBytes,'trip receipt is not response traffic');
  await db.exec(`INSERT INTO logs VALUES ('studio_egress_brake_tripped','{"bytesUsed":"unknown","percentUsed":-1}',now()-interval '3 hours')`);
  const unknownTrip=(await db.query("SELECT workerbee_egress_cycle_summary('fixture') r")).rows[0].r;
  assert.equal(unknownTrip.firstTrippedBytes,null);assert.equal(unknownTrip.firstTrippedPercent,null,'unknown first figures never borrow later totals');
  assert(Buffer.byteLength(JSON.stringify(sum))<2048);
  await db.query(`INSERT INTO logs VALUES ('storysculpt_complete','{"egress":{"bytes":100,"route":"server"}}',now()),('studio_egress_response','{"bytes":1000000000,"route":"client:test"}',now())`);
  sum=(await db.query("SELECT workerbee_egress_cycle_summary('fixture') r")).rows[0].r;
  assert.equal(sum.measuredBytes,5001000+100+67108864);
  await db.exec(`INSERT INTO logs VALUES ('studio_egress_response','{"bytes":3000000000,"route":"server"}',now())`);
  sum=(await db.query("SELECT workerbee_egress_cycle_summary('fixture') r")).rows[0].r;assert.equal(sum.brakeActive,true);
  for(const [fraction,blocked] of [[0.599,false],[0.6,true]]) {
    await db.exec('DELETE FROM logs');
    await db.query(`INSERT INTO logs VALUES ('studio_egress_response',jsonb_build_object('bytes',5368709120::numeric*$1::numeric/1.25,'route','server'),now())`,[fraction]);
    const r=(await db.query("SELECT workerbee_egress_cycle_summary('fixture') r")).rows[0].r;
    assert.equal(r.brakeActive,blocked,'exact SQL threshold '+fraction);
    assert.equal(r.firstTrippedAt,null,'current usage alone does not invent a historical trip');
  }
  const cycleSql=sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.workerbee_egress_cycle_summary'))
    .replaceAll('workerbee_egress_cycle_summary','fixture_cycle_summary').replace(/COMMIT;/g,'');
  for(const [at,start,end] of [
    ['2026-12-26T23:59:59Z','2026-11-27T00:00:00.000Z','2026-12-27T00:00:00.000Z'],
    ['2026-12-27T00:00:00Z','2026-12-27T00:00:00.000Z','2027-01-27T00:00:00.000Z'],
    ['2027-01-01T00:00:00Z','2026-12-27T00:00:00.000Z','2027-01-27T00:00:00.000Z'],
    ['2028-02-29T12:00:00Z','2028-02-27T00:00:00.000Z','2028-03-27T00:00:00.000Z']
  ]) {
    await db.exec(cycleSql.replaceAll('now()',`'${at}'::timestamptz`));
    const r=(await db.query("SELECT fixture_cycle_summary('fixture') r")).rows[0].r;
    assert.equal(r.cycleStart,start);assert.equal(r.cycleEnd,end);
  }
  await db.exec('SET ROLE anon');
  await assert.rejects(db.query("SELECT workerbee_page_updates('dashboard')"),e=>e.code==='42501');
  console.log('PASS PGlite: migration twice; complete Dashboard/Todo; real-feed shown/notes parity; latest-only Dashboard metrics, all Analytics metrics; source pruning; local work_mem; auth/refusals; historical first-trip/null/rollover; 5001-row aggregate and 60% brake');
} finally {await db.close();}
