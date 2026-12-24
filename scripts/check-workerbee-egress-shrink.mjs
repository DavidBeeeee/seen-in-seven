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
assert.doesNotMatch(code,/\blimit\s+1000\b/i);
assert(!sql.includes('\u2014'));
console.log('PASS additive SQL, preserved legacy profiles, scoped readers, guarded cycle aggregate');
if(!process.env.PGLITE_MODULE) {
  console.log('SKIP SQL execution: set PGLITE_MODULE to an installed PGlite ESM module. Static checks are not a database proof.');
  process.exit(0);
}
const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE));
const db=new PGlite();
try {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';
    CREATE TABLE workerbee_updates(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),kind text DEFAULT 'summary',title text DEFAULT 't',body text DEFAULT '',status text DEFAULT 'active',action_id text,due_at timestamptz,metadata jsonb DEFAULT '{}',created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
    CREATE TABLE workerbee_task_notes(id uuid DEFAULT gen_random_uuid(),update_id uuid,created_at timestamptz DEFAULT now(),body text);
    CREATE TABLE cmo_desk_updates(item_key text,employee_id text,column_key text,origin text,task text,next_action text,status text,blocked boolean,evidence_latest text,pass_notes text,updated_by text,updated_at timestamptz DEFAULT now(),created_at timestamptz DEFAULT now());
    CREATE TABLE workerbee_clients(id uuid DEFAULT gen_random_uuid(),name text,stable_key text,archived_at timestamptz,display_order int);
    CREATE TABLE workerbee_journal(id uuid DEFAULT gen_random_uuid(),entry_date date,created_at timestamptz DEFAULT now(),body text);
    CREATE TABLE workerbee_read_state(viewer_id uuid);
    CREATE TABLE logs(event_type text,detail jsonb,created_at timestamptz DEFAULT now());
    CREATE FUNCTION workerbee_authorized(p text) RETURNS boolean LANGUAGE sql AS $$ SELECT coalesce(p='fixture',false) $$;
    CREATE FUNCTION workerbee_updates_feed() RETURNS json LANGUAGE sql AS $$ SELECT '[{"legacy":"updates"}]'::json $$;
    CREATE FUNCTION workerbee_bootstrap_json(p text) RETURNS json LANGUAGE sql AS $$ SELECT '{"legacy":"full"}'::json $$;
    CREATE FUNCTION workerbee_read(p text,s text) RETURNS jsonb LANGUAGE plpgsql AS $$ BEGIN
      IF p IN ('notes','revisions','captures','tasks','hub-scores','cmo-questions','operations') THEN RETURN jsonb_build_object('legacy',p); END IF;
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
  `);
  await db.exec(sql);
  await db.exec(sql); // idempotence, return types and grants must remain compatible
  const pub=async p=>(await db.query('SELECT workerbee_publication_read($1,$2) r',[p,'fixture'])).rows[0].r;
  const page=async p=>(await db.query('SELECT workerbee_read_json($1,$2) r',[p,'fixture'])).rows[0].r;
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
  for(const p of ['notes','revisions','captures','tasks','hub-scores','cmo-questions','operations']) assert.equal((await page(p)).legacy,p);
  for(const fn of ['workerbee_read_json','workerbee_publication_read']) {
    await assert.rejects(db.query(`SELECT ${fn}($1,$2)`,['dashboard','bad']),e=>e.code==='42501');
    await assert.rejects(db.query(`SELECT ${fn}($1,$2)`,['unknown','fixture']),e=>e.code==='22023');
  }
  await assert.rejects(db.query('SELECT workerbee_egress_cycle_summary($1)',['bad']),e=>e.code==='42501');
  let sum=(await db.query("SELECT workerbee_egress_cycle_summary('fixture') r")).rows[0].r;
  assert.equal(sum.bytesUsed,0); assert.equal(sum.brakeActive,false);
  const start=new Date(sum.cycleStart), end=new Date(sum.cycleEnd);
  assert.equal(start.getUTCDate(),27);assert.equal(start.getUTCHours(),0);assert.equal(end.getUTCDate(),27);
  // 5001 rows defeats the old REST 1000-row cap; old and warning rows do not count.
  await db.query(`INSERT INTO logs SELECT 'studio_egress_response','{"bytes":1000,"route":"server"}',now() FROM generate_series(1,5001)`);
  await db.query(`INSERT INTO logs VALUES ('studio_egress_response','{"bytes":999999999}', $1),('studio_egress_warning','{"bytes":999999999}',now()),('studio_egress_response','{"bytes":"invalid"}',now()),('studio_egress_response','{"bytes":-50}',now())`,[new Date(start.getTime()-1).toISOString()]);
  sum=(await db.query("SELECT workerbee_egress_cycle_summary('fixture') r")).rows[0].r;
  assert.equal(sum.measuredBytes,5001000);assert.equal(sum.bytesUsed,6251250);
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
  console.log('PASS PGlite: migration twice; all profiles, auth/refusals, metadata/hash parity, deferred trim, 800KB omission, 5001-row aggregate, margin and 60% brake');
} finally {await db.close();}
