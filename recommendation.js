'use strict';
const {createHash}=require('node:crypto');
const {policies,suitable,searchTerms,customSearchTerms,matches:matchesPreference}=require('./place-policy');
const {OPTIONS,memberModes,memberPreferences,memberPreferenceSelection,memberBudget}=require('./core');
const {addMetric,timed}=require('./recommendation-metrics');
const INITIAL_ROUTE_CANDIDATES=6;
const fail = (code, message, retryable = false) => Object.assign(new Error(message), { code, retryable });
const valid = p => p && Number.isFinite(p.lng) && Number.isFinite(p.lat) && Math.abs(p.lng) <= 180 && Math.abs(p.lat) <= 90;
const distance = (a,b) => Math.hypot((a.lng-b.lng)*Math.cos(a.lat*Math.PI/180)*111320,(a.lat-b.lat)*111320);
const score = n => Math.round(Math.max(0,Math.min(10,n))*10)/10;
const FAIRNESS_HALF_SCORE_MINUTES = 30;
const CONVENIENCE_HALF_SCORE_MINUTES = 90;
const TRANSFER_PENALTY_MINUTES = 9;
const travelScore = (minutes, halfScoreMinutes) => score(10 * 2 ** (-minutes / halfScoreMinutes));
const venueCost = p => p.venueCostStatus==='known'&&Number.isFinite(p.venueCost)&&p.venueCost>=0?p.venueCost:null;
function memberSearchPreferences(member,type){
  const explicit=Array.isArray(member.preferenceSelections);
  const saved=explicit?member.preferenceSelections:memberPreferences(member);
  const options=OPTIONS[type]||[];
  const presets=saved.filter(p=>options.includes(p)&&p!=='不限'&&p!=='其他');
  const details=explicit
    ? [memberPreferenceSelection(member,type).detail]
    : saved.filter(p=>!options.includes(p));
  const custom=details.flatMap(customSearchTerms);
  return {presets,custom,unrestricted:saved.includes('不限')};
}
function budgetStatus(activity,p){
  const cost=venueCost(p),budgets=activity.members.map(memberBudget).filter(Boolean);
  if(cost===null)return 'unknown';
  if(budgets.some(b=>cost<b.min||cost>b.max))return 'outside';
  return budgets.length===activity.members.length?'within':'unverified';
}
function candidateNotes(activity,p,preferences){
  const cost=venueCost(p),matched=preferences.filter(preference=>matchesPreference(p,preference));
  return [cost===null?'地点人均消费未知，无法确认是否符合预算':
    `高德参考人均消费 ${cost} 元（不含交通费），${budgetStatus(activity,p)==='within'?'位于各成员填写的预算区间内':'部分成员预算未提供'}，实际消费以商家为准`,
    ...(matched.length?[`类别或名称匹配偏好：${matched.join('、')}`]:[])];
}
// Reserve a match per preference; prefer verified budgets, then nearer places.
const budgetPriority = (a,b) => Number(a.budgetStatus!=='within')-Number(b.budgetStatus!=='within');
function shortlist(places,preferences,center){
  const sorted=[...places].sort((a,b)=>budgetPriority(a,b)||distance(a,center)-distance(b,center)||a.placeId.localeCompare(b.placeId));
  const selected=new Set();
  for(const preference of preferences){
    if(selected.size>=10)break;
    if([...selected].some(p=>matchesPreference(p,preference)))continue;
    const match=sorted.find(p=>matchesPreference(p,preference));
    if(match)selected.add(match);
  }
  for(const p of sorted){if(selected.size>=10)break;selected.add(p);}
  return [...selected];
}
function rank(activity, places, round, selections=activity.members.map(m=>memberSearchPreferences(m,activity.type))) {
  const preferences=[...new Set(selections.flatMap(({presets,custom})=>[...presets,...custom]))];
  const pool = places.map(p => {
    const times = p.routes.map(r=>r.minutes), minMinutes=Math.min(...times), maxMinutes=Math.max(...times);
    const averageMinutes=times.reduce((a,b)=>a+b,0)/times.length, gapMinutes=maxMinutes-minMinutes;
    const variance=times.reduce((sum,minutes)=>sum+(minutes-averageMinutes)**2,0)/times.length;
    const standardDeviationMinutes=Math.sqrt(variance);
    const maxAdjustedMinutes=Math.max(...p.routes.map(route=>route.minutes + (route.transfers || 0) * TRANSFER_PENALTY_MINUTES));
    const matches=selections.map(({presets,custom,unrestricted})=>{
      if(unrestricted)return p.rating==null?null:score(p.rating*2);
      const terms=[...presets,...custom];
      return terms.length?(terms.some(preference=>matchesPreference(p,preference))?10:4):null;
    }).filter(Number.isFinite);
    const dimensions={
      fairness:travelScore(standardDeviationMinutes,FAIRNESS_HALF_SCORE_MINUTES),
      time:score(10-averageMinutes/9),
      preference:matches.length?score(matches.reduce((a,b)=>a+b,0)/matches.length):null,
      convenience:travelScore(maxAdjustedMinutes,CONVENIENCE_HALF_SCORE_MINUTES)
    };
    const routeSummary={averageMinutes,minMinutes,maxMinutes,gapMinutes,standardDeviationMinutes,maxAdjustedMinutes};
    const values=Object.values(dimensions).filter(Number.isFinite);
    return {...p,venueCost:venueCost(p),venueCostStatus:venueCost(p)===null?'unknown':'known',budgetStatus:budgetStatus(activity,p),id:`c_${round}_${p.placeId}`,round,average:Math.round(averageMinutes),gap:gapMinutes,area:p.address,subtitle:p.category,line:'高德路线',illustration:'building',x:50,y:50,routeSummary,dimensions,score:score(values.reduce((a,b)=>a+b,0)/values.length),reasons:[gapMinutes<=12?'全体成员预计出行时间较接近':'已综合比较全体成员的出行时间', ...(dimensions.preference>=8?['地点类别或名称较符合成员偏好']:[]),...(dimensions.convenience>=7?['整体出行较方便']:[]),...candidateNotes(activity,p,preferences),'评分按可获取的有效维度等权计算']};
  }).sort((a,b)=>budgetPriority(a,b)||b.score-a.score||a.placeId.localeCompare(b.placeId));
  pool.forEach((p,i)=>p.overallRank=i+1);
  // Compare travel metrics before rounding the scores shown in the UI.
  const compare={
    fairness:(a,b)=>a.routeSummary.standardDeviationMinutes-b.routeSummary.standardDeviationMinutes||a.gap-b.gap,
    preference:(a,b)=>(b.dimensions.preference??-1)-(a.dimensions.preference??-1),
    convenience:(a,b)=>a.routeSummary.maxAdjustedMinutes-b.routeSummary.maxAdjustedMinutes||
      a.routeSummary.averageMinutes-b.routeSummary.averageMinutes
  };
  const groups=Object.fromEntries(Object.entries(compare).map(([group,metric])=>[
    group,[...pool].sort((a,b)=>budgetPriority(a,b)||metric(a,b)||b.score-a.score||a.placeId.localeCompare(b.placeId))
      .slice(0,3).map(p=>p.id)
  ]));
  const ids=new Set(Object.values(groups).flat());
  return {round,groups,candidates:pool.filter(p=>ids.has(p.id)),warnings:pool.length<3?['可用候选不足三个，已返回实际数量']:[]};
}
async function recommend(activity, provider) {
  if(activity.members.length<2||activity.members.length>10||!activity.members.every(m=>valid(m.origin))) throw fail('INSUFFICIENT_ORIGINS','需要 2—10 名成员提交有效出发地');
  const ranges=activity.members.map(memberBudget).filter(Boolean);
  if(activity.members.some(m=>(m.budgetMin!==undefined||m.budgetMax!==undefined||m.budget!==undefined)&&!memberBudget(m)))
    throw fail('INVALID_BUDGET','请检查成员预算区间：0 ≤ 下限 ≤ 上限 ≤ 5000');
  if(ranges.length&&Math.max(...ranges.map(r=>r.min))>Math.min(...ranges.map(r=>r.max)))
    throw fail('BUDGET_CONFLICT','成员预算区间没有交集，请协商调整后重新推荐');
  const center={lng:activity.members.reduce((s,m)=>s+m.origin.lng,0)/activity.members.length,lat:activity.members.reduce((s,m)=>s+m.origin.lat,0)/activity.members.length};
  const selections=activity.members.map(m=>memberSearchPreferences(m,activity.type));
  const customKeywords=[...new Set(selections.flatMap(p=>p.custom))];
  const preferences=[...new Set([...customKeywords,...selections.flatMap(p=>p.presets)])];
  const keywords=[...new Set(preferences.flatMap(searchTerms))];
  const keyword=keywords.join('|')||policies[activity.type]?.keyword;
  const eligible=p=>valid(p)&&suitable(p,activity.type,customKeywords);
  let found=await timed('searchMs',()=>provider.search(keyword,center)),broadened=false;
  if(!found.some(eligible)&&keyword!==policies[activity.type]?.keyword){found=await timed('searchMs',()=>provider.search(policies[activity.type]?.keyword,center));broadened=true;}
  const unique=[];
  for(const p of found) if(eligible(p)&&!unique.some(q=>p.placeId&&q.placeId===p.placeId||p.name===q.name&&distance(p,q)<50)) unique.push({...p,placeId:p.placeId||'geo_'+createHash('sha256').update(p.name+'|'+p.lng.toFixed(5)+'|'+p.lat.toFixed(5)).digest('hex').slice(0,16)});
  if(!unique.length) throw fail('NO_CANDIDATES','没有搜索到适合的地点');
  // Filter costs before expensive routes. Unknown is never treated as zero.
  const affordable=unique.map(p=>({...p,budgetStatus:budgetStatus(activity,p)})).filter(p=>p.budgetStatus!=='outside');
  if(!affordable.length)throw fail('NO_CANDIDATES','已知消费的候选地点均不在共同预算区间内，请调整预算或偏好');
  const matched=affordable.filter(p=>preferences.some(preference=>matchesPreference(p,preference)));
  const unrestricted=selections.some(m=>m.unrestricted);
  const preferenceFallback=preferences.length>0&&!matched.length;
  const pool=preferences.length&&!unrestricted&&matched.length?matched:affordable;
  const selected=shortlist(pool,preferences,center);
  // The first entries reserve distinct preferences. Do not truncate those seats.
  const coveredPreferences=preferences.filter(preference=>selected.some(p=>matchesPreference(p,preference)));
  const reservedCount=Math.max(0,...coveredPreferences.map(preference=>selected.findIndex(p=>matchesPreference(p,preference))+1));
  const initialCount=Math.max(INITIAL_ROUTE_CANDIDATES,reservedCount);
  const routeCache=new Map(),failures=[],complete=[];
  let attempted=0;
  async function routePlaces(places){
    attempted+=places.length;addMetric('routeCandidates',places.length);
    const results=new Map(places.map(p=>[p,new Map(activity.members.map(m=>[m.id,[]]))]));
    const jobs=places.flatMap(p=>activity.members.flatMap(m=>memberModes(m).map(mode=>({p,m,mode}))));
    let cursor=0;
    await Promise.all(Array.from({length:Math.min(5,jobs.length)},async()=>{
      while(cursor<jobs.length){
        const {p,m,mode}=jobs[cursor++];
        try{
          const cacheKey=JSON.stringify([m.origin.lng,m.origin.lat,p.lng,p.lat,mode,m.origin.city||'上海',p.city||'上海']);
          if(!routeCache.has(cacheKey))routeCache.set(cacheKey,provider.route(m.origin,p,mode));
          const r=await routeCache.get(cacheKey);
          if(!Number.isFinite(r.minutes)||r.minutes<0||!Number.isFinite(r.distanceMeters)||r.distanceMeters<0)throw Error('无效路线');
          results.get(p).get(m.id).push({...r,cost:r.costStatus==='known'&&Number.isFinite(r.cost)&&r.cost>=0?r.cost:null,
            costStatus:r.costStatus==='known'&&(!Number.isFinite(r.cost)||r.cost<0)?'unavailable':r.costStatus,memberId:m.id,mode});
        }catch(error){failures.push(error);}
      }
    }));
    for(const p of places){
      const routes=activity.members.map(m=>results.get(p).get(m.id).sort((a,b)=>a.minutes-b.minutes||
        a.distanceMeters-b.distanceMeters||memberModes(m).indexOf(a.mode)-memberModes(m).indexOf(b.mode))[0]);
      if(routes.every(Boolean))complete.push({...p,routes});
    }
  }
  await timed('routesMs',async()=>{
    await routePlaces(selected.slice(0,initialCount));
    // Only spend reserve requests when needed for three complete candidates or a
    // preference whose reserved venue could not be reached by every member.
    const missing=coveredPreferences.filter(preference=>!complete.some(p=>matchesPreference(p,preference)));
    const reserve=selected.slice(initialCount);
    if(complete.length<3)await routePlaces(reserve);
    else if(missing.length)await routePlaces(reserve.filter(p=>missing.some(preference=>matchesPreference(p,preference))));
  });
  if(!complete.length && failures.some(e=>['MAP_TIMEOUT','MAP_QUOTA_EXCEEDED','MAP_PROVIDER_ERROR','MAP_RATE_LIMITED'].includes(e.code))) throw failures.find(e=>['MAP_TIMEOUT','MAP_QUOTA_EXCEEDED','MAP_PROVIDER_ERROR','MAP_RATE_LIMITED'].includes(e.code));
  if(!complete.length) throw fail('ROUTES_UNAVAILABLE','所有候选均有成员路线不可用',true);
  const result=rank(activity,complete,activity.round+1,selections);
  const missing=preferences.filter(pref=>!result.candidates.some(p=>matchesPreference(p,pref)));
  if(missing.length&&!preferenceFallback)result.warnings.push(`本轮推荐未覆盖以下偏好：${missing.join('、')}`);
  if(broadened)result.warnings.push('偏好搜索无匹配，已按活动类型扩大搜索');
  if(preferenceFallback)result.warnings.push('暂无名称或类别匹配所选偏好的预算可用地点，已返回同活动类型备选；不保证满足原偏好');
  if(affordable.length<unique.length)result.warnings.push('已排除参考人均消费低于下限或超出上限的地点（不含交通费）');
  if(result.candidates.some(p=>p.budgetStatus==='unknown'))result.warnings.push('部分候选地点人均消费未知，请在确定地点前核实预算');
  if(complete.length<attempted)result.warnings.push('部分地点路线不可用，已从本轮候选中排除');
  return result;
}
module.exports={recommend,rank,valid,fail};

