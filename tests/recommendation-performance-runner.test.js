'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {samplingPlan,summarizePerformance,runPerformance}=require('../scripts/verify-recommendation-performance');
const {openStore}=require('../shared-store');
const {createServer}=require('../server');
const {createAmap}=require('../amap');
const {fixturePois}=require('../scripts/benchmark-recommendation-performance');

test('issue 105 plan has exactly 11 first requests and 9 real budget-change approvals',()=>{
  const plan=samplingPlan();assert.equal(plan.length,11);
  assert.equal(plan.flatMap(r=>r.phases).length,20);
  assert.equal(plan.filter(r=>r.phases.includes('budget-change')).length,9);
  assert.ok(plan.filter(r=>r.scenario.id==='cinema-mall').every(r=>r.phases.length===1));
});

test('performance target does not hide slow first requests, fast errors, partial runs or fallbacks',()=>{
  const rows=samplingPlan().map(row=>({...row,samples:row.phases.map(phase=>({phase,ok:true,elapsedMs:phase==='first'?11000:100,fallback:row.scenario.id==='bookstore'}))}));
  let summary=summarizePerformance(rows);
  assert.equal(summary.all.within10Seconds.percent,45);assert.equal(summary.meetsSampleTarget,false);
  assert.equal(summary.first.within10Seconds.numerator,0);
  assert.equal(summary.budgetChange.within10Seconds.numerator,9);
  assert.equal(summary.withoutPreferenceFallback.attempts,14);
  rows.forEach(row=>row.samples.forEach(s=>{s.elapsedMs=100;}));
  assert.equal(summarizePerformance(rows).meetsSampleTarget,true);
  rows[0].samples[0].elapsedMs=10000.1;
  rows[1].samples[0].elapsedMs=10000.1;
  assert.equal(summarizePerformance(rows).meetsSampleTarget,false,'do not round just-over-10s into a pass');
  rows[0].samples[0].ok=false;
  assert.equal(summarizePerformance(rows).meetsSampleTarget,false);
  assert.equal(summarizePerformance(rows.slice(1)).meetsSampleTarget,false);
});

test('HTTP runner stops after a provider failure but preserves the failed sample and cancels its own activity',async()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'meetpoint-issue105-failure-'));
  const store=openStore(':memory:');
  const accounts=['host','member'].map(role=>({username:`failed_${role}`,password:'test-password-123'}));
  accounts.forEach(account=>store.register(account));
  const provider={search:async(keyword,center)=>{
    if(center)throw Object.assign(Error('upstream secret must not be recorded'),{code:'MAP_QUOTA_EXCEEDED'});
    return [{provider:'amap',placeId:keyword,name:keyword,lng:121.5,lat:31.29}];
  }};
  const server=createServer(store,provider);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const report=await runPerformance({baseUrl:`http://127.0.0.1:${server.address().port}`,accounts,
      output:path.join(directory,'report.json'),onProgress:()=>{}});
    assert.equal(report.stoppedEarly,true);assert.equal(report.runs.length,1);
    assert.equal(report.runs[0].cleanup,'cancelled');assert.deepEqual(report.logout,['ok','ok']);
    assert.equal(report.summary.all.failures,1);assert.equal(report.summary.meetsSampleTarget,false);
    assert.equal(report.runs[0].samples[0].error.code,'MAP_QUOTA_EXCEEDED');
    assert.ok(!JSON.stringify(report).includes('upstream secret'));
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));store.close();fs.rmSync(directory,{recursive:true,force:true});}
});

test('20-sample HTTP runner changes budgets, approves new rounds, logs out and keeps credentials out of reports',async()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'meetpoint-issue105-'));
  const output=path.join(directory,'report.json');
  const store=openStore(':memory:');
  const accounts=['host','member'].map(role=>({username:`perf_${role}`,password:`private-${role}-password-123`}));
  accounts.forEach(account=>store.register(account));
  const provider=createAmap({key:'private-test-map-key',qps:20,fetchImpl:async url=>{
    let body;
    if(url.pathname.includes('/place/')){
      const keyword=url.searchParams.get('keywords');
      const pois=/大学/.test(keyword)?[{id:keyword,name:keyword,type:'科教文化服务',location:keyword.includes('同济')?'121.5,31.29':'121.51,31.29'}]:fixturePois(keyword).slice(0,3);
      body={status:'1',pois};
    }else body={status:'1',route:{paths:[{duration:'600',distance:'500'}],transits:[{duration:'900',distance:'1800',cost:'4'}]}};
    return {ok:true,status:200,json:async()=>body};
  }});
  const server=createServer(store,provider);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const options={baseUrl:`http://127.0.0.1:${server.address().port}`,accounts,output,onProgress:()=>{}};
    const report=await runPerformance(options);
    assert.equal(report.summary.recordedRequests,20);assert.equal(report.summary.meetsSampleTarget,true);
    assert.ok(report.runs.every(row=>row.cleanup==='cancelled'));
    assert.deepEqual(report.logout,['ok','ok']);
    for(const row of report.runs)for(const sample of row.samples){
      assert.match(sample.serverTiming,/search;dur=/);
      assert.equal(sample.round,sample.phase==='first'?1:2);
      assert.equal(sample.budget[0],row.scenario.budget[0]+(sample.phase==='budget-change'?1:0));
      assert.deepEqual(sample.metrics.budgetViolations,[]);
    }
    const source=fs.readFileSync(output,'utf8');
    for(const value of [...accounts.flatMap(a=>[a.username,a.password]),'private-test-map-key','Bearer ','"token"','"code"'])assert.ok(!source.includes(value),value);
    await assert.rejects(runPerformance(options),{code:'EEXIST'});
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));store.close();fs.rmSync(directory,{recursive:true,force:true});}
});
