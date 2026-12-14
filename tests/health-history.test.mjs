import { test } from 'node:test';
import assert from 'node:assert/strict';
import { historyRows, snapshotRows, measureStats, rangeRows, fetchHistory, dailySteps, thin } from '../js/health-history.js';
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
