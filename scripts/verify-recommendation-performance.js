'use strict';
// Issue #105: two existing test accounts, 11 first requests + 9 budget-change
// approvals, serial execution. Credentials stay in memory and never enter reports.
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID,createHash}=require('node:crypto');
const {parseArgs}=require('node:util');
const {scenarios,metrics,latencyStats}=require('./verify-live-recommendations');
function samplingPlan(){
  return ['cinema-mall','coffee','hotpot','bookstore'].flatMap(id=>
    Array.from({length:id==='cinema-mall'?2:3},(_,i)=>({
      scenario:scenarios.find(s=>s.id===id),repeat:i+1,
      phases:id==='cinema-mall'?['first']:['first','budget-change']
    })));
}
function summarizePerformance(runs){
  const samples=runs.flatMap(row=>row.samples);
  const successful=samples.filter(s=>s.ok);
  const normal=successful.filter(s=>!s.fallback);
  return {
    expectedRequests:20,recordedRequests:samples.length,
    first:latencyStats(samples.filter(s=>s.phase==='first')),
    budgetChange:latencyStats(samples.filter(s=>s.phase==='budget-change')),
    all:latencyStats(samples),successful:latencyStats(successful),
    withoutPreferenceFallback:latencyStats(normal),
    scenarios:Object.fromEntries([...new Set(runs.map(r=>r.scenario.id))].map(id=>{
      const rows=runs.filter(r=>r.scenario.id===id).flatMap(r=>r.samples);
      return [id,{first:latencyStats(rows.filter(s=>s.phase==='first')),budgetChange:latencyStats(rows.filter(s=>s.phase==='budget-change'))}];
    })),
    // Do not call a partial run, fast errors or empty candidates a passing run.
    meetsSampleTarget:samples.length===20&&successful.length===20&&successful.filter(s=>s.elapsedMs<=10000).length>=19
  };
}
async function runPerformance({baseUrl,accounts,output,backendRevision=null,onProgress=console.log}){
  const base=new URL(baseUrl);
  if(!['http:','https:'].includes(base.protocol)||base.username||base.password||base.search||base.hash)throw Error('服务地址无效');
  if(!Array.isArray(accounts)||accounts.length!==2||accounts.some(a=>!a.username||!a.password)||accounts[0].username===accounts[1].username)
    throw Error('需要两个独立测试账号，通过 ISSUE105_HOST_USERNAME/PASSWORD 和 ISSUE105_MEMBER_USERNAME/PASSWORD 提供');
  const report={schemaVersion:1,issue:105,startedAt:new Date().toISOString(),baseUrl:base.href,
    runnerSha256:createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),
    backendRevision:{value:backendRevision,source:backendRevision?'operator-supplied; verify against deployment logs':'unknown'},
    scope:'Real HTTP requests; first means a new activity, not proven cold cache. No cache reset, mocks or injected faults in this runner. Verify server MAP_MOCK/QPS separately.',
    runs:[]};
  fs.mkdirSync(path.dirname(path.resolve(output)),{recursive:true});
  fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  const save=()=>{report.summary=summarizePerformance(report.runs);fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');};
  async function api(route,{method='GET',body,token,onTiming}={}){
    const response=await fetch(new URL(route,base),{method,redirect:'error',signal:AbortSignal.timeout(320000),
      headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:`Bearer ${token}`}:{})},
      body:body?JSON.stringify(body):undefined});
    const payload=await response.json();
    onTiming?.(response.headers.get('server-timing'));
    if(!response.ok||payload.success===false)throw Object.assign(Error('验收请求失败'),{code:payload.error?.code||'HTTP_ERROR',status:response.status});
    return payload.success===true?payload.data:payload;
  }
  const tokens=[];
  try{
    for(const account of accounts)tokens.push((await api('/api/account/login',{method:'POST',body:account})).token);
    const origins=[];
    for(const keyword of ['同济大学四平路校区','复旦大学邯郸校区']){
      const found=await api('/api/locations/search?'+new URLSearchParams({keyword,city:'上海'}),{token:tokens[0]});
      const origin=found.items.find(p=>p.provider==='amap'&&Number.isFinite(p.lng)&&Number.isFinite(p.lat));
      if(!origin)throw Object.assign(Error('无有效高德公共起点'),{code:'INVALID_ORIGIN'});
      origins.push(origin);
    }
    for(const {scenario,repeat,phases} of samplingPlan()){
      const row={scenario,repeat,startedAt:new Date().toISOString(),samples:[],cleanup:'pending'};
      report.runs.push(row);save();
      let activityId;
      try{
        const created=await api('/api/activities',{method:'POST',token:tokens[0],body:{title:`验收105-${scenario.id}-${repeat}`,
          nickname:'验收105发起者',type:scenario.type,requestId:randomUUID()}});
        activityId=created.activity.id;row.activityId=activityId;
        await api('/api/activities/join',{method:'POST',token:tokens[1],body:{code:created.activity.code,nickname:'验收105成员'}});
        const requirements=origins.map((origin,i)=>({origin,modes:scenario.modes,preferences:scenario.preferences[i],
          preferenceDetail:scenario.detail||'',budgetMin:scenario.budget[0],budgetMax:scenario.budget[1],shared:false}));
        for(let i=0;i<2;i++)await api(`/api/activities/${activityId}/requirements`,{method:'PUT',token:tokens[i],body:requirements[i]});
        row.origins=origins;let activity;
        for(const phase of phases){
          let action={action:'recommend'};
          let effectiveScenario=scenario;
          if(phase==='budget-change'){
            requirements[1].budgetMin+=1;
            await api(`/api/activities/${activityId}/requirements`,{method:'PUT',token:tokens[1],body:requirements[1]});
            effectiveScenario={...scenario,budget:[requirements[1].budgetMin,scenario.budget[1]]};
            const requested=await api(`/api/activities/${activityId}/actions`,{method:'POST',token:tokens[1],body:{
              action:'request',data:{round:activity.round,reason:'Issue 105 验收：预算下限增加 1 元后再次推荐'}}});
            const pending=requested.activity.requests.find(r=>r.round===activity.round&&r.status==='pending');
            if(!pending)throw Object.assign(Error('未找到审批申请'),{code:'MISSING_REQUEST'});
            action={action:'review-request',data:{requestId:pending.id,decision:'approved'}};
          }
          const sample={phase,startedAt:new Date().toISOString(),budget:effectiveScenario.budget};
          row.samples.push(sample);const start=performance.now();
          try{
            const result=await api(`/api/activities/${activityId}/actions`,{method:'POST',token:tokens[0],body:action,
              onTiming:header=>{sample.serverTiming=header;}});
            sample.elapsedMs=performance.now()-start;activity=result.activity;
            sample.candidates=activity.candidates.map(p=>({id:p.id,provider:p.provider,placeId:p.placeId,name:p.name,category:p.category,typecode:p.typecode,
              venueCost:p.venueCost,venueCostStatus:p.venueCostStatus,venueCostSource:p.venueCostSource,budgetStatus:p.budgetStatus,
              dimensions:p.dimensions,routeSummary:p.routeSummary,reasons:p.reasons}));
            sample.ok=sample.candidates.length>0;sample.round=activity.round;sample.groups=activity.groups;
            sample.warnings=activity.warnings||[];
            sample.fallback=sample.warnings.some(w=>/备选|扩大搜索|不保证满足原偏好/.test(w));
            sample.metrics=metrics(sample.candidates,effectiveScenario);
            if(!sample.ok)throw Object.assign(Error('空候选不计正常成功'),{code:'EMPTY_CANDIDATES'});
            onProgress(`${scenario.id} ${repeat} ${phase}: ${sample.elapsedMs.toFixed(1)}ms`);
          }catch(error){sample.ok=false;sample.elapsedMs=performance.now()-start;sample.error={code:error.code||error.name,status:error.status};throw error;}
          finally{save();}
        }
      }catch(error){row.error={code:error.code||error.name,status:error.status};}
      finally{
        if(activityId)try{
          const cancelled=await api(`/api/activities/${activityId}/actions`,{method:'POST',token:tokens[0],body:{action:'cancel'}});
          row.cleanup=cancelled.activity.status==='cancelled'?'cancelled':'unexpected-state';
        }catch(error){row.cleanup='failed';row.cleanupError={code:error.code||error.name,status:error.status};}
        else row.cleanup='no-activity-created';
        row.finishedAt=new Date().toISOString();save();
      }
      if(row.error||row.cleanup!=='cancelled'){report.stoppedEarly=true;break;}
    }
  }catch(error){report.setupError={code:error.code||error.name,status:error.status};}
  finally{
    report.logout=[];
    for(const token of tokens)try{await api('/api/account/logout',{method:'POST',token,body:{}});report.logout.push('ok');}
    catch{report.logout.push('failed');}
    report.finishedAt=new Date().toISOString();save();
  }
  return report;
}
async function main(){
  const {values}=parseArgs({options:{'base-url':{type:'string'},output:{type:'string'},'backend-revision':{type:'string'},help:{type:'boolean'}}});
  if(values.help){console.log('node scripts/verify-recommendation-performance.js --base-url https://HOST --output NEW.json [--backend-revision DEPLOYED_SHA]\nUse two existing test accounts via ISSUE105_HOST_USERNAME/PASSWORD and ISSUE105_MEMBER_USERNAME/PASSWORD. Creates and cancels 11 labelled test activities; consumes real map quota.');return;}
  if(!values['base-url']||!values.output)throw Error('必须指定 --base-url 和新的 --output 文件');
  const report=await runPerformance({baseUrl:values['base-url'],output:values.output,backendRevision:values['backend-revision'],accounts:
    ['HOST','MEMBER'].map(role=>({username:process.env[`ISSUE105_${role}_USERNAME`],password:process.env[`ISSUE105_${role}_PASSWORD`]}))});
  console.log(JSON.stringify(report.summary,null,2));
  if(!report.summary.meetsSampleTarget||report.runs.some(r=>r.cleanup!=='cancelled')||report.logout.includes('failed'))process.exitCode=1;
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={samplingPlan,summarizePerformance,runPerformance};
