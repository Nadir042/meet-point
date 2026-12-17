'use strict';
// Runs the deployed HTTP workflow. No AMAP_KEY, database access or mock provider.
// Creates labelled guest activities and cancels only those activities afterwards.
const fs = require('node:fs');
const path = require('node:path');
const {createHash, randomUUID} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {parseArgs} = require('node:util');

// Independent, intentionally narrow name/category checks; not user satisfaction scores.
const checks = {
  coffee: /咖啡|图书馆/i, hotpot: /火锅/i, cinema: /电影院|影城/i,
  mall: /商场|购物中心/i, bookstore: /书店|书城|书局|图书销售/i
};
const scenarios = [
  {id:'coffee', type:'线下会面', preferences:[['学习讨论'],['学习讨论']], expected:['coffee'], modes:['步行'], budget:[0,100]},
  {id:'hotpot', type:'聚餐', preferences:[['火锅'],['火锅']], expected:['hotpot'], modes:['公共交通'], budget:[50,150]},
  {id:'cinema-mall', type:'休闲娱乐', preferences:[['电影院'],['商场']], expected:['cinema','mall'], modes:['步行'], budget:[0,200]},
  {id:'bookstore', type:'线下会面', preferences:[['其他'],['其他']], detail:'安静的书店', expected:['bookstore'], modes:['步行'], budget:[0,100]},
  {id:'unrestricted', type:'休闲娱乐', preferences:[['电影院'],['不限']], expected:['cinema'], modes:['步行'], budget:[0,200]},
  {id:'four-multimode', type:'线下会面', preferences:Array.from({length:4},()=>['学习讨论']), expected:['coffee'], modes:['步行','公共交通'], budget:[0,100]}
];
const landmarks = ['同济大学四平路校区','复旦大学邯郸校区','上海财经大学国定路校区','五角场万达广场'];
const ratio = (numerator, denominator) => ({numerator,denominator,percent:denominator?Math.round(numerator/denominator*10000)/100:null});
const known = p => p.venueCostStatus === 'known' && typeof p.venueCost === 'number' && Number.isFinite(p.venueCost) && p.venueCost >= 0;
function metrics(candidates, scenario) {
  const matches = p => scenario.expected.filter(key=>checks[key].test(`${p.name} ${p.category}`));
  // A cinema named "XX购物中心店" is not evidence of a shopping-mall POI.
  const categoryMatches = p => scenario.expected.filter(key=>checks[key].test(p.category||''));
  return {
    priceCoverage:ratio(candidates.filter(known).length,candidates.length),
    preferenceHit:ratio(candidates.filter(p=>matches(p).length).length,candidates.length),
    preferenceCoverage:ratio(scenario.expected.filter(key=>candidates.some(p=>matches(p).includes(key))).length,scenario.expected.length),
    missingPreferences:scenario.expected.filter(key=>!candidates.some(p=>matches(p).includes(key))),
    categoryPreferenceHit:ratio(candidates.filter(p=>categoryMatches(p).length).length,candidates.length),
    categoryPreferenceCoverage:ratio(scenario.expected.filter(key=>candidates.some(p=>categoryMatches(p).includes(key))).length,scenario.expected.length),
    missingCategoryPreferences:scenario.expected.filter(key=>!candidates.some(p=>categoryMatches(p).includes(key))),
    budgetViolations:candidates.filter(p=>known(p)&&(p.venueCost<scenario.budget[0]||p.venueCost>scenario.budget[1])).map(p=>p.placeId),
    invalidPriceFields:candidates.filter(p=>known(p)
      ? p.budgetStatus!=='within'||p.venueCostSource!=='amap.biz_ext.cost'
      : p.venueCost!==null||p.venueCostStatus!=='unknown'||p.budgetStatus!=='unknown').map(p=>p.placeId),
    nonAmapCandidates:candidates.filter(p=>p.provider!=='amap').map(p=>p.placeId)
  };
}
function latencyStats(samples) {
  const values=samples.filter(s=>s.ok).map(s=>s.elapsedMs).sort((a,b)=>a-b);
  const n=values.length;
  return {attempts:samples.length,successes:n,failures:samples.length-n,
    medianMs:n?(values[Math.floor((n-1)/2)]+values[Math.ceil((n-1)/2)])/2:null,
    p95Ms:n?values[Math.ceil(n*.95)-1]:null,maxMs:n?values[n-1]:null,
    within10Seconds:ratio(values.filter(v=>v<=10000).length,samples.length)};
}
function summarize(runs) {
  const result={};
  for(const id of [...new Set(runs.map(r=>r.scenario.id))]) {
    const rows=runs.filter(r=>r.scenario.id===id), samples=rows.flatMap(r=>r.samples);
    const all=samples.filter(s=>s.ok).flatMap(s=>s.candidates);
    const unique=[...new Map(all.map(p=>[p.placeId,p])).values()];
    result[id]={first:latencyStats(samples.filter(s=>s.phase==='first')),
      immediateRepeat:latencyStats(samples.filter(s=>s.phase==='immediate-repeat')),
      candidateAppearances:metrics(all,rows[0].scenario), distinctCandidates:metrics(unique,rows[0].scenario)};
  }
  return result;
}
async function main() {
  const {values}=parseArgs({options:{'base-url':{type:'string'},analyze:{type:'string'},output:{type:'string'},repeats:{type:'string',default:'3'},scenario:{type:'string'},help:{type:'boolean'}}});
  if(values.help){console.log('node scripts/verify-live-recommendations.js --base-url http://HOST --output report.json [--repeats 3] [--scenario coffee]\nOffline: --analyze report.json --output analysis.json');return;}
  if(values.analyze){
    if(values['base-url']||!values.output)throw Error('离线分析需指定 --output，不可同时指定 --base-url');
    const source=fs.readFileSync(values.analyze),report=JSON.parse(source);
    if(report.schemaVersion!==1||!report.finishedAt)throw Error('仅分析已完成的 schemaVersion=1 验证记录');
    const result={analysisType:'offline-recomputed-no-network',sourceFile:path.basename(values.analyze),
      sourceSha256:createHash('sha256').update(source).digest('hex'),analyzedAt:new Date().toISOString(),
      analyzerSha256:createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),
      summary:summarize(report.runs),samples:report.runs.flatMap(row=>row.samples.filter(s=>s.ok).map(s=>({
        scenario:row.scenario.id,repeat:row.repeat,phase:s.phase,metrics:metrics(s.candidates,row.scenario),
        groups:Object.fromEntries(Object.entries(s.groups).map(([name,group])=>[name,metrics(s.candidates.filter(p=>group.ids.includes(p.id)),row.scenario)]))
      })))};
    fs.mkdirSync(path.dirname(path.resolve(values.output)),{recursive:true});
    fs.writeFileSync(values.output,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
    console.log(`Offline analysis: ${result.samples.length} successful samples`);return;
  }
  if(!values['base-url']||!values.output)throw Error('必须指定 --base-url 和 --output；该命令会在目标环境创建验收活动。');
  const base=new URL(values['base-url']);
  if(!['http:','https:'].includes(base.protocol)||base.username||base.password||base.search||base.hash)throw Error('服务地址无效');
  const repeats=Number(values.repeats);
  if(!Number.isInteger(repeats)||repeats<1||repeats>10)throw Error('repeats 必须为 1—10');
  const selected=scenarios.filter(s=>!values.scenario||s.id===values.scenario);
  if(!selected.length)throw Error('未知场景');
  const output=path.resolve(values.output);
  if(fs.existsSync(output))throw Error('输出文件已存在，请使用新的文件名以保留原始证据');
  fs.mkdirSync(path.dirname(output),{recursive:true});
  const report={schemaVersion:1,startedAt:new Date().toISOString(),baseUrl:base.href,
    runnerRevision:execFileSync('git',['rev-parse','HEAD'],{cwd:path.join(__dirname,'..'),encoding:'utf8'}).trim(),
    runnerSha256:createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),
    scope:'Deployed HTTP API; first is not proven cold; immediate-repeat is not guaranteed fully cached. Backend revision/QPS/MAP_MOCK cannot be inspected through this API.',
    preferenceDefinition:'Independent name/category checks only; quietness, service quality and subjective satisfaction are not verified.',
    deploymentAssets:[],runs:[]};
  const save=()=>{report.summary=summarize(report.runs);fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');};
  async function api(route,{method='GET',body,token,guest}={}) {
    const response=await fetch(new URL(route,base),{method,redirect:'error',signal:AbortSignal.timeout(320000),
      headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:`Bearer ${token}`} : {}),...(guest?{'X-Guest-Identity':guest}:{})},body:body?JSON.stringify(body):undefined});
    let payload;
    try{payload=await response.json();}catch{throw Object.assign(Error(`HTTP ${response.status}: 非 JSON 响应`),{code:'INVALID_HTTP_RESPONSE',status:response.status});}
    if(!response.ok||payload.success===false)throw Object.assign(Error(payload.error?.message||'API 请求失败'),{code:payload.error?.code||payload.code||'HTTP_ERROR',status:response.status});
    return payload.success===true?payload.data:payload;
  }
  // Public assets identify observed frontend content, not the private backend commit.
  for(const name of ['core.js','app.js']) {
    const response=await fetch(new URL('/'+name,base),{redirect:'error',signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw Error(`部署入口检查失败：${response.status}`);
    const source=await response.text(), normalize=s=>s.replace(/\r\n/g,'\n');
    const digest=s=>createHash('sha256').update(normalize(s)).digest('hex');
    report.deploymentAssets.push({name,normalizedSha256:digest(source),matchesWorkspace:digest(source)===digest(fs.readFileSync(path.join(__dirname,'..',name),'utf8'))});
  }
  save();
  const origins=[];
  for(let repeat=1;repeat<=repeats;repeat++) for(const scenario of selected) {
    const row={scenario,repeat,startedAt:new Date().toISOString(),samples:[],cleanup:'pending'};
    report.runs.push(row);save();
    let host;
    try {
      const identity=await api('/api/guest/presence',{method:'POST',body:{}});
      host=await api('/api/activities',{method:'POST',guest:identity.token,body:{title:`验收89-${scenario.id}-${repeat}`,nickname:'验收89发起者',type:scenario.type,requestId:randomUUID()}});
      const id=host.activity.id;row.activityId=id;
      const members=[host];
      for(let i=1;i<scenario.preferences.length;i++) {
        const guest=await api('/api/guest/presence',{method:'POST',body:{}});
        members.push(await api('/api/activities/join',{method:'POST',guest:guest.token,body:{code:host.activity.code,nickname:`验收89成员${i+1}`}}));
      }
      for(let i=0;i<members.length;i++) {
        if(!origins[i]) {
          const found=await api('/api/locations/search?'+new URLSearchParams({keyword:landmarks[i],city:'上海'}),{token:host.token});
          origins[i]=found.items.find(p=>p.provider==='amap'&&Number.isFinite(p.lng)&&Number.isFinite(p.lat));
          if(!origins[i])throw Error('未返回有效高德出发地');
        }
        await api(`/api/activities/${id}/requirements`,{method:'PUT',token:members[i].token,body:{origin:origins[i],modes:scenario.modes,preferences:scenario.preferences[i],preferenceDetail:scenario.detail||'',budgetMin:scenario.budget[0],budgetMax:scenario.budget[1],shared:true}});
      }
      row.origins=origins.slice(0,members.length);
      let activity;
      for(const phase of ['first','immediate-repeat']) {
        let action={action:'recommend'};
        if(phase==='immediate-repeat') {
          const request=await api(`/api/activities/${id}/actions`,{method:'POST',token:members[1].token,body:{action:'request',data:{round:activity.round,reason:'Issue 89 验收：相同需求立即重复推荐'}}});
          const pending=request.activity.requests.find(r=>r.round===activity.round&&r.status==='pending');
          if(!pending)throw Error('未找到重新推荐申请');
          action={action:'review-request',data:{requestId:pending.id,decision:'approved'}};
        }
        const sample={phase,startedAt:new Date().toISOString()},start=performance.now();
        row.samples.push(sample);
        try {
          const result=await api(`/api/activities/${id}/actions`,{method:'POST',token:host.token,body:action});
          sample.elapsedMs=Math.round(performance.now()-start);activity=result.activity;
          sample.ok=true;sample.round=activity.round;sample.warnings=activity.warnings||[];
          sample.candidates=activity.candidates.map(p=>({id:p.id,provider:p.provider,placeId:p.placeId,name:p.name,category:p.category,typecode:p.typecode,
            venueCost:p.venueCost,venueCostStatus:p.venueCostStatus,venueCostSource:p.venueCostSource,budgetStatus:p.budgetStatus,
            dimensions:p.dimensions,reasons:p.reasons,routeSummary:p.routeSummary,
            routes:(p.routes||[]).map(({mode,minutes,distanceMeters,cost,costStatus,costSource})=>({mode,minutes,distanceMeters,cost,costStatus,costSource}))}));
          sample.metrics=metrics(sample.candidates,scenario);
          sample.groups=Object.fromEntries(Object.entries(activity.groups).map(([name,ids])=>{
            const candidates=ids.map(id=>sample.candidates.find(p=>p.id===id)).filter(Boolean);
            return [name,{ids,metrics:metrics(candidates,scenario)}];
          }));
          console.log(`${scenario.id} ${repeat} ${phase}: ${sample.elapsedMs}ms, candidates=${sample.candidates.length}, price=${sample.metrics.priceCoverage.percent}%, preference=${sample.metrics.preferenceHit.percent}%`);
        }catch(error){sample.ok=false;sample.elapsedMs=Math.round(performance.now()-start);sample.error={code:error.code||error.name,status:error.status};throw error;}
        finally{save();}
      }
    }catch(error){row.error={code:error.code||error.name,status:error.status};console.error(`${scenario.id} ${repeat}: ${row.error.code}`);}
    finally {
      if(host)try {
        const result=await api(`/api/activities/${host.activity.id}/actions`,{method:'POST',token:host.token,body:{action:'cancel'}});
        row.cleanup=result.activity.status==='cancelled'?'cancelled':'unexpected-state';
      }catch(error){row.cleanup='failed';row.cleanupError={code:error.code||error.name,status:error.status};}
      else row.cleanup='no-activity-created';
      row.finishedAt=new Date().toISOString();save();
    }
    // Avoid consuming further quota when a deployment or provider fails.
    if(row.error){report.stoppedEarly=true;report.finishedAt=new Date().toISOString();save();process.exitCode=1;return;}
  }
  report.finishedAt=new Date().toISOString();save();
  if(report.runs.some(r=>r.cleanup!=='cancelled'))process.exitCode=1;
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={metrics,latencyStats,summarize,scenarios};
