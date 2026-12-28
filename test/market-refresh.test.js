'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const market = require('../market');
const { createMarketRefresh } = require('../main/market-refresh');

test('market refresh shares requests by source and keeps the original server key', async t => {
  const store = { settings: { region: 'EU', serverId: 1 }, items: {} };
  let release;
  const fetch = t.mock.method(market, 'fetchMarkets', (settings, _, source) => {
    assert.equal(settings.serverId, 1);
    assert.equal(source, 'questlog');
    return new Promise(resolve => { release = resolve; });
  });
  t.mock.method(market, 'fetchItemNames', async () => ({ 123: { name: 'Enriched item' } }));
  const saved = [];
  const refresh = createMarketRefresh(store, () => saved.push(structuredClone(store)), () => {});
  const first = refresh.refreshQuestMarkets('questlog');
  const second = refresh.refreshQuestMarkets('questlog');
  await assert.rejects(refresh.refreshQuestMarkets('exchange'), /zaten/);
  store.settings.serverId = 2;
  release({ prices: { 123: { price: 50 } }, at: 'snapshot' });
  assert.deepEqual(await first, { ok: true, listed: 1, at: 'snapshot' });
  assert.deepEqual(await second, await first);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(saved[0].questPrices['EU-1'].prices[123].price, 50);
  assert.equal(saved[0].items[123], undefined);
  assert.equal(saved[1].items[123].name, 'Enriched item');
  assert.equal(store.questPrices['EU-2'], undefined);
});

test('market and range failures clear pending work and enrichment cannot undo a snapshot', async t => {
  const store = { settings: { region: 'EU', serverId: 1 }, items: {} };
  const snapshot = { prices: { 123: { price: 50 }, 456: { worldPrice: 30 } }, at: 'snapshot' };
  let marketCalls = 0;
  t.mock.method(market, 'fetchMarkets', async () => {
    if (!marketCalls++) throw Error('market offline');
    return snapshot;
  });
  t.mock.method(market, 'fetchItemNames', async () => { throw Error('names offline'); });
  t.mock.method(console, 'warn', () => {});
  let rangeCalls = 0;
  t.mock.method(market, 'fetchRanges', async (_, __, ids) => {
    assert.deepEqual(ids, ['123']);
    if (!rangeCalls++) throw Error('ranges offline');
    return { ranges: { 123: { low: 40, high: 50 } }, at: 'range' };
  });
  const refresh = createMarketRefresh(store, () => {}, () => {});
  await assert.rejects(refresh.refreshQuestMarkets('questlog'), /market offline/);
  assert.deepEqual(await refresh.refreshQuestMarkets('questlog'), { ok: true, listed: 2, at: 'snapshot' });
  assert.equal(store.questPrices['EU-1'], snapshot);
  await assert.rejects(refresh.refreshPriceRanges(), /ranges offline/);
  const range = refresh.refreshPriceRanges();
  assert.equal(refresh.refreshPriceRanges(), range);
  assert.deepEqual(await range, { ok: true, count: 1, at: 'range' });
  assert.deepEqual(store.priceRanges['EU-1'].ranges[123], { low: 40, high: 50 });
});
