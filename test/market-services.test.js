'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createPlayNC } = require('../services/plaync');

test('PlayNC sync reports progress, rejects overlap and releases its guard', async () => {
  const store = { items: {}, settings: { locale: 'en-US' } };
  let release;
  let requests = 0;
  let saves = 0;
  const service = createPlayNC(store, () => saves++, async () => {
    if (!requests++) await new Promise(resolve => { release = resolve; });
    return { contents: [], pagination: { total: 0, lastPage: 1 } };
  });
  const progress = [];
  const run = service.syncAllItems({ send: (channel, payload) => progress.push({ channel, ...payload }) });
  assert.equal((await service.syncAllItems({ send() {} })).ok, false);
  release();
  assert.deepEqual(await run, { ok: true, count: 0 });
  assert.ok(saves > 0);
  assert.ok(progress.length > 0);
  assert.ok(progress.every(event => event.channel === 'items:syncProgress'));
  assert.equal(progress.at(-1).done, 0);
  assert.equal((await service.syncAllItems({ send() {} })).ok, true);
});
