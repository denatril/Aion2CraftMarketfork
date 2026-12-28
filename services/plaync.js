'use strict';

const OFFICIAL_SEARCH = 'https://api-goats.plaync.com/aion2/v2.0/dict/search/item';
const OFFICIAL_SERVERS = 'https://aion2.plaync.com/en-us/api/gameinfo/servers';
const OFFICIAL_CATEGORIES = ['Usable_001','Misc_001','Equip_Weapon','Equip_Armor','Equip_Accessory','Usable_Skin','Housing'];

// Fallback if the official server list cannot be reached.
const FALLBACK_SERVERS = [
  [1101, 'Siel', 1], [1102, 'Nezekan', 1], [1103, 'Vaizel', 1], [1104, 'Kaisinel', 1], [1105, 'Yustiel', 1],
  [1106, 'Ariel', 1], [1107, 'Fregion', 1], [1108, 'Meslamtaeda', 1], [1109, 'Hithanya', 1],
  [2101, 'Israphel', 2], [2102, 'Zikel', 2], [2103, 'Triniel', 2], [2104, 'Lumiel', 2], [2105, 'Marchutan', 2],
  [2106, 'Azphel', 2], [2107, 'Ereshkigal', 2], [2108, 'Beritra', 2], [2109, 'Nemon', 2]
].map(([serverId, serverName, raceId]) => ({ serverId, serverName, raceId }));

function createPlayNC(store, saveStore, getJson) {
  // ---------- official item dictionary ----------
  async function searchItems({ keyword, page = 1, size = 30 }) {
    const qs = new URLSearchParams({ searchKeyword: keyword || '', page: String(page), size: String(size), locale: store.settings.locale });
    const data = await getJson(`${OFFICIAL_SEARCH}?${qs}`);
    const items = (data.contents || []).map(c => ({
      id: c.id, name: c.name, image: c.image, grade: c.grade,
      category: c.categoryName, tradable: !!c.tradable,
      description: (c.description || '').replace(/<[^>]*>/g, '')
    }));
    // keep metadata so the tree works offline
    for (const it of items) store.items[it.id] = { ...(store.items[it.id] || {}), ...it };
    saveStore();
    return { items, pagination: data.pagination || null };
  }

  const serverCache = new Map();
  async function getServers(region) {
    region = String(region || store.settings.region || 'EU').toLowerCase();
    if (serverCache.has(region)) return serverCache.get(region);
    try {
      const d = await getJson(`${OFFICIAL_SERVERS}?region=${encodeURIComponent(region)}&lang=en`);
      if (Array.isArray(d.serverList) && d.serverList.length) { serverCache.set(region, d.serverList); return d.serverList; }
    } catch (e) { console.warn('server list:', e.message); }
    if (region === 'eu') return [{ serverId: 1316, serverName: 'Bakarma', raceId: 1 }];
    return FALLBACK_SERVERS;
  }

  const FALLBACK_CATEGORIES = [
    { id: 'Equip_Weapon', name: 'Weapons', child: [] }, { id: 'Equip_Armor', name: 'Armor', child: [] },
    { id: 'Equip_Accessory', name: 'Accessories', child: [] }, { id: 'Usable_001', name: 'Consumables', child: [] },
    { id: 'Usable_Skin', name: 'Skins', child: [] }, { id: 'Housing', name: 'Estate', child: [] }, { id: 'Misc_001', name: 'Miscellaneous', child: [] }
  ];
  let categoryCache = null;
  async function getCategories() {
    if (categoryCache) return categoryCache;
    try {
      const d = await getJson(`https://api-goats.plaync.com/aion2/v2.0/game/item/category?locale=${encodeURIComponent(store.settings.locale)}`);
      if (Array.isArray(d) && d.length) { categoryCache = d; store.categories = d; saveStore(); return d; }
    } catch (e) { console.warn('categories:', e.message); }
    return store.categories || FALLBACK_CATEGORIES;
  }

  // Download the whole official item dictionary (names, icons, grades) into the local store.
  let syncRunning = false;
  async function syncAllItems(sender) {
    if (syncRunning) return { ok: false, error: 'Zaten çalışıyor' };
    syncRunning = true;
    let done = 0, total = 0;
    const send = (extra) => { try { sender.send('items:syncProgress', { done, total, ...extra }); } catch {} };
    try {
      const jobs = [];
      for (const c of OFFICIAL_CATEGORIES) {
        const qs = new URLSearchParams({ size: '50', page: '1', locale: store.settings.locale, category1: c });
        const first = await getJson(`${OFFICIAL_SEARCH}?${qs}`);
        total += first.pagination?.total || 0;
        ingest(first.contents || [], c); done += (first.contents || []).length; send({});
        for (let p = 2; p <= (first.pagination?.lastPage || 1); p++) jobs.push([c, p]);
      }
      let i = 0;
      const worker = async () => {
        while (i < jobs.length) {
          const [c, p] = jobs[i++];
          const qs = new URLSearchParams({ size: '50', page: String(p), locale: store.settings.locale, category1: c });
          for (let a = 0; a < 3; a++) {
            try { const d = await getJson(`${OFFICIAL_SEARCH}?${qs}`); ingest(d.contents || [], c); done += (d.contents || []).length; break; }
            catch (e) { if (a === 2) console.warn('sync page failed', c, p, e.message); await new Promise(r => setTimeout(r, 1500)); }
          }
          send({});
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      store.itemsSyncedAt = new Date().toISOString();
      saveStore();
      send({ finished: true });
      return { ok: true, count: Object.keys(store.items).length };
    } catch (e) {
      saveStore();
      send({ finished: true, error: e.message });
      return { ok: false, error: e.message };
    } finally { syncRunning = false; }
  }
  function ingest(contents, cat1) {
    for (const c of contents) {
      const cur = store.items[c.id] || {};
      store.items[c.id] = { ...cur, id: c.id, cat1: cat1 || cur.cat1, name: c.name, image: c.image, grade: c.grade, category: c.categoryName, tradable: !!c.tradable,
        description: (c.description || '').replace(/<[^>]*>/g, '') || cur.description || '' };
    }
  }

  return { searchItems, getServers, getCategories, syncAllItems };
}

module.exports = { createPlayNC };
