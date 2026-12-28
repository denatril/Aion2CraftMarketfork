'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { registerMarketIpc, registerDesktopIpc } = require('../main/ipc');

test('market IPC preserves source selection, sender checks and World history routing', async () => {
  const handlers = new Map();
  const ipc = { handle: (channel, handler) => handlers.set(channel, handler) };
  const sender = {};
  const lifecycle = { getWindow: () => ({ webContents: sender }) };
  const store = { settings: { priceSource: 'questlog', region: 'EU', serverId: 1 }, questPrices: {} };
  const request = async url => {
    const input = JSON.parse(new URL(url).searchParams.get('input'));
    assert.equal(input.serverId, 7);
    assert.equal(input.itemId, 123);
    assert.equal(input.range, '7d');
    return { result: { data: { points: [[1000, 20, 30, 25, 4]] } } };
  };
  registerMarketIpc(ipc, store, lifecycle, request, {
    refreshQuestMarkets: source => source,
    refreshPriceRanges: () => ({ ok: true, count: 1 })
  });
  const history = handlers.get('price:history');
  const range = handlers.get('price:itemRange');
  assert.throws(() => history({ sender: {} }, 123, true, '7d'), /Market unavailable/);
  assert.throws(() => range({ sender: {} }, 123, true), /Market unavailable/);
  assert.throws(() => history({ sender }, 123, true, '7d'), /World Market unknown/);
  store.questPrices['EU-1'] = { worldId: 7 };
  assert.deepEqual(await history({ sender }, '123', true, '7d'), [[1000, 20, 30, 25, 4]]);
  assert.equal(handlers.get('price:questMarkets')(null, 'exchange'), 'exchange');
  assert.equal(handlers.get('price:questMarkets')(null, 'other'), 'questlog');
  store.settings.priceSource = 'manual';
  assert.throws(() => history({ sender }, 123, true, '7d'), /Market unavailable/);
  assert.throws(() => handlers.get('price:ranges')(), /kapal/);
});

test('notification and Bakarma IPC reject senders other than the main window', () => {
  const handlers = new Map();
  const ipc = { handle: (channel, handler) => handlers.set(channel, handler) };
  const lifecycle = { getWindow: () => ({ webContents: {} }) };
  registerDesktopIpc(ipc, lifecycle, {});
  const otherWindow = { sender: {} };
  assert.equal(handlers.get('notify:show')(otherWindow, 'title', 'body', 'MustBuy'), false);
  assert.throws(() => handlers.get('quest:bakarma')(otherWindow), /pencere/);
});
