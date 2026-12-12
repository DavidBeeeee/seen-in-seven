#!/usr/bin/env node
// WBR-530: create_item_note must refuse a bad target clearly, never with HTTP 500,
// and must not accept a note on a capture the board no longer shows.
// Offline: asserts the migration text and the API's status mapping. The live
// apply and RPC readback belong to the lane with Supabase MCP (see the order).
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (path) => fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const sql = read('supabase_migrations/2026-12-11-fix-create-item-note-capture.sql');
const body = sql.replace(/^--.*$/gm, '');

// Same function contract as the live definition.
assert.match(body, /create or replace function public\.workerbee_note_mutate\(\s*p_action text,\s*p_payload jsonb,\s*p_server_secret text default null\s*\)/);
assert.match(body, /security definer/);
assert.match(body, /set search_path = ''/);
assert.match(body, /if not public\.workerbee_authorized\(p_server_secret\) then\s*raise exception 'WorkerBee access denied' using errcode = '42501'/);
assert.match(body, /grant execute on function public\.workerbee_note_mutate\(text, jsonb, text\) to anon, authenticated;/);

// Additive only: no schema or data change.
for (const forbidden of [/\balter\s+table\b/i, /\bdrop\s+(table|column|function|constraint)\b/i, /\bdelete\s+from\b/i, /\bupdate\s+public\.workerbee_tasks\b/i, /\btruncate\b/i]) {
  assert.doesNotMatch(body, forbidden, `migration must stay additive: ${forbidden}`);
}

// The ids are shape-checked before any ::uuid cast, so "WBR-530" is a 22023 refusal, not 22P02.
const shapeCheck = body.indexOf('!~ v_uuid_shape');
const firstCast = body.indexOf('v_task_raw::uuid');
assert.ok(shapeCheck > 0 && firstCast > shapeCheck, 'uuid shape must be checked before casting the target');
assert.doesNotMatch(body, /nullif\(p_payload->>'task_id', ''\)::uuid/, 'the old unguarded cast must be gone');

// A removed capture and a missing board item are refused with P0002 before the insert.
const insertAt = body.indexOf('insert into public.workerbee_task_notes');
const liveTask = body.search(/from public\.workerbee_tasks t where t\.id = v_task_id and t\.deleted_at is null/);
const liveUpdate = body.search(/from public\.workerbee_updates u where u\.id = v_update_id/);
assert.ok(liveTask > 0 && liveTask < insertAt, 'task target must be checked live (deleted_at is null) before insert');
assert.ok(liveUpdate > 0 && liveUpdate < insertAt, 'update target must be checked before insert');
assert.equal((body.match(/using errcode = 'P0002'/g) || []).length >= 3, true);

// The note row itself is written exactly as before.
assert.match(body, /values \(\s*v_task_id,\s*v_update_id,\s*v_actor,\s*btrim\(p_payload->>'body'\),\s*case when v_actor = 'workerbee' then v_now else null end\s*\)/);
assert.match(body, /insert into public\.workerbee_change_history/);

// API: the two refusals map to 4xx; everything else keeps its old status.
const api = read('api/workerbee.js');
const mapping = api.match(/const status = ([\s\S]*?);\n/);
assert.ok(mapping, 'status mapping not found in api/workerbee.js');
const statusFor = new Function('message', `return ${mapping[1]};`);
const pg = (code) => `WorkerBee database request failed (400): {"code":"${code}","details":null,"hint":null,"message":"x"}`;
assert.equal(statusFor(pg('P0002')), 404);
assert.equal(statusFor(pg('22023')), 400);
assert.equal(statusFor(pg('42501')), 500);
assert.equal(statusFor('This changed while you were editing it.'), 409);
assert.equal(statusFor('fetch failed'), 500);

console.log('PASS check-workerbee-item-note-capture: uuid shape before cast, removed captures and missing items refused before insert, contract unchanged, API maps refusals to 400/404.');
