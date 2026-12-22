'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {recommend}=require('../recommendation');
const {createAmap}=require('../amap');
const {measureRecommendation}=require('../recommendation-metrics');
const activity=()=>({type:'聚餐',round:0,members:['a','b'].map((id,i)=>({id,
  origin:{lng:121.4+i*.01,lat:31.2},modes:['步行'],preferences:['咖啡甜品'],budgetMin:10,budgetMax:100}))});
const places=()=>Array.from({length:12},(_,i)=>({provider:'amap',placeId:`P${i}`,name:`咖啡厅${i}`,
  category:'餐饮服务;咖啡厅',lng:121.405+i*.001,lat:31.2,venueCost:30,venueCostStatus:'known'}));
const route=()=>({minutes:10,distanceMeters:500,cost:null,costStatus:'not_applicable'});

test('cold recommendations route six budget-filtered places with every member, retaining three Top3 groups',async()=>{
  const a=activity(),before=structuredClone(a),requests=[];
  const result=await recommend(a,{search:async()=>[...places(),{...places()[0],placeId:'expensive',venueCost:101}],
    route:async(o,p)=>{requests.push([o.lng,p.placeId]);return route();}});
  assert.equal(requests.length,12);
  assert.equal(new Set(requests.map(r=>r[1])).size,6);
  assert.ok(requests.every(r=>r[1]!=='expensive'));
  assert.ok(Object.values(result.groups).every(ids=>ids.length===3));
  assert.ok(result.candidates.every(p=>p.routes.length===2&&p.budgetStatus==='within'));
  assert.ok(!result.warnings.some(s=>s.includes('路线不可用')),'unqueried reserves are not route failures');
  assert.deepEqual(a,before);
});

test('failed initial routes refill from the original ten-place pool without repeating routes',async()=>{
  const requested=[];
  const result=await recommend(activity(),{search:async()=>places(),route:async(o,p)=>{
    requested.push(`${o.lng}|${p.placeId}`);
    if(Number(p.placeId.slice(1))<5)throw Object.assign(Error('unreachable'),{code:'ROUTES_UNAVAILABLE'});
    return route();
  }});
  assert.equal(requested.length,20);assert.equal(new Set(requested).size,20);
  assert.ok(Object.values(result.groups).every(ids=>ids.length===3));
  assert.ok(result.warnings.some(s=>s.includes('路线不可用')));
});

test('failed reserved preference tries matching reserves even with three complete alternatives',async()=>{
  const a=activity();a.members[1].preferences=['火锅'];
  const hot=i=>({...places()[i],placeId:`hot${i}`,name:`火锅${i}`,category:'餐饮服务;火锅店'});
  const requested=new Set();
  await recommend(a,{search:async()=>[...places().slice(0,8),hot(8),hot(9)],route:async(o,p)=>{
    requested.add(p.placeId);
    if(p.placeId==='hot8')throw Error('unreachable');
    return route();
  }});
  assert.ok(requested.has('hot8'));assert.ok(requested.has('hot9'));
  assert.equal(requested.size,7,'only the matching reserve is needed');
});

test('more than six distinct preferences keep their reserved places',async()=>{
  const a=activity(),terms=['火锅','烧烤','中餐','西餐','素食','清真','海鲜'];
  a.members.forEach(m=>{m.preferences=terms;});
  const requested=new Set();
  await recommend(a,{search:async()=>terms.map((name,i)=>({...places()[i],name,category:'餐饮服务;'+name})),
    route:async(o,p)=>{requested.add(p.placeId);return route();}});
  assert.equal(requested.size,7);
});

test('all failed routes preserve provider error instead of returning fabricated candidates',async()=>{
  await assert.rejects(recommend(activity(),{search:async()=>places(),route:async()=>{
    throw Object.assign(Error('quota'),{code:'MAP_QUOTA_EXCEEDED'});
  }}),{code:'MAP_QUOTA_EXCEEDED'});
});

test('idle provider starts immediately, shared-key instances remain paced, and metrics contain only numbers',async()=>{
  const starts=[],key=crypto.randomUUID();
  const options={key,qps:2,fetchImpl:async()=>{
    starts.push(performance.now());return {ok:true,status:200,json:async()=>({status:'1',pois:[]})};
  }};
  const first=createAmap(options),second=createAmap(options),begin=performance.now();
  let metrics;
  await measureRecommendation(async()=>{
    await Promise.all([first.search('咖啡'),second.search('书店')]);
    await first.search('咖啡');
  },value=>{metrics=value;});
  assert.ok(starts[0]-begin<400,'no unconditional 520ms sleep before first request');
  assert.ok(starts[1]-starts[0]>=500,'instances sharing a key cannot burst');
  assert.equal(metrics.searchRequests,2);assert.equal(metrics.cacheHits,1);
  assert.ok(metrics.queueWaitMs>=500);
  assert.ok(Object.values(metrics).every(Number.isFinite));
});

test('concurrent recommendation telemetry stays isolated, including failed operations',async()=>{
  const {addMetric}=require('../recommendation-metrics');
  let first,second;
  await Promise.all([
    measureRecommendation(async()=>{addMetric('routeCandidates',6);await Promise.resolve();addMetric('cacheHits',2);},m=>{first=m;}),
    assert.rejects(measureRecommendation(async()=>{addMetric('routeCandidates',9);throw Error('failure');},m=>{second=m;}))
  ]);
  assert.equal(first.routeCandidates,6);assert.equal(first.cacheHits,2);
  assert.equal(second.routeCandidates,9);assert.equal(second.cacheHits,0);
});
