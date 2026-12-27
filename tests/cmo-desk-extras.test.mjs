import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {renderAccountabilityStrip, renderHandoffFeed, filterDeskItems, davidStripLine} from '../js/cmo-desk-extras.js';

test('accountability handles missing records and clamps probation progress', () => {
  assert.match(renderAccountabilityStrip(null), /0 demerits/);
  const html = renderAccountabilityStrip({demeritCount:1,demerits:[{date:'2026-12-23',reason:'<img onerror="evil">',rule:'<script>bad</script>'}],probation:{active:true,requiredPasses:3,completedPasses:99}});
  assert.match(html,/1 demerits/); assert.match(html,/3\/3 passes/);
  assert.match(html,/&lt;img/); assert.doesNotMatch(html,/<img|<script/);
  assert.match(renderAccountabilityStrip({probation:{active:true,requiredPasses:3,completedPasses:0}}),/0\/3 passes/);
});
test('feed renders bounded escaped content with fixed speaker and honest empty state', () => {
  assert.match(renderHandoffFeed(null),/No handoff entries yet/);
  const html = renderHandoffFeed(Array.from({length:15},()=>({speaker:'<svg>',at:'<time>',heading:'<img>',summary:'<script>'})));
  assert.equal((html.match(/<li>/g)||[]).length,12);
  assert.doesNotMatch(html,/<svg|<img|<script|<time>/);
  assert.match(html,/>Team</);
  assert.match(renderHandoffFeed([{speaker:'constructor'}]),/>Team</);
  for (const speaker of ['workerbee','muse','duet']) assert.match(renderHandoffFeed([{speaker,at:'today',heading:'Hi',summary:'Ready'}]), new RegExp('>'+({workerbee:'WorkerBee',muse:'Muse',duet:'Duet'}[speaker])+'<'));
});
test('filter is case-insensitive, non-mutating and independent of page state', () => {
  const items=Object.freeze([Object.freeze({task:'Review HERO',owner:'Muse'}),Object.freeze({task:'Desk',owner:'Duet'})]);
  assert.deepEqual(filterDeskItems(items,'hero'),[items[0]]);
  assert.deepEqual(filterDeskItems(items,' DUET '),[items[1]]);
  assert.notEqual(filterDeskItems(items,''),items);
  assert.deepEqual(filterDeskItems(null,'x'),[]);
});
test('phone period labels cannot wrap inside the scrollable tabs',()=>{
  const css=fs.readFileSync(new URL('../css/workerbee.css',import.meta.url),'utf8');
  assert.match(css,/\.period-tabs button\s*\{[^}]*white-space:\s*nowrap/);
});

test('waiting-on-David lines spell out the stale flag the projection carries', () => {
  const fmt = (v) => `at ${v}`;
  assert.equal(davidStripLine({key:'jenn-tips',task:'Decide',sourceUpdatedAt:'2026-12-23',stale:true},fmt),'jenn-tips: Decide (at 2026-12-23) · Stale');
  assert.equal(davidStripLine({key:'room',task:'Reply',sourceUpdatedAt:'2026-12-26',stale:false},fmt),'room: Reply (at 2026-12-26)');
  assert.doesNotMatch(davidStripLine({key:'x',task:'y',stale:'true'}),/Stale/);
});
