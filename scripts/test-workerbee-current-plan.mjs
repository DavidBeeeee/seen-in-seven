import fs from 'node:fs';
import assert from 'node:assert/strict';
const source = fs.readFileSync(new URL('../js/workerbee.js', import.meta.url), 'utf8');
const code = source.slice(source.indexOf('export function todaysWalkthroughs'), source.indexOf('\nfunction walkthroughButton'));
const state = {updates: [
  {id:'old',kind:'outcome',status:'deferred',metadata:{source:'morning-work-order',date:'2026-09-26',lane:'afternoon',walkthrough:'old'}},
  {id:'one',kind:'outcome',status:'active',updated_at:'2026-09-27T10:00Z',metadata:{source:'morning-work-order',date:'2026-09-27',lane:'afternoon',walkthrough:'superseded'}},
  {id:'two',kind:'outcome',status:'active',updated_at:'2026-09-27T11:00Z',metadata:{source:'morning-work-order',date:'2026-09-27',lane:'afternoon',walkthrough:'current'}},
  {id:'yesterday',kind:'outcome',status:'completed',metadata:{source:'morning-work-order',date:'2026-09-26',lane:'afternoon',walkthrough:'yesterday'}}
]};
const select = new Function('state','dailyReportUpdates',code.replace('export ', '')+'; return todaysWalkthroughs;')(state,()=>[{metadata:{report_date:'2026-09-27'}}]);
assert.deepEqual(select().map(x=>x.markdown),['current']);
assert.deepEqual(select('2026-09-26').map(x=>x.markdown),['yesterday']);
assert.deepEqual(select('2026-09-28'),[]);
assert.match(source,/todaysWalkthroughs\(reportDate\)/);
console.log('Current plan selection: retired excluded, republications deduplicated, report date scoped, missing date empty.');

// Exercise the real report renderer with a tiny DOM, not a source-text assertion.
const renderCode = source.slice(source.indexOf('function renderDailyReport()'), source.indexOf('\nfunction renderHealth()'));
const node = () => ({ children: [], append(...items) { this.children.push(...items); }, replaceChildren() { this.children = []; } });
for (const [date, kimi] of [
  ['2026-10-23', undefined],
  ['2026-12-01', undefined],
  ['2026-12-02', { status: 'built-awaiting-integration', summary: 'The build awaits its database step.' }],
  ['2026-12-04', undefined],
]) {
  const elements = new Map();
  const lanes = [];
  const receipt = { status: 'ready-for-review', summary: 'Production Desk receipt verified.' };
  const render = new Function('el','dailyReportUpdates','reportDayLabel','formatDate','document','renderReportPeriod','hasPeriodContent','runForReportLane', renderCode + '; return renderDailyReport;')(
    id => { if (!elements.has(id)) elements.set(id, node()); return elements.get(id); },
    () => [{ metadata: { report_date: date, morning: { status: 'completed', updatedAt: date + 'T12:00Z' }, late_morning: receipt, kimi } }],
    date => date, date => date, { createElement: node },
    (label, period) => { lanes.push({ label, period }); return node(); }, Boolean, () => null
  );
  render();
  assert.equal(lanes.length, 6);
  assert.equal(lanes[0].label, date >= '2026-12-02' ? 'AG Morning · 7 a.m.' : 'CoworkCoffee · 7 a.m.');
  assert.equal(lanes[1].label, date >= '2026-12-02' ? 'ClaudeDesk · 10 a.m.' : 'AgLiftoff · 10 a.m.');
  assert.equal(lanes[1].period, receipt);
  assert.equal(lanes[2].label, 'KimiLunch · 1 p.m.');
  assert.equal(lanes[2].period, kimi);
  assert.equal(lanes[3].label, 'CodexTeaTime · 3 p.m.');
}
assert.match(source, /label === 'CoworkCoffee · 7 a.m.' \|\| label === 'AG Morning · 7 a.m.'/);
const statusCode = source.slice(source.indexOf('function statusLabel('), source.indexOf('\nfunction healthUpdate()'));
const label = new Function(statusCode + '; return statusLabel;')();
assert.equal(label('built-awaiting-integration'), 'Built, awaiting integration');
assert.equal(label('ready-for-review'), 'Built, awaiting review');
console.log('Six-lane report renderer passed with Kimi pending and legacy missing Kimi; handoff labels distinguish built from verified.');

const reviewCode = source.slice(source.indexOf('function isAgedReview('), source.indexOf('\nfunction shortAnalyticsLabel'));
const reviewNode = tag => ({ ...node(), tag, dataset: {} });
const renderReview = new Function('document', 'formatDate', 'laneName', 'empty', reviewCode + '; return renderRunReview;')(
  { createElement: reviewNode }, String, String, () => reviewNode('empty'));
const panel = reviewNode('section'), list = reviewNode('div'), note = reviewNode('p');
const reviewRow = (runId, reviewQueue) => ({ runId, reviewQueue, status: 'handed-off', lane: 'afternoon' });
const feed = { since: '2026-10-19', runs: [reviewRow('current', 'pending'), reviewRow('aged-open', 'aged-needs-triage'),
  reviewRow('merged', 'shipped-archived'), reviewRow('superseded', 'retired-superseded'), reviewRow('old-desk', 'aged-archived')] };
renderReview(feed, panel, list, note);
assert.deepEqual(list.children.slice(0, 1).map(row => row.dataset.runId), ['current']);
const triageDrawer = list.children[1];
assert.equal(triageDrawer.tag, 'details');
assert.notEqual(triageDrawer.open, true);
assert.equal(triageDrawer.children[0].textContent, 'Older than seven days, needs triage (1)');
assert.equal(triageDrawer.children[1].dataset.runId, 'aged-open');
assert.match(triageDrawer.children[1].children[1].textContent, /Older handoff needs review/);
const archive = list.children[2];
assert.equal(archive.tag, 'details');
assert.notEqual(archive.open, true);
assert.equal(archive.children[0].textContent, 'Archive (3)');
assert.match(archive.children.find(row => row.dataset.runId === 'merged').children[1].textContent, /no receiving verdict/);
assert.match(note.textContent, /^1 waiting on review · 1 older need triage · 3 archived/);
assert.match(source, /renderDailyReport\(\);\s+renderDashboardRunReview\(\);/);
