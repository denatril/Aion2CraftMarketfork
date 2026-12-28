'use strict';

const exchangeApi='https://aion2.exchange/api/';
async function exchangeServer(settings,getJson) {
  const {servers}=await getJson(exchangeApi+'servers');
  const server=servers?.find(s=>s.region.toUpperCase()===settings.region.toUpperCase() &&
    Number(s.game_server_key)===Number(settings.serverId));
  if(!server?.server_id) throw Error('Aion2.exchange üzerinde bu sunucu bulunamadı.');
  return server;
}
async function exchangeLocal(settings,getJson) {
  const api=exchangeApi;
  const server=await exchangeServer(settings,getJson);
  const local=new Map();
  let offset=0,total;
  do {
    const params=new URLSearchParams({sort:'name',order:'asc',window:'24h',limit:'100',offset:String(offset),server:String(server.server_id)});
    const page=await getJson(api+'items?'+params);
    if(!Array.isArray(page.items)||!page.items.length||Number(page.offset)!==offset||
      !Number.isSafeInteger(page.total)||page.total<1||page.total>50000)
      throw Error('Aion2.exchange ilan listesi tamamlanamadı.');
    total=page.total;
    for(const it of page.items){
      if(!it.listed || !(it.price>0) || !(it.listings>0))continue;
      local.set(it.item_key,{itemId:Number(it.item_key),minPrice:Number(it.price),
        listings:Number(it.listings),updatedAt:it.captured_at});
    }
    offset+=page.items.length;
    if(offset<total)await new Promise(resolve=>setTimeout(resolve,150));
  } while(offset<total);
  return [...local.values()];
}

// Lowest and highest Local listing price of the last 24 hours, from Aion2.exchange hourly snapshots.
// No public source publishes completed sales, so the hourly cheapest listing is the closest measure.
const RANGE_CHUNK=100; // the API accepts at most 100 item ids per request
async function fetchRanges(settings,getJson,ids) {
  const server=await exchangeServer(settings,getJson);
  const keys=[...new Set(ids.map(Number))].filter(n=>Number.isSafeInteger(n)&&n>0);
  const chunks=[];
  for(let i=0;i<keys.length;i+=RANGE_CHUNK) chunks.push(keys.slice(i,i+RANGE_CHUNK));
  const ranges={};
  let next=0,failed=0;
  const worker=async()=>{
    while(next<chunks.length){
      const chunk=chunks[next++];
      const params=new URLSearchParams({server:String(server.server_id),window:'24h',keys:chunk.join(',')});
      let data=null;
      for(let attempt=0;attempt<2 && !data;attempt++){
        try{data=await getJson(exchangeApi+'sparklines?'+params);}
        catch{await new Promise(resolve=>setTimeout(resolve,800));}
      }
      if(!Array.isArray(data?.sparklines)){failed++;continue;}
      for(const line of data.sparklines){
        const prices=(line.points||[]).map(p=>Number(p.price)).filter(p=>Number.isFinite(p)&&p>0);
        if(prices.length) ranges[line.item_key]={low:Math.min(...prices),high:Math.max(...prices),samples:prices.length};
      }
    }
  };
  await Promise.all([worker(),worker(),worker()]);
  if(chunks.length && failed===chunks.length) throw Error('Son 24 saat fiyatları alınamadı.');
  return {at:new Date().toISOString(),source:'Aion2.exchange',ranges};
}

module.exports = { exchangeLocal, fetchRanges };
