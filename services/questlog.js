'use strict';

const base = 'https://questlog.gg/aion-2/api/trpc/auctionHouse.';

async function rows(method, getJson) {
  const data = (await getJson(base + method))?.result?.data;
  if (!Array.isArray(data) || !data.length) throw Error('Questlog boş veya geçersiz yanıt verdi');
  return data;
}

async function findMarkets(settings, getJson) {
  const servers = await rows('getServers', getJson);
  const server = servers.find(s => s.world === false && s.serverId === Number(settings.serverId)
    && s.region === settings.region.toLowerCase());
  if (!server) throw Error('Questlog sunucuyu bulamadı');
  const worlds = servers.filter(s => s.world === true && s.region === server.region && s.race === server.race);
  if (worlds.length !== 1) throw Error('World Market eşleştirilemedi');
  return { server, world: worlds[0] };
}

function listings(server, getJson) {
  return rows('getListings?input=' + encodeURIComponent(JSON.stringify({serverId:server.serverId})), getJson);
}

// Questlog hourly points contain [timestamp, low, high, average, listings]
// for the cheapest listed unit, not completed transactions.
async function fetchItemRange(itemId, serverId, getJson) {
  if (![itemId, serverId].every(n => Number.isSafeInteger(n) && n > 0))
    throw Error('Invalid item or server');
  const input = JSON.stringify({itemId, serverId, market:'market', range:'24h'});
  const data = (await getJson(base + 'getItemHistory?input=' + encodeURIComponent(input)))?.result?.data;
  if (!Array.isArray(data?.points)) throw Error('Invalid price history');
  let low = Infinity, high = 0;
  for (const point of data.points) {
    if (!Array.isArray(point)) continue;
    const [, min, max] = point;
    if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max < min) continue;
    low = Math.min(low, min);
    high = Math.max(high, max);
  }
  return high ? {low, high} : null;
}
// Hourly cheapest-listing history for one item: points are [timestamp, low, high, average, listings].
const HISTORY_RANGES=['24h','7d','30d'];
async function fetchItemHistory(itemId, serverId, range, getJson) {
  if (![itemId, serverId].every(n => Number.isSafeInteger(n) && n > 0) || !HISTORY_RANGES.includes(range))
    throw Error('Invalid item, server or range');
  const input = JSON.stringify({itemId, serverId, market:'market', range});
  const data = (await getJson(base + 'getItemHistory?input=' + encodeURIComponent(input)))?.result?.data;
  if (!Array.isArray(data?.points)) throw Error('Invalid price history');
  return data.points.filter(p => Array.isArray(p) && p.length >= 2).map(p => p.slice(0, 5).map(Number));
}
// Some listed items (new artworks, sealed wings) are missing from the official dictionary.
// Questlog's item database has their name and icon.
const QUESTLOG_DB='https://questlog.gg/aion-2/api/trpc/database.getItem?input=';
const QUESTLOG_CDN='https://cdn.questlog.gg/aion-2';
const QUESTLOG_LANGS=['en','de','fr','es','pt','ja','ko'];
const SUBCATEGORY_NAMES={artwork:'Artwork',conversionresource:'Conversion Material'};
function titleCase(s){s=String(s||'');return SUBCATEGORY_NAMES[s.toLowerCase()]||s.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase());}
async function fetchItemNames(ids, locale, getJson) {
  const lang=QUESTLOG_LANGS.includes(String(locale||'').slice(0,2))?String(locale).slice(0,2):'en';
  const list=[...new Set(ids.map(String))].filter(id=>/^\d{1,12}$/.test(id));
  const found={}; let next=0;
  const worker=async()=>{
    while(next<list.length){
      const id=list[next++];
      try{
        const d=(await getJson(QUESTLOG_DB+encodeURIComponent(JSON.stringify({id,language:lang})),10000))?.result?.data;
        if(!d||typeof d.name!=='string'||!d.name.trim())continue;
        const icon=typeof d.icon==='string'&&/^\/assets\/[\w/.-]+$/.test(d.icon)?QUESTLOG_CDN+d.icon.replace(/\.[^/.]+$/,'')+'.webp':'';
        found[id]={id:Number(id),name:d.name.trim().slice(0,200),image:icon,category:titleCase(d.subCategory||d.mainCategory),
          cat1:{pantheon:'Usable_001',misc:'Misc_001'}[d.mainCategory],
          tradable:d.exchangeType?d.exchangeType!=='none':undefined,nameSource:'questlog'};
      }catch{}
    }
  };
  await Promise.all([worker(),worker(),worker(),worker()]);
  return found;
}
module.exports = { findMarkets, listings, fetchItemRange, fetchItemHistory, fetchItemNames };
