'use strict';

const market = require('../market');

function createMarketRefresh(store, saveStore, getJson) {
  const pendingMarkets = new Map();
  // Listed items that neither the official dictionary nor the trade catalog knows get their name
  // and icon from Questlog. Each id is tried once a day.
  const nameTried = new Map();
  async function fillMissingNames(ids) {
    let catalog; try { catalog = new Set(require('../data/trade-catalog.json').filter(i => i.name).map(i => String(i.id))); } catch { catalog = new Set(); }
    const now = Date.now();
    const missing = ids.map(String).filter(id => !store.items[id]?.name && !catalog.has(id) && !(nameTried.get(id) > now - 864e5));
    if (!missing.length) return 0;
    missing.forEach(id => nameTried.set(id, now));
    const found = await market.fetchItemNames(missing, store.settings.locale, getJson);
    // No icon (e.g. "Artwork: Wrathful Draupnir"): borrow the icon of the base item ("Artwork: Draupnir").
    const byName = new Map(Object.values(store.items).filter(i => i.name && /^https:/.test(i.image || '')).map(i => [i.name, i.image]));
    for (const it of Object.values(found)) if (!it.image) it.image = byName.get(it.name.replace(/\b(Wrathful|Sealed) /, '')) || '';
    for (const [id, it] of Object.entries(found)) store.items[id] = { ...(store.items[id] || {}), ...Object.fromEntries(Object.entries(it).filter(([, v]) => v !== undefined && v !== '')) };
    if (Object.keys(found).length) saveStore();
    return Object.keys(found).length;
  }
  async function refreshQuestMarkets(source) {
    const settings = {...store.settings};
    const key = settings.region + '-' + settings.serverId;
    if (pendingMarkets.has(key)) {
      const current = pendingMarkets.get(key);
      if(current.source===source) return current;
      throw Error('Fiyatlar zaten güncelleniyor.');
    }
    {
      const task = market.fetchMarkets(settings,getJson,source).then(snapshot => {
        store.questPrices = {...store.questPrices,[key]:snapshot};
        saveStore();
        return fillMissingNames(Object.keys(snapshot.prices)).catch(e => console.warn('item names:', e.message)).then(() => snapshot);
      }).then(snapshot => {
        return {ok:true, listed:Object.keys(snapshot.prices).length, at:snapshot.at};
      }).finally(()=>pendingMarkets.delete(key));
      task.source=source;
      pendingMarkets.set(key,task);
    }
    return pendingMarkets.get(key);
  }

  // 24 hour low/high of the Local price for every item listed in the current snapshot.
  const pendingRanges = new Map();
  function refreshPriceRanges() {
    const settings = {...store.settings};
    const key = settings.region + '-' + settings.serverId;
    if (pendingRanges.has(key)) return pendingRanges.get(key);
    const prices = store.questPrices?.[key]?.prices || {};
    const ids = Object.keys(prices).filter(id => prices[id]?.price != null);
    const task = market.fetchRanges(settings, getJson, ids).then(result => {
      store.priceRanges = {...store.priceRanges, [key]: result};
      saveStore();
      return {ok:true, count:Object.keys(result.ranges).length, at:result.at};
    }).finally(() => pendingRanges.delete(key));
    pendingRanges.set(key, task);
    return task;
  }

  return { fillMissingNames, refreshQuestMarkets, refreshPriceRanges };
}

module.exports = { createMarketRefresh };
