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
// WBR-098, 2026-12-31. Slim v2: one internal reader replaced, nothing else.
const v2sql=fs.readFileSync(new URL('supabase_migrations/2026-12-31-workerbee-page-updates-slim-v2.sql',root),'utf8');
const pageReader=text=>{
  const from=text.indexOf('CREATE OR REPLACE FUNCTION public.workerbee_page_updates'),end='FROM public,anon,authenticated,service_role;';
  return text.slice(from,text.indexOf(end,from)+end.length);
};
{
  const v2=v2sql.replace(/--[^\n]*/g,'');
  assert.doesNotMatch(v2,/\b(drop|delete|truncate|insert|update|alter)\s/i,'slim v2 is a replace only');
  assert.equal((v2.match(/CREATE OR REPLACE FUNCTION/g)||[]).length,1,'slim v2 replaces one function');
  assert.match(v2,/FUNCTION public\.workerbee_page_updates\(p_page text\)\s+RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' SET work_mem TO '16MB'/);
  assert.match(v2,/REVOKE ALL ON FUNCTION public\.workerbee_page_updates\(text\) FROM public,anon,authenticated,service_role/);
  assert(!v2sql.includes('\u2014'));
  // Neither page may start reading a blob this view no longer sends.
  const client=fs.readFileSync(new URL('js/workerbee.js',root),'utf8').replace(/^\s*\/\/.*$/gm,'');
  for(const key of ['ward_artifact','ai_employee_desk']) assert(!client.includes(key),'js/workerbee.js reads '+key);
}
console.log('PASS slim v2 is one additive replace; the page client reads neither stripped blob');
// WBR-464, 2027-01-01. Analytics history restored: the same one reader, and
// every line the other three pages depend on still there word for word.
const restoreSql=fs.readFileSync(new URL('supabase_migrations/2027-01-01-workerbee-analytics-restore.sql',root),'utf8');
{
  const code=restoreSql.replace(/--[^\n]*/g,'');
  assert.doesNotMatch(code,/\b(drop|delete|truncate|insert|update|alter)\s/i,'restore is a replace only');
  assert.doesNotMatch(restoreSql,/\bdrop\b/i,'zero DROP, comments included');
  assert.equal((code.match(/CREATE OR REPLACE FUNCTION/g)||[]).length,1,'restore replaces one function');
  assert.match(code,/FUNCTION public\.workerbee_page_updates\(p_page text\)\s+RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' SET work_mem TO '16MB'/);
  assert.match(code,/REVOKE ALL ON FUNCTION public\.workerbee_page_updates\(text\) FROM public,anon,authenticated,service_role/);
  assert(!restoreSql.includes('\u2014'));
  const where=(text,from,to)=>{const a=text.indexOf(from),b=text.indexOf(to,a);assert(a>0&&b>a,from);return text.slice(a,b);};
  for(const [from,to] of [["WHEN 'dashboard' THEN (","WHEN 'todo' THEN ("],["WHEN 'todo' THEN (","WHEN 'analytics' THEN"]]) {
    assert.equal(where(restoreSql,from,to),where(v2sql,from,to),from+' row rules unchanged');
  }
  // Every line added to slim v2 is either guarded by the analytics page or only defines a name.
  const old=new Set(v2sql.split('\n').map(x=>x.trim()));
  for(const name of ['analytics_history','analytics_boundaries']) assert.match(code,new RegExp(name+" AS MATERIALIZED \\([\\s\\S]*?p_page='analytics'"),name+' is empty on other pages');
  for(const line of code.split('\n').map(x=>x.trim()).filter(x=>/^(WHEN|OR) /.test(x)&&!old.has(x))) {
    assert(/p_page='analytics'|p_page IN \('dashboard','todo','analytics'\)|^OR u\.id IN \(SELECT id FROM (analytics_history|analytics_boundaries|newest_runs)\)$/.test(line),'unguarded line: '+line);
  }
}
console.log('PASS analytics restore is one additive replace with zero DROP; Dashboard and Todo row rules unchanged');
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

// Slim v2 executed: the same rows through the December 24 reader, then v2, and
// then the page's own selectors over both answers.
const slim=new PGlite();
try {
  await slim.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE workerbee_updates(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),kind text,title text DEFAULT 't',body text DEFAULT '',status text DEFAULT 'active',action_id text,due_at timestamptz,metadata jsonb DEFAULT '{}',created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
    CREATE TABLE workerbee_task_notes(id uuid DEFAULT gen_random_uuid(),update_id uuid,created_at timestamptz DEFAULT now(),body text,author text);`);
  const today=(await slim.query("SELECT to_char(now() AT TIME ZONE 'America/New_York','YYYY-MM-DD') d")).rows[0].d;
  const day=back=>new Date(Date.parse(today+'T12:00:00Z')-back*86400000).toISOString().slice(0,10);
  const stamp=back=>new Date(Date.now()-back*86400000).toISOString();
  let tick=0;
  const add=(kind,status,title,metadata,{body='',age=0}={})=>slim.query(
    'INSERT INTO workerbee_updates(kind,status,title,body,metadata,created_at,updated_at) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7)',
    [kind,status,title,body,JSON.stringify(metadata),new Date(Date.now()-age*86400000-1000*tick++).toISOString(),stamp(age)]);
  const pad=n=>'p'.repeat(n);
  const statuses=['completed','failed','handed-off','completed'];
  const runs=[];
  for(let back=70;back>=0;back--) statuses.forEach((status,i)=>runs.push({runId:`run-${back}-${i}`,lane:['morning','afternoon','evening','agnight'][i],date:day(back),status,orderId:`WO-${back}-${i}`,commit:'c'.repeat(40),
    ...(status==='handed-off'?{reviewLane:'evening',reviewQueue:back>40?'shipped-archived':back>7?'aged-needs-triage':'pending'}:{})}));
  for(const back of [0,1]) await add('summary','active','report '+back,{source:'daily-report',report_date:day(back),morning:{status:'completed',summary:'kept '+back},run_status:{since:day(70),runs}});
  for(let back=0;back<60;back++) for(const lane of ['latemorning','afternoon','evening','agnight']) {
    await add('outcome',back?'completed':'active',`plan ${back} ${lane}`,{source:'morning-work-order',date:day(back),lane,rank:1,work_order_id:`WO-${back}-${lane}`,walkthrough:`plan words ${back} `+pad(700),delivery:{stage:'verified',summary:'s'}},{age:back,body:pad(300)});
    if(back) await add('outcome','completed',`history ${back} ${lane}`,{source:'work-order-history',date:day(back),lane,work_order_id:`WO-${back}-${lane}`,walkthrough:pad(700),done_when:pad(500)},{age:back});
  }
  // Finished today: the Dashboard still offers its plain words.
  await add('outcome','completed','plan 0 morning',{source:'morning-work-order',date:day(0),lane:'morning',work_order_id:'WO-0-morning',walkthrough:'finished today'});
  await add('outcome','deferred','plan 1 replaced',{source:'morning-work-order',date:day(1),lane:'evening',work_order_id:'WO-1-old',walkthrough:'replaced'},{age:1});
  for(let i=0;i<150;i++) await add('commitment','active','card '+i,{source:'roadmap',roadmap_item_id:'WBR-'+i,owner:i%9?'workerbee':'david',priority:i%4,roadmap_status:i%11?'open':'held',waiting_on:'x',needs_from_david:i%13?'':'look',mockup_url:'https://example.test'},{body:pad(1700)});
  await slim.query(`UPDATE workerbee_updates SET metadata=metadata||jsonb_build_object('ward_artifact',jsonb_build_object('rows',repeat('w',124000)),'ai_employee_desk',jsonb_build_object('roster',repeat('d',66000)),'momentum_hub_artifact',jsonb_build_object('apps',repeat('m',90000)),'ward_artifact_sha256','kept') WHERE title='card 3'`);
  for(let i=0;i<140;i++) await add('commitment','completed','done '+i,{source:i%7?'roadmap':'execution-queue',completed_at:stamp(i*0.6)},{body:pad(1700),age:i*0.6});
  // No completed_at: updated_at decides, as completedAt() does in js/panels.mjs.
  await add('commitment','completed','done undated recent',{source:'roadmap'},{age:3});
  await add('commitment','completed','done undated old',{source:'roadmap'},{age:30});
  for(let i=0;i<20;i++) await add('commitment','active','promise '+i,{source:'commitment'},{body:pad(700)});
  await add('needs_david','active','ask',{});
  for(const source of ['this-week','runtime-health-gate','evolution-grade','operations-catalog','lane-boundaries']) await add(source==='this-week'?'summary':'diagnostic','active',source,{source,boundaries:[]});
  for(let i=0;i<30;i++) await add('diagnostic','active','metrics '+i,{source:'metrics',snapshot:{date:day(i)}},{age:i});
  await slim.query(`INSERT INTO workerbee_task_notes(update_id,body,author) SELECT id,'note on '||title,'david' FROM workerbee_updates WHERE title IN ('card 3','plan 0 evening')`);

  const names=['dashboard','todo','analytics','momentum300'];
  const read=async()=>Object.fromEntries(await Promise.all(names.map(async p=>[p,(await slim.query('SELECT workerbee_page_updates($1)::text r',[p])).rows[0].r])));
  await slim.exec(pageReader(sql)); const before=await read();
  const count=async()=>(await slim.query("SELECT count(*)::int n,md5(string_agg(u::text,'' ORDER BY id)) h FROM workerbee_updates u")).rows[0];
  const rowsBefore=await count();
  await slim.exec(v2sql); await slim.exec(v2sql); const after=await read();
  assert.deepEqual(await count(),rowsBefore,'no table row changed');

  const share={};
  console.log('page         before       after      smaller');
  for(const p of names) {
    const a=Buffer.byteLength(before[p]),b=Buffer.byteLength(after[p]); share[p]=1-b/a;
    console.log(`${p.padEnd(11)} ${String(a).padStart(8)} B  ${String(b).padStart(8)} B  ${(share[p]*100).toFixed(1)}%`);
  }
  assert(share.dashboard>0.55,'Dashboard shrinks by more than 55%'); assert(share.todo>0.30,'Todo shrinks by more than 30%');
  for(const p of ['analytics','momentum300']) assert.equal(after[p],before[p],p+' is byte for byte unchanged');

  const old=Object.fromEntries(names.map(p=>[p,JSON.parse(before[p])])),now=Object.fromEntries(names.map(p=>[p,JSON.parse(after[p])]));
  const by=(list,source)=>list.filter(x=>x.metadata.source===source);
  // Every surviving row is the old row, less only the keys named here.
  for(const p of ['dashboard','todo']) {
    const prior=new Map(old[p].map(x=>[x.id,x]));
    for(const item of now[p]) {
      const was=structuredClone(prior.get(item.id)),is=structuredClone(item);
      for(const key of ['ward_artifact','ai_employee_desk']) { assert(!(key in is.metadata),p+' strips '+key); delete was.metadata[key]; }
      if(is.metadata.source==='daily-report') { delete was.metadata.run_status; delete is.metadata.run_status; }
      assert.deepEqual(is,was,`${p}: ${item.title}`);
    }
    const kept=new Set(now[p].map(x=>x.id));
    const lost=old[p].filter(x=>!kept.has(x.id));
    assert(lost.every(x=>x.status!=='active'),p+' keeps every active row');
    assert(now[p].some(x=>x.title==='done undated recent')); assert(!now[p].some(x=>x.title==='done undated old'));
    assert.equal(now[p].find(x=>x.title==='card 3').metadata.ward_artifact_sha256,'kept');
    assert.equal(now[p].find(x=>x.title==='card 3').notes[0].body,'note on card 3');
  }
  // The page's own code, run on both answers.
  const panels=await import(new URL('js/panels.mjs',root));
  for(const p of ['dashboard','todo']) {
    assert.deepEqual(panels.boardCards({updates:now[p]}).map(x=>x.id),panels.boardCards({updates:old[p]}).map(x=>x.id));
  }
  const todoPanels=list=>Object.fromEntries(['needs','completed','commitments','diagnostics'].map(k=>[k,panels.dashboardPanels({updates:list})[k].map(x=>x.id)]));
  assert.deepEqual(todoPanels(now.todo),todoPanels(old.todo),'board-check fallback panels');
  const client=fs.readFileSync(new URL('js/workerbee.js',root),'utf8');
  const cut=(from,to)=>{const a=client.indexOf(from),b=client.indexOf(to,a);assert(a>0&&b>a,from);return client.slice(a,b).replaceAll('export ','');};
  const page=new Function('state',cut('function dailyReportUpdates()','const LANE_NAMES')+cut('const REPORT_SLOT_LANES','function laneName')+cut('function runStatusFeed()','function hasPeriodContent')
    +cut('export function todaysWalkthroughs','function walkthroughButton')+cut('function isAgedReview','function renderDashboardRunReview')
    +'return {dailyReportUpdates,runStatusFeed,runForReportLane,todaysWalkthroughs,REPORT_SLOT_LANES,isAgedReview,isArchivedReview};');
  const view=list=>{
    const f=page({updates:list}),reports=f.dailyReportUpdates(),feed=f.runStatusFeed(),waiting=feed.runs.filter(r=>r.status==='handed-off');
    return {reports:reports.map(r=>[r.id,r.metadata.morning]),since:feed.since,
      lanes:reports.map(r=>Object.keys(f.REPORT_SLOT_LANES).map(slot=>f.runForReportLane(r.metadata.report_date,slot))),
      plans:reports.map(r=>f.todaysWalkthroughs(r.metadata.report_date)),
      active:waiting.filter(r=>!f.isArchivedReview(r)&&!f.isAgedReview(r)),triage:waiting.filter(f.isAgedReview),archived:waiting.filter(f.isArchivedReview)};
  };
  const shownBefore=view(old.dashboard),shownAfter=view(now.dashboard);
  assert.deepEqual(shownAfter,shownBefore,'report cards, plans in plain words and lane reviews are identical');
  assert(shownAfter.triage.length&&shownAfter.archived.length&&shownAfter.active.length);
  assert.equal(shownAfter.plans[0].length,5,'a plan finished today keeps its words'); assert.equal(shownAfter.plans[1].length,4,'yesterday keeps its words');

  const reports=by(now.dashboard,'daily-report').filter(x=>x.status==='active');
  assert.deepEqual(reports.filter(x=>'run_status' in x.metadata).map(x=>x.metadata.report_date),[day(0)],'only the newest report carries the run list');
  const keptRuns=reports.find(x=>x.metadata.run_status).metadata.run_status.runs;
  assert(keptRuns.length<runs.length/2); assert(keptRuns.every(r=>r.status==='handed-off'||r.date>=day(14)));
  assert.equal(keptRuns.filter(r=>r.date>=day(14)).length,60,'fifteen days, four runs each');
  assert(by(now.dashboard,'work-order-history').every(x=>x.metadata.date>=day(14))); assert(by(now.dashboard,'work-order-history').some(x=>x.metadata.date===day(14)));
  assert(!now.dashboard.some(x=>x.title==='plan 1 replaced'));
  // Analytics restore: the live table holds several copies of most orders and
  // two active boundary rows, so the fixture does too.
  await slim.query(`INSERT INTO workerbee_updates(kind,status,title,body,metadata,created_at,updated_at)
    SELECT kind,CASE WHEN g=1 THEN 'deferred' ELSE status END,'stale copy of '||title,repeat('b',900),metadata||'{"order_status":"open","revisions_seen":2,"walkthrough_revision":1}',created_at-g*interval '1 minute',updated_at-g*interval '1 minute'
    FROM workerbee_updates,generate_series(1,3) g WHERE metadata->>'source'='work-order-history'`);
  for(const back of [89,90,91]) await add('outcome','deferred',`history ${back} never closed`,{source:'work-order-history',date:day(back),lane:'evening',work_order_id:`WO-${back}-open`,order_status:'open',walkthrough:'never closed '+back,done_when:'d'},{age:back});
  const start=back=>({date:day(back),startedAt:day(back)+'T11:00:00.000Z'});
  await slim.query(`UPDATE workerbee_updates SET metadata=$1::jsonb WHERE title='lane-boundaries'`,[JSON.stringify({source:'lane-boundaries',boundaries:[start(1),start(0)]})]);
  // Newer row, older publish: the page would take the first one it is given.
  await slim.query(`INSERT INTO workerbee_updates(kind,status,title,metadata,created_at,updated_at) VALUES ('diagnostic','active','stale boundaries',$1::jsonb,now()+interval '1 minute',now()-interval '49 days')`,[JSON.stringify({source:'lane-boundaries',boundaries:[start(50)]})]);
  const v2out=await read(),v2rows=await count();
  await slim.exec(restoreSql); await slim.exec(restoreSql); const restored=await read();
  assert.deepEqual(await count(),v2rows,'no table row changed');
  for(const p of ['dashboard','todo','momentum300']) assert.equal(restored[p],v2out[p],p+' is byte for byte slim v2');
  const fresh=JSON.parse(restored.analytics),prior=JSON.parse(v2out.analytics);
  console.log(`analytics   ${String(Buffer.byteLength(v2out.analytics)).padStart(8)} B  ${String(Buffer.byteLength(restored.analytics)).padStart(8)} B  with ${by(fresh,'work-order-history').length} orders restored`);
  const freshById=new Map(fresh.map(x=>[x.id,x]));
  for(const item of prior) {
    const was=structuredClone(item); for(const key of ['ward_artifact','ai_employee_desk']) delete was.metadata[key];
    assert.deepEqual(freshById.get(item.id),was,'analytics keeps '+item.title);
  }
  const extra=fresh.filter(x=>!prior.some(y=>y.id===x.id));
  assert.deepEqual([...new Set(extra.map(x=>x.metadata.source))].sort(),['daily-report','lane-boundaries','work-order-history'],'only the three missing sources are added');

  const history=by(fresh,'work-order-history');
  assert.equal(new Set(history.map(x=>x.metadata.work_order_id)).size,history.length,'one row per order');
  assert(history.every(x=>!x.title.startsWith('stale copy')),'the newest copy wins');
  assert.equal(history.length,59*4+2,'every order of the last 90 days');
  assert(history.some(x=>x.metadata.date===day(90))&&!history.some(x=>x.metadata.date===day(91)),'ninety days, inclusive');
  assert(history.every(x=>x.body===''&&x.metadata.walkthrough&&!('revisions_seen' in x.metadata)&&!('walkthrough_revision' in x.metadata)));

  const reader=new Function('state',cut('function dailyReportUpdates()','const LANE_NAMES')+cut('function runStatusFeed()','function selectLaneRun')
    +cut('export function operatingBoundaries','export function operatingDayKey')+cut('export function orderHistoryItems','function renderOrders')+cut('function isAgedReview','function renderDashboardRunReview')
    +'return {runStatusFeed,operatingBoundaries,orderHistoryItems,isAgedReview,isArchivedReview};');
  const shown=reader({updates:fresh}),blank=reader({updates:prior});
  assert.equal(blank.orderHistoryItems({updates:prior}).length,0,'the page had no past orders before');
  assert.equal(blank.runStatusFeed().since,null,'the lane cards were hidden before');
  const items=shown.orderHistoryItems({updates:fresh});
  assert.equal(items.length,history.length); assert(items.every(x=>x.walkthrough&&x.date&&x.lane&&x.orderId));
  assert.equal(items.find(x=>x.orderId==='WO-90-open').orderStatus,'open','an order that never closed still says so');
  assert.deepEqual(shown.operatingBoundaries({updates:fresh}),[start(1),start(0)],'the freshest boundaries, not the newest row');
  const feed=shown.runStatusFeed(),tally=list=>list.reduce((t,r)=>({...t,[r.status]:(t[r.status]||0)+1}),{});
  assert.equal(feed.since,day(70)); assert.deepEqual(tally(feed.runs),tally(runs),'lane counts match the full run list');
  const waitingRuns=list=>list.filter(r=>r.status==='handed-off').map(({runId,lane,orderId,commit,reviewLane,reviewQueue})=>({runId,lane,orderId,commit,reviewLane,reviewQueue}));
  assert.deepEqual(waitingRuns(feed.runs),waitingRuns(runs),'every handed-off run keeps what the review list prints');
  assert(feed.runs.filter(r=>r.status!=='handed-off').every(r=>Object.keys(r).length===1));
  const report=by(fresh,'daily-report'); assert.equal(report.length,1); assert.deepEqual(Object.keys(report[0].metadata).sort(),['report_date','run_status','source']);
  assert(Buffer.byteLength(JSON.stringify(report[0]))<Buffer.byteLength(JSON.stringify(runs))/2,'the run list is trimmed');

  // A newest report published without a run list must not blank the page.
  await slim.query(`UPDATE workerbee_updates SET metadata=metadata-'run_status' WHERE title='report 0'`);
  const fallback=page({updates:JSON.parse((await read()).dashboard)}).runStatusFeed(); assert(fallback.since&&fallback.runs.length,'falls back to the report that has one');
  // No active report: nothing is trimmed on a date that does not exist.
  await slim.query(`UPDATE workerbee_updates SET status='deferred' WHERE metadata->>'source'='daily-report'`);
  assert(JSON.parse((await read()).dashboard).some(x=>x.title==='plan 40 evening'));
  await slim.exec('SET ROLE anon');
  await assert.rejects(slim.query("SELECT workerbee_page_updates('dashboard')"),e=>e.code==='42501');
  console.log('PASS PGlite slim v2: twice applied, sizes, unchanged rows, identical page selectors, run list fallback, still internal only');
  console.log('PASS PGlite analytics restore: twice applied; Dashboard, Todo and Momentum 300 byte identical; one row per order for 90 days; boundaries and lane counts back');
} finally {await slim.close();}
