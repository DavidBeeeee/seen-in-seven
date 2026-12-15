import { test } from 'node:test';
import assert from 'node:assert/strict';
import { historyRows, snapshotRows, measureStats, rangeRows, fetchHistory, dailySteps, thin, dailyStats, compareToday, windowTrend } from '../js/health-history.js';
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
  assert.deepEqual(await fetchHistory('fixture',null,fake),{rows:[],latest:[],limited:false,snapshot:{}});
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
