'use strict';

const { exchangeLocal, fetchRanges } = require('./services/exchange');
const { findMarkets, listings, fetchItemRange, fetchItemHistory, fetchItemNames } = require('./services/questlog');

async function fetchMarkets(settings, getJson, source='questlog') {
  const { server, world } = await findMarkets(settings, getJson);
  const localName=source==='exchange'?'Aion2.exchange':'Questlog';
  const localRequest=source==='exchange'?exchangeLocal(settings,getJson):listings(server, getJson);
  const [local, global] = await Promise.all([
    localRequest.catch(()=>{throw Error(localName+' Local fiyatları alınamadı.');}),
    listings(world, getJson).catch(()=>{throw Error('World fiyatları Questlog’dan alınamadı.');})
  ]);
  const prices = {};
  function add(items, world) {
    let count = 0;
    for (const it of items) {
      if (!Number.isSafeInteger(it.itemId) || it.itemId <= 0 ||
          !Number.isSafeInteger(it.minPrice) || it.minPrice <= 0 || !(it.listings > 0)) continue;
      const p = prices[it.itemId] ??= {ok:true, price:null, worldPrice:null};
      if (world) Object.assign(p,{worldPrice:it.minPrice,worldListings:it.listings,worldAt:it.updatedAt},
        it.median7d>0?{worldMedian7d:it.median7d}:{});
      else Object.assign(p,{price:it.minPrice,listings:it.listings,capturedAt:it.updatedAt,onMarket:true},
        it.median7d>0?{median7d:it.median7d}:{});
      count++;
    }
    if (!count) throw Error((world || source==='questlog'?'Questlog':'Aion2.exchange')+' ilan fiyatları doğrulanamadı');
    return count;
  }
  return {source,serverCount:add(local,false),worldCount:add(global,true),worldId:world.serverId,
    at:new Date().toISOString(), prices};
}
module.exports = {fetchItemNames,fetchMarkets,fetchRanges,fetchItemRange,fetchItemHistory};
