'use strict';
const {fail}=require('./recommendation');
const {addMetric,timed}=require('./recommendation-metrics');
const number=v=>(typeof v==='number'||typeof v==='string'&&v.trim()!=='')&&Number.isFinite(Number(v))?Number(v):null;
// The static map draws the digit in a tone close to the marker fill, so a near-black
// fill (#1F191A, the UI ink) leaves the number invisible. Keep the brand accent instead.
const MARKER_COLOR='0xF26843';
// Without location/zoom Amap picks its own viewport and markers drift to the edges or
// off the image, so fit the candidates with a margin before requesting the picture.
function fitView(places,{width,height}){
  const lngs=places.map(p=>Number(p.lng)),lats=places.map(p=>Number(p.lat));
  const lat=(Math.min(...lats)+Math.max(...lats))/2;
  const lng=(Math.min(...lngs)+Math.max(...lngs))/2;
  const location=`${lng.toFixed(6)},${lat.toFixed(6)}`;
  const metersPerPixel=156543.03392*Math.cos(lat*Math.PI/180);
  const spanX=(Math.max(...lngs)-Math.min(...lngs))*111320*Math.cos(lat*Math.PI/180);
  const spanY=(Math.max(...lats)-Math.min(...lats))*110574;
  const usable=0.7;
  const needed=Math.max(spanX/(width*usable),spanY/(height*usable));
  if(!(needed>0))return{location,zoom:15};
  // Measured against real tiles: at scale=2 Amap renders about one zoom step tighter than
  // the slippy-map formula (z13 ≈ 7.9 m per CSS pixel), so subtract that step and keep a
  // margin; otherwise the outer candidates end up clipped by the image border.
  const zoom=Math.floor(Math.log2(metersPerPixel/needed))-1;
  return{location,zoom:Math.max(10,Math.min(15,zoom))};
}
const queues=new Map();
function createAmap({key=process.env.AMAP_KEY,fetchImpl=fetch,qps=Number(process.env.AMAP_QPS)||2,
  searchTtlMs=60000,routeTtlMs=30000,cacheMaxEntries=256,now=Date.now}={}){
  // Cache only successful provider data, never accounts, activities or member routes.
  // In-flight requests are not shared: aborting one activity must not cancel another.
  const cache=new Map();
  async function cached(kind,params,ttl,signal,load){
    signal?.throwIfAborted();
    const at=now(),id=JSON.stringify([kind,params]);
    for(const [k,entry] of cache)if(entry.expiresAt<=at)cache.delete(k);
    const hit=cache.get(id);
    if(hit){addMetric('cacheHits');cache.delete(id);cache.set(id,hit);return structuredClone(hit.value);}
    const value=await load();
    signal?.throwIfAborted();
    if(ttl>0&&cacheMaxEntries>0){
      cache.set(id,{value:structuredClone(value),expiresAt:now()+ttl});
      while(cache.size>cacheMaxEntries)cache.delete(cache.keys().next().value);
    }
    return value;
  }
  const interval=Math.ceil(1000/Math.max(0.1,Math.min(20,qps)))+20;
  async function pace(path,signal){
    const id=key+'|'+path;
    let queue=queues.get(id);
    if(!queue){queue={tail:Promise.resolve(),nextAt:0};queues.set(id,queue);}
    const current=queue.tail.catch(()=>{}).then(async()=>{
      signal?.throwIfAborted();
      // Pace actual starts. An idle endpoint can start immediately; concurrent
      // callers still share the same key/path queue and never burst past QPS.
      const waitMs=Math.max(0,queue.nextAt-performance.now());
      if(waitMs>0)await require('node:timers/promises').setTimeout(waitMs,undefined,{signal});
      signal?.throwIfAborted();
      queue.nextAt=performance.now()+interval;
    });
    queue.tail=current;
    await timed('queueWaitMs',()=>current);signal?.throwIfAborted();
  }
  async function request(path,params,signal){
    if(!key)throw fail('MAP_PROVIDER_ERROR','请配置后端 AMAP_KEY');
    for(let attempt=0;attempt<2;attempt++){
      try{
        await pace(path,signal);
        const url=new URL('https://restapi.amap.com/'+path);url.search=new URLSearchParams({...params,key});
        addMetric(path.includes('/place/')?'searchRequests':'routeRequests');
        const {response,body}=await timed('upstreamMs',async()=>{
          const response=await fetchImpl(url,{signal:signal?AbortSignal.any([signal,AbortSignal.timeout(8000)]):AbortSignal.timeout(8000)});
          const body=response.ok?await response.json():null;
          return {response,body};
        });
        if(response.status>=500&&attempt===0)continue;
        if(!response.ok)throw fail('MAP_PROVIDER_ERROR','地图服务请求失败',true);
        if(body.status!=='1'&&body.errcode!==0){
          const code=String(body.infocode ?? body.errcode ?? 'UNKNOWN');
          const hints={
            '10001':'Key 无效或已过期，请检查 AMAP_KEY',
            '10002':'当前 Key 没有该接口权限，请检查服务授权',
            '10003':'今日调用配额已用尽',
            '10005':'服务器出口 IP 不在 Key 的 IP 白名单中',
            '10009':'Key 平台不匹配，请使用 Web 服务类型的 Key',
            '10021':'地图接口每秒请求量超限，请降低 AMAP_QPS，并检查队友是否共用账号同时调用'
          };
          // Do not echo provider text or request URLs: these may contain secrets.
          if(['10014','10019','10020','10021','10022'].includes(code)){
            if(attempt===0){await require('node:timers/promises').setTimeout(1200,undefined,{signal});continue;}
            throw fail('MAP_RATE_LIMITED','高德错误 '+code+'：每秒请求量超限，请降低 AMAP_QPS，稍后重试',true);
          }
          throw fail(['10003','10044'].includes(code)?'MAP_QUOTA_EXCEEDED':'MAP_PROVIDER_ERROR',
            `高德错误 ${/^\d{1,10}$/.test(code)?code:'UNKNOWN'}：${hints[code]||'请在高德控制台检查接口授权、配额和安全设置'}`,false);
        }
        return body;
      }catch(e){if(['TimeoutError','AbortError'].includes(e.name)){if(!attempt&&!signal?.aborted)continue;throw fail('MAP_TIMEOUT','地图服务超时',true);}if(e.code)throw e;throw fail('MAP_PROVIDER_ERROR','地图连接失败，请检查网络后重试',true);}
    }
  }
  const location=p=>{const [lng,lat]=String(p.location).split(',').map(Number);return {provider:'amap',placeId:p.id,name:p.name,address:typeof p.address==='string'?p.address:'',category:p.type||'',typecode:p.typecode||'',lng,lat};};
  return {
    async search(keyword,center,city='上海',signal){
      const terms=[...new Set(String(keyword||'').split('|').map(s=>s.trim()).filter(Boolean))].slice(0,12);
      const batches=new Array(terms.length);
      let cursor=0;
      await Promise.all(Array.from({length:Math.min(3,terms.length)},async()=>{
        while(cursor<terms.length){
          const index=cursor++,term=terms[index],path=center?'v3/place/around':'v3/place/text';
          const params={keywords:term,city,offset:'20',extensions:'all',...(center?{location:`${center.lng.toFixed(6)},${center.lat.toFixed(6)}`,radius:'20000'}:{citylimit:'true'})};
          batches[index]=await cached(path,params,searchTtlMs,signal,async()=>{
            const body=await request(path,params,signal);
            return (body.pois||[]).map(p=>{
              const rawCost=number(p.biz_ext?.cost),venueCost=rawCost!==null&&rawCost>=0?rawCost:null;
              return {...location(p),rating:number(p.biz_ext?.rating),venueCost,
                venueCostStatus:venueCost===null?'unknown':'known',venueCostSource:venueCost===null?null:'amap.biz_ext.cost'};
            });
          });
        }
      }));
      const results=[],seen=new Set();
      for(const batch of batches){
        for(const item of batch){
          const id=item.placeId||[item.name,item.lng,item.lat].join('|');
          if(!seen.has(id)){seen.add(id);results.push(item);}
        }
      }
      return results;
    },
    async reverse(lng,lat){const b=await request('v3/geocode/regeo',{location:`${lng},${lat}`,extensions:'all'});const p=b.regeocode?.pois?.[0];if(!p)throw fail('NO_CANDIDATES','当前位置附近没有可确认地点');return location(p);},
    async route(origin,destination,mode,signal){
      const paths={'公共交通':'v3/direction/transit/integrated','驾车':'v3/direction/driving','步行':'v3/direction/walking','骑行':'v4/direction/bicycling'};
      if(!paths[mode])throw fail('MAP_PROVIDER_ERROR','交通方式无效');
      const params={origin:`${origin.lng.toFixed(6)},${origin.lat.toFixed(6)}`,destination:`${destination.lng.toFixed(6)},${destination.lat.toFixed(6)}`,city:origin.city||'上海',cityd:destination.city||'上海',extensions:'all'};
      return cached(paths[mode],params,routeTtlMs,signal,async()=>{
      const b=await request(paths[mode],params,signal);
      const r=mode==='公共交通'?b.route?.transits?.[0]:(b.route||b.data)?.paths?.[0];
      if(!r||number(r.duration)===null||number(r.distance)===null)throw fail('ROUTES_UNAVAILABLE','路线不可用',true);
      const rawCost=mode==='公共交通'?number(r.cost):null;
      const cost=rawCost!==null&&rawCost>=0?rawCost:null;
      if(Number(r.duration)<0||Number(r.distance)<0)throw fail('ROUTES_UNAVAILABLE','路线数据无效',true);
      return {costSource:cost!==null?'amap.transit.cost':null,minutes:Math.ceil(Number(r.duration)/60),distanceMeters:Number(r.distance),cost,costStatus:mode==='公共交通'?(cost===null?'unavailable':'known'):mode==='驾车'?'unknown':'not_applicable',transfers:Math.max(0,(r.segments||[]).filter(s=>s.bus?.buslines?.length).length-1)};
      });
    },
    async staticMap(points,{width=640,height=350}={},signal){
      if(!key)throw fail('MAP_PROVIDER_ERROR','请配置后端 AMAP_KEY');
      const places=(points||[]).filter(p=>Number.isFinite(p?.lng)&&Number.isFinite(p?.lat)).slice(0,3);
      if(!places.length)throw fail('NO_CANDIDATES','暂无可展示的候选地点');
      const size=`${Math.max(200,Math.min(1024,Math.round(width)))}*${Math.max(200,Math.min(1024,Math.round(height)))}`;
      const markers=places.map((p,index)=>`large,${MARKER_COLOR},${/^[0-9A-Z]$/.test(p.label)?p.label:String(index+1)}:${Number(p.lng).toFixed(6)},${Number(p.lat).toFixed(6)}`).join('|');
      const view=fitView(places,{width,height});
      const url=new URL('https://restapi.amap.com/v3/staticmap');
      url.search=new URLSearchParams({size,scale:'2',location:view.location,zoom:String(view.zoom),markers,key});
      try{
        const timeout=AbortSignal.timeout(5000);
        const response=await fetchImpl(url,{signal:signal?AbortSignal.any([signal,timeout]):timeout});
        if(!response.ok)throw fail('MAP_PROVIDER_ERROR','地图图片请求失败',true);
        const contentType=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
        if(!contentType.startsWith('image/')){
          let code='UNKNOWN';
          try{const body=await response.json();code=String(body.infocode??body.errcode??'UNKNOWN');}catch{}
          throw fail(['10003','10044'].includes(code)?'MAP_QUOTA_EXCEEDED':'MAP_PROVIDER_ERROR',code==='10003'?'今日地图调用配额已用尽':`静态地图错误 ${/^\d{1,10}$/.test(code)?code:'UNKNOWN'}：请检查 Web 服务 Key 的静态地图接口权限、IP 白名单及配额`,false);
        }
        const body=Buffer.from(await response.arrayBuffer());
        if(!body.length||body.length>5*1024*1024)throw fail('MAP_PROVIDER_ERROR','地图图片响应无效',true);
        return {body,contentType};
      }catch(e){
        if(['TimeoutError','AbortError'].includes(e.name))throw fail('MAP_TIMEOUT','地图图片加载超时',true);
        if(e.code)throw e;
        throw fail('MAP_PROVIDER_ERROR','地图图片连接失败，请稍后重试',true);
      }
    }
  };
}
module.exports={createAmap};
