'use strict';
const {AsyncLocalStorage}=require('node:async_hooks');
const context=new AsyncLocalStorage();
const fields=['totalMs','searchMs','routesMs','queueWaitMs','upstreamMs','searchRequests','routeRequests','cacheHits','routeCandidates'];
function addMetric(field,value=1){
  const metrics=context.getStore();
  if(metrics&&fields.includes(field)&&Number.isFinite(value))metrics[field]+=value;
}
async function timed(field,run){
  const start=performance.now();
  try{return await run();}finally{addMetric(field,performance.now()-start);}
}
async function measureRecommendation(run,onComplete){
  const metrics=Object.fromEntries(fields.map(field=>[field,0]));
  return context.run(metrics,async()=>{
    try{return await timed('totalMs',run);}
    finally{onComplete(Object.fromEntries(fields.map(field=>[field,Math.round(metrics[field]*100)/100])));}
  });
}
function serverTiming(metrics){
  return ['totalMs','searchMs','routesMs'].map(field=>`${field.slice(0,-2)};dur=${metrics[field].toFixed(2)}`).join(', ');
}
module.exports={addMetric,timed,measureRecommendation,serverTiming};
