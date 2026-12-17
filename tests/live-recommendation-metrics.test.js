'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {metrics,latencyStats,summarize,scenarios}=require('../scripts/verify-live-recommendations');
const scenario=scenarios.find(s=>s.id==='cinema-mall');
const place=(id,name,cost)=>({placeId:id,name,category:'',provider:'amap',venueCost:cost,
  venueCostStatus:cost===null?'unknown':'known',venueCostSource:cost===null?null:'amap.biz_ext.cost',budgetStatus:cost===null?'unknown':'within'});
test('live metrics keep zero prices, unknowns, budget violations and uncovered preferences distinct',()=>{
  const result=metrics([place('1','影城',0),place('2','咖啡',null),place('3','电影院',201)],scenario);
  assert.deepEqual(result.priceCoverage,{numerator:2,denominator:3,percent:66.67});
  assert.equal(result.preferenceHit.percent,66.67);
  assert.deepEqual(result.missingPreferences,['mall']);
  assert.equal(result.preferenceCoverage.percent,50);
  assert.deepEqual(result.budgetViolations,['3']);
  assert.deepEqual(result.invalidPriceFields,[]);
});
test('empty result is not a 100 percent pass and invalid unknown price fields are detected',()=>{
  assert.equal(metrics([],scenario).priceCoverage.percent,null);
  assert.deepEqual(metrics([{...place('bad','商场',null),venueCost:0}],scenario).invalidPriceFields,['bad']);
});
test('a cinema branch named after a mall does not count as category coverage of a mall',()=>{
  const result=metrics([{...place('1','红星电影世界(百联曲阳购物中心店)',28),category:'体育休闲服务;影剧院;电影院'}],scenario);
  assert.equal(result.preferenceCoverage.percent,100);
  assert.equal(result.categoryPreferenceCoverage.percent,50);
  assert.deepEqual(result.missingCategoryPreferences,['mall']);
});
test('latency counts failed attempts in the 10 second denominator but not success percentiles',()=>{
  const stats=latencyStats([{ok:true,elapsedMs:10},{ok:true,elapsedMs:11000},{ok:false,elapsedMs:60000}]);
  assert.equal(stats.medianMs,5505);assert.equal(stats.p95Ms,11000);
  assert.equal(stats.within10Seconds.percent,33.33);assert.equal(stats.failures,1);
  assert.equal(latencyStats([{ok:false}]).medianMs,null);
});
test('summary distinguishes candidate appearances from unique POIs and phases',()=>{
  const rows=[{scenario,samples:[{phase:'first',ok:true,elapsedMs:100,candidates:[place('1','影城',null)]},
    {phase:'immediate-repeat',ok:true,elapsedMs:10,candidates:[place('1','影城',null),place('2','商场',20)]}]}];
  const s=summarize(rows)['cinema-mall'];
  assert.equal(s.candidateAppearances.priceCoverage.denominator,3);
  assert.equal(s.distinctCandidates.priceCoverage.denominator,2);
  assert.equal(s.first.medianMs,100);assert.equal(s.immediateRepeat.medianMs,10);
});
