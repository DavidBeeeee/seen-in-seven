import { test } from 'node:test';
import assert from 'node:assert/strict';
import { historyRows, snapshotRows, measureStats, rangeRows, fetchHistory, dailySteps, thin, dailyStats, compareToday, windowTrend, sleepStretches, sleepNights, usualSleep, nextDayPairing, duration, ENOUGH_NIGHTS, PICKS, togglePick, nearestPoint, sleepRows, sleepTrend, usualRange, yesterdayEnd } from '../js/health-history.js';
import { cleanRingReadings } from '../api/workerbee.js';
import workerbee from '../api/workerbee.js';

test('shapes existing ring rows without dropping zero or pressure pairs', () => {
  assert.deepEqual(historyRows([
    { kind:'hr', t:200, value:65 }, { kind:'noise', t:100, value:1 },
    { kind:'steps', t:50, value:0 }, { kind:'bp', t:100, value:110, dia:70 },
    { kind:'hr', t:100, value:'62' }, { kind:'hr', t:200, value:65, dia:8 },
    { kind:'spo2', t:Infinity, value:99 }
  ]), [{kind:'steps',t:50,value:0},{kind:'bp',t:100,value:110,dia:70},{kind:'hr',t:200,value:65}]);
  assert.deepEqual(snapshotRows({ vitals:{ latest:{ bp:{t:20,value:115,dia:78}, steps:{ value:35 } } } }), [{kind:'bp',t:20,value:115,dia:78}]);
});

test('ranges and stats reflect timestamps, preserve unknown diastolic, and never invent a zero', () => {
  const now=100*86400;
  const rows=historyRows([20,70,95,100,101].map((d,i)=>({kind:'bp',t:d*86400,value:110+i,...(i===2?{dia:71}:{})})));
  assert.deepEqual([7,30,90].map(d=>rangeRows(rows,d,now).length),[2,2,4]);
  assert.deepEqual(measureStats(rangeRows(rows,7,now)),{min:112,max:113,avg:112.5});
  assert.deepEqual(measureStats(rows,'dia'),{min:71,max:71,avg:71});
  assert.equal(measureStats([]),null);
});

test('reads only the existing authenticated endpoints; denial and malformed payload fail closed',async()=>{
  const hits=[];
  const fake=async(url,options)=>{
    hits.push({url,options});
    return new Response(JSON.stringify(url.endsWith('ring')?{}:{readings:[]}));
  };
  await assert.rejects(fetchHistory('',null,fake),{status:401});
  assert.equal(hits.length,0);
  assert.deepEqual(await fetchHistory('fixture',null,fake),{rows:[],latest:[],limited:false,snapshot:{},sleep:[]});
  assert.deepEqual(hits.map(x=>x.url),['/api/workerbee?view=ring-history&days=3650','/api/workerbee?view=ring']);
  for(const hit of hits) assert.deepEqual(hit.options,{method:'GET',cache:'no-store',signal:null,headers:{Authorization:'Bearer fixture'}});
  await assert.rejects(fetchHistory('other',null,async()=>new Response('{}',{status:403})),{status:403});
  await assert.rejects(fetchHistory('fixture',null,async()=>new Response('{}')),/did not return a reading list/);
});

test('the real history handler stops signed-out and authenticated non-admin callers before the history RPC',async()=>{
  const fetchBefore=globalThis.fetch, requests=[];
  globalThis.fetch=async(url)=>{
    const path = new URL(url).pathname;
    requests.push(path);
    if(path==='/auth/v1/user') return Response.json({id:'signed-in-member'});
    if(path==='/rest/v1/rpc/is_admin') return Response.json(false);
    throw new Error('Unexpected access to protected readings.');
  };
  try {
    for(const headers of [{},{ authorization:'Bearer signed-in-member' }]){
      const res = {code:null, headers:{}, setHeader(k,v){this.headers[k]=v;}, status(n){this.code=n;return this;}, json(data){this.data=data;return this;}};
      await workerbee({method:'GET',query:{view:'ring-history',days:'30'},headers},res);
      assert.equal(res.code,403);
      assert.equal(res.headers['Cache-Control'],'no-store');
      assert.deepEqual(Object.keys(res.data),['error']);
    }
    assert.deepEqual(requests,['/auth/v1/user','/rest/v1/rpc/is_admin']);
  } finally { globalThis.fetch=fetchBefore; }
});

test('a day of steps is its highest count, and long runs thin without losing their average', () => {
  const noon = new Date(2026, 11, 12, 12).getTime() / 1000;
  const days = dailySteps(historyRows([
    { kind:'steps', t:noon - 3600, value:1200 }, { kind:'steps', t:noon + 3600, value:4800 },
    { kind:'steps', t:noon + 86400, value:300 }, { kind:'hr', t:noon, value:70 }
  ]));
  assert.deepEqual(days.map(d => d.value), [4800, 300]);
  const rows = Array.from({ length: 100 }, (_, i) => ({ kind:'hr', t:i * 60, value:i % 2 ? 80 : 60 }));
  const fewer = thin(rows, 0, 6000, 10);
  assert.equal(fewer.length, 10);
  assert.equal(measureStats(fewer).avg, 70);
  assert.equal(thin(rows.slice(0, 5), 0, 6000, 10).length, 5);
  assert.equal(historyRows([{ kind:'hr', t:100.0000004, value:60 }, { kind:'hr', t:100.0000001, value:60 }]).length, 1);
});

const at = (daysAgo, hour) => new Date(2026, 11, 14 - daysAgo, hour).getTime() / 1000;
const NOW = at(0, 20);
const day = (daysAgo, values, kind = 'hr') => values.map((value, i) => ({ kind, t: at(daysAgo, 9 + i), value }));

test('each local day keeps its own count, low, average and high', () => {
  assert.deepEqual(dailyStats([...day(1, [60, 70, 80]), ...day(0, [90]), ...day(0, [5], 'hrv')], 'hr'), [
    { t: at(1, 0), n: 3, avg: 70, min: 60, max: 80 }, { t: at(0, 0), n: 1, avg: 90, min: 90, max: 90 }
  ]);
});

test('today is only judged against enough real days, and never from too few readings', () => {
  const before = [...day(1, [58, 70, 80]), ...day(2, [61, 72, 84]), ...day(3, [60, 75, 90])];
  const learning = compareToday([...before.slice(0, 6), ...day(0, [64, 70, 75])], 'hr', 'min', NOW);
  assert.deepEqual(learning, { value: 64, days: 2, low: null, high: null, state: 'learning' });
  assert.equal(compareToday([], 'hr', 'min', NOW).value, null);
  const states = [[59, 'usual'], [58, 'usual'], [61, 'usual'], [57, 'below'], [62, 'above']];
  for (const [low, state] of states) {
    const found = compareToday([...before, ...day(0, [low, 75, 80])], 'hr', 'min', NOW);
    assert.deepEqual([found.value, found.low, found.high, found.state], [low, 58, 61, state]);
  }
  // Two readings today is not a day yet, and a thin earlier day does not widen the range.
  const waiting = compareToday([...before, ...day(4, [40, 41]), ...day(0, [50, 51])], 'hr', 'min', NOW);
  assert.deepEqual([waiting.value, waiting.low, waiting.days, waiting.state], [null, 58, 3, 'waiting']);
});

test('a window claims a change only when the window before it has enough days', () => {
  const now7 = [...day(0, [70, 80]), ...day(1, [75, 75])];
  assert.equal(windowTrend([], 'hr', 7, NOW), null);
  const alone = windowTrend(now7, 'hr', 7, NOW);
  assert.deepEqual([alone.avg, alone.min, alone.max, alone.days, alone.change], [75, 70, 80, 2, null]);
  const thinBefore = [...now7, ...day(8, [60]), ...day(9, [60])];
  assert.equal(windowTrend(thinBefore, 'hr', 7, NOW).change, null);
  assert.equal(windowTrend([...thinBefore, ...day(10, [60])], 'hr', 7, NOW).change, 15);
  const steps = [...day(0, [100, 4000], 'steps'), ...day(1, [200, 6000], 'steps')];
  assert.equal(windowTrend(steps, 'steps', 7, NOW).avg, 5000);
  const bp = day(0, [110, 120], 'bp').map((row, i) => ({ ...row, dia: 70 + i * 10 }));
  assert.equal(windowTrend(bp, 'bp', 7, NOW).dia, 75);
});

/* ---- Sleep (WBR-555). Synthetic fixtures only: no real sleep values. ---- */
const H = 3600;
const local = (day, hour, minute = 0) => new Date(2026, 0, day, hour, minute).getTime() / 1000;
const stretch = (from, to, dia) => ({ kind: 'sleep', t: from, value: to, dia });

test('sleep stretches are kept only when well formed, and duplicates collapse', () => {
  const got = sleepStretches([
    stretch(local(10, 23), local(11, 0), 1), stretch(local(10, 23), local(11, 0), 1),
    stretch(local(11, 1), local(11, 0), 2),           // ends before it starts
    stretch(local(11, 1), local(11, 2), 9),           // unknown stage
    stretch(local(11, 1), local(12, 2), 2),           // longer than any real stretch
    { kind: 'hr', t: local(11, 1), value: 60 }, null
  ]);
  assert.deepEqual(got, [{ start: local(10, 23), end: local(11, 0), stage: 'deep' }]);
});

test('one night groups across midnight with stage totals; a long break or an afternoon starts another', () => {
  const nights = sleepNights(sleepStretches([
    stretch(local(10, 22, 30), local(10, 23, 30), 2),   // light 1h
    stretch(local(10, 23, 30), local(11, 1), 1),        // deep 1.5h, crosses midnight
    stretch(local(11, 1), local(11, 1, 20), 3),         // awake 20m
    stretch(local(11, 1, 20), local(11, 3), 4),         // rem 1h40
    stretch(local(11, 4), local(11, 6), 2),             // back to sleep after 1h: same night
    stretch(local(11, 23), local(12, 6), 2)             // next night
  ]));
  assert.equal(nights.length, 2);
  const [first, second] = nights;
  assert.equal(first.night, local(10, 0));
  assert.equal(first.start, local(10, 22, 30));
  assert.equal(first.end, local(11, 6));
  assert.deepEqual(first.stages, { deep: 1.5 * H, light: 3 * H, rem: (100 / 60) * H, awake: (20 / 60) * H });
  assert.equal(first.asleep, 1.5 * H + 3 * H + (100 / 60) * H);
  assert.equal(Math.round(first.restorative * 1000), Math.round(((1.5 + 100 / 60) / (4.5 + 100 / 60)) * 1000));
  assert.equal(first.parts.length, 5);
  assert.equal(second.night, local(11, 0));
  assert.equal(duration(first.asleep), '6h 10m');
  assert.equal(duration(25 * 60), '25m');
});

test('no sleep and only-awake nights are honest empties, not zeros dressed as results', () => {
  assert.deepEqual(sleepNights([]), []);
  const awake = sleepNights(sleepStretches([stretch(local(10, 23), local(11, 0), 3)]));
  assert.equal(awake[0].asleep, 0);
  assert.equal(awake[0].restorative, null);
  const now = local(14, 12);
  assert.deepEqual(usualSleep([], now), { state: 'learning', nights: 0, low: null, high: null });
});

const nightOf = (day, hours) => sleepNights(sleepStretches([stretch(local(day, 23), local(day, 23) + hours * H, 2)]))[0];

test('his usual is the middle of his own recent nights, never counting the latest, and waits for enough', () => {
  const now = local(20, 12);
  const few = [nightOf(15, 6), nightOf(16, 7), nightOf(19, 8)];
  assert.equal(usualSleep(few, now).state, 'learning');
  assert.equal(usualSleep(few, now).nights, ENOUGH_NIGHTS - 1);
  const more = [nightOf(14, 5), nightOf(15, 6), nightOf(16, 7), nightOf(17, 8), nightOf(18, 9), nightOf(19, 1)];
  assert.deepEqual(usualSleep(more, now), { state: 'ready', nights: 5, low: 6 * H, high: 8 * H });
});

test('next-day pairing uses only the waking day, needs enough mornings, and compares longer with shorter', () => {
  const now = local(28, 23);
  const nights = [5, 9, 5, 9, 5, 9].map((h, i) => nightOf(20 + i, h));
  const morning = (night, hr, hrv, n = 3) => Array.from({ length: n }, (_, k) => [
    { kind: 'hr', t: night.end + (k + 1) * H, value: hr }, { kind: 'hrv', t: night.end + (k + 1) * H + 60, value: hrv }
  ]).flat();
  // Readings before waking, or the day after the waking day, never count.
  const noise = nights.flatMap(n => [{ kind: 'hr', t: n.end - 60, value: 200 }, { kind: 'hr', t: (d => (d.setHours(24, 1, 0, 0), d.getTime() / 1000))(new Date(n.end * 1000)), value: 200 }]);
  const rows = [...noise, ...nights.flatMap(n => morning(n, n.asleep > 7 * H ? 60 : 70, n.asleep > 7 * H ? 50 : 40))];
  const ready = nextDayPairing(nights, rows, now);
  assert.equal(ready.state, 'ready');
  assert.equal(ready.paired, 6);
  assert.deepEqual(ready.hr, { longer: 60, shorter: 70 });
  assert.deepEqual(ready.hrv, { longer: 50, shorter: 40 });
  // Too few readings in a morning is not a morning; too few mornings is still learning.
  const sparse = [...noise, ...nights.slice(0, 4).flatMap(n => morning(n, 65, 45)), ...morning(nights[4], 65, 45, 2)];
  assert.deepEqual(nextDayPairing(nights, sparse, now), { state: 'learning', paired: 4, needed: 6 });
  assert.equal(nextDayPairing([], rows, now).state, 'learning');
});

test('the history endpoint keeps a well formed sleep stretch and drops a malformed one', () => {
  const t = Date.now() / 1000 - 8 * H;
  assert.deepEqual(cleanRingReadings([
    { kind: 'sleep', t, value: t + H, dia: 1 }, { kind: 'sleep', t, value: t - 1, dia: 1 },
    { kind: 'sleep', t, value: t + H, dia: 7 }, { kind: 'sleep', t, value: t + 13 * H, dia: 2 },
    { kind: 'sleep', t, value: t + H, dia: 4, extra: 'x' }
  ]), [{ kind: 'sleep', t, value: t + H, dia: 1 }, { kind: 'sleep', t, value: t + H, dia: 4 }]);
});

/* ---- Over time: several stats on the same dates ---- */
test('tapping stats shows one, compares more, and never leaves the chart empty', () => {
  assert.deepEqual(togglePick([], 'hrv'), ['hrv']);
  assert.deepEqual(togglePick(['hrv'], 'hr'), ['hr', 'hrv']);     // always in the page's order
  assert.deepEqual(togglePick(['hr', 'hrv'], 'hr'), ['hrv']);
  assert.deepEqual(togglePick(['hrv'], 'hrv'), []);               // the last one off means every stat
  assert.deepEqual(togglePick(['hrv', 'sleep'], 'all'), []);
  assert.deepEqual(togglePick(PICKS.slice(1), 'hr'), []);         // every stat picked is the same as all
  assert.deepEqual(togglePick(['hr'], 'nonsense'), []);
});

test('reading across stats never borrows a value from too far away', () => {
  const points = [{ t: 100 }, { t: 200 }, { t: 900 }];
  assert.equal(nearestPoint(points, 160, 50).t, 200);
  assert.equal(nearestPoint(points, 500, 50), null);
  assert.equal(nearestPoint([], 500, 50), null);
});

test('sleep joins the shared dates on the day he woke, and claims a change only with enough earlier nights', () => {
  const now = local(20, 12);
  const recent = [nightOf(17, 7), nightOf(18, 8), nightOf(19, 9)];
  assert.deepEqual(sleepRows([recent[0]]).map(r => [r.kind, r.t, r.value]), [['sleep', local(18, 12), 7]]);
  assert.deepEqual(sleepRows([{ ...recent[0], asleep: 0 }]), []);
  assert.equal(sleepTrend([], 7, now), null);
  const thinBefore = [nightOf(8, 6), nightOf(9, 6)];
  assert.equal(sleepTrend([...thinBefore, ...recent], 7, now).change, null);
  const trend = sleepTrend([...thinBefore, nightOf(10, 6), ...recent], 7, now);
  assert.deepEqual([trend.avg, trend.min, trend.max, trend.change], [8, 7, 9, 2]);
});

test('the usual band comes from his earlier days only, and waits for enough of them', () => {
  const ten = [50, 51, 52, 53, 54, 55, 56, 57, 58, 90];
  const two = [...day(1, ten), ...day(2, ten)];
  assert.equal(usualRange(two, 'hr', NOW), null);
  const three = [...two, ...day(3, ten)];
  assert.deepEqual(usualRange(three, 'hr', NOW), { low: 51, high: 58 });          // one spike a day stays outside
  assert.deepEqual(usualRange([...three, ...day(0, [200, 200, 200])], 'hr', NOW), { low: 51, high: 58 });  // today never moves it
  assert.deepEqual(usualRange([...three, ...day(40, [200, 200])], 'hr', NOW), { low: 51, high: 58 });      // nor does last season
  assert.equal(usualRange(three, 'bp', NOW, 'dia'), null);
  const steps = [[1, 4000], [2, 6000], [3, 8000], [4, 5000], [5, 7000]].flatMap(([d, n]) => day(d, [100, n], 'steps'));
  assert.deepEqual(usualRange(steps, 'steps', NOW), { low: 5000, high: 7000 });
});

test('yesterday runs from midnight to midnight on his own clock, even just after midnight', () => {
  for (const now of [at(0, 0) + 60, NOW]) {
    const end = yesterdayEnd(now);
    assert.equal(end, at(0, 0) - 1);
    const rows = [at(1, 0) - 60, at(1, 0) + 60, at(0, 0) - 60, at(0, 0) + 60].map(t => ({ kind: 'hr', t, value: 60 }));
    assert.deepEqual(rangeRows(rows, 1, end).map(r => r.t), [at(1, 0) + 60, at(0, 0) - 60]);
  }
});
