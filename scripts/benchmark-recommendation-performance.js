'use strict';
// Diagnostic only: simulated provider HTTP latency, real default pacing/cache and
// recommendation code. This is NOT evidence of the deployed NFR-03 pass rate.
const fs=require('node:fs'),path=require('node:path');
const {parseArgs}=require('node:util');
const {randomUUID}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const {samplingPlan,summarizePerformance}=require('./verify-recommendation-performance');
const {measureRecommendation}=require('../recommendation-metrics');
function fixturePois(keyword){
  const kinds={咖啡厅:['coffee','咖啡厅',30,'餐饮服务;咖啡厅'],图书馆:['library','图书馆',null,'科教文化服务;图书馆'],
    火锅:['hotpot','火锅店',80,'餐饮服务;火锅店'],书店:['bookstore','书店',null,'购物服务;图书销售'],
    电影院:['cinema','电影院',50,'体育休闲服务;影剧院;电影院'],影城:['cinema','电影院',50,'体育休闲服务;影剧院;电影院'],
    商场:['mall','购物中心',null,'购物服务;商场']};
  const [kind,name,cost,type]=kinds[keyword]||kinds.咖啡厅;
  return Array.from({length:20},(_,i)=>({id:`${kind}-${i}`,name:`模拟${name}${i}`,type,
    location:`${121.505+i*.001},${31.29+(kind==='library'?0.01:0)}`,
    biz_ext:{cost:cost===null?'':String(cost),rating:'4.5'}}));
}
async function benchmark(directory,{latencyMs=120,onProgress=console.log}={}){
  const {createAmap}=require(path.resolve(directory,'amap'));
  const {recommend}=require(path.resolve(directory,'recommendation'));
  const runs=[];
  for(const {scenario,repeat,phases} of samplingPlan()){
    // A new provider for every activity guarantees an empty data cache. Budget
    // changes reuse that provider, never an already-computed recommendation.
    const provider=createAmap({key:randomUUID(),qps:2,fetchImpl:async(url,{signal})=>{
      await delay(latencyMs,undefined,{signal});
      const body=url.pathname.includes('/place/')?{status:'1',pois:fixturePois(url.searchParams.get('keywords'))}:
        {status:'1',route:{paths:[{duration:'1200',distance:'1500'}],transits:[{duration:'900',distance:'1800',cost:'4',segments:[]}]}};
      return {ok:true,status:200,json:async()=>body};
    }});
    const a={type:scenario.type,round:0,members:scenario.preferences.map((preferences,i)=>({id:String(i),
      origin:{lng:121.5+i*.01,lat:31.29},modes:scenario.modes,preferences,
      ...(scenario.detail?{preferenceSelections:preferences,preferenceDetail:scenario.detail}:{}),
      budgetMin:scenario.budget[0],budgetMax:scenario.budget[1]}))};
    const row={scenario,repeat,samples:[]};runs.push(row);
    for(const phase of phases){
      if(phase==='budget-change'){a.members[1].budgetMin+=1;a.round++;}
      const sample={phase,startedAt:new Date().toISOString()};const start=performance.now();
      const result=await measureRecommendation(()=>recommend(a,provider),metrics=>{sample.metrics=metrics;});
      sample.elapsedMs=Math.round(performance.now()-start);sample.ok=result.candidates.length>0;
      sample.candidateIds=result.candidates.map(p=>p.placeId);sample.groups=result.groups;
      sample.warnings=result.warnings;sample.fallback=result.warnings.some(w=>/备选|扩大搜索|不保证满足原偏好/.test(w));
      row.samples.push(sample);onProgress(`${path.basename(directory)} ${scenario.id} ${repeat} ${phase}: ${sample.elapsedMs}ms`);
    }
  }
  return {runs,summary:summarizePerformance(runs)};
}
async function main(){
  const {values}=parseArgs({options:{baseline:{type:'string'},output:{type:'string'},help:{type:'boolean'}}});
  if(values.help){console.log('node scripts/benchmark-recommendation-performance.js --output NEW.json [--baseline BASELINE_DIRECTORY]');return;}
  if(!values.output)throw Error('需要 --output，保留逐次模拟记录');
  const report={simulated:true,startedAt:new Date().toISOString(),qps:2,upstreamLatencyMs:120,
    scope:'In-process recommend(), not HTTP or production. Each first request has a fresh provider cache. Same 20-request plan; baseline telemetry is unavailable unless its code is instrumented.'};
  fs.mkdirSync(path.dirname(path.resolve(values.output)),{recursive:true});
  fs.writeFileSync(values.output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  if(values.baseline){report.before=await benchmark(path.resolve(values.baseline));fs.writeFileSync(values.output,JSON.stringify(report,null,2)+'\n');}
  report.after=await benchmark(path.join(__dirname,'..'));
  report.finishedAt=new Date().toISOString();fs.writeFileSync(values.output,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({before:report.before?.summary,after:report.after.summary},null,2));
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={fixturePois,benchmark};
