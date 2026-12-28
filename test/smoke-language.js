'use strict';

const { app } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const profile = fs.mkdtempSync(path.join(app.getPath('temp'), 'aion-language-'));
app.setPath('userData', profile);
fs.writeFileSync(path.join(profile, 'aion2-data.json'), JSON.stringify({
  settings: { priceSource: 'manual', autoRefresh: false }
}));
global.fetch = async () => { throw Error('offline fixture'); };

app.once('browser-window-created', (_, win) => {
  win.webContents.once('did-finish-load', async () => {
    const js = source => win.webContents.executeJavaScript(source);
    try {
      await js(`new Promise((resolve, reject) => {
        const deadline = Date.now() + 5000;
        const check = setInterval(() => {
          if (state.store && state.morphs.size) {
            clearInterval(check); resolve();
          } else if (Date.now() > deadline) {
            clearInterval(check); reject(Error('Renderer did not become ready'));
          }
        }, 25);
      })`);
      assert.deepEqual(await js(`(() => {
        setLanguage('en');
        const en = [document.documentElement.lang, fmt(1234), uiPercent(12)];
        setLanguage('tr');
        return [...en, document.documentElement.lang, fmt(1234), uiPercent(12)];
      })()`), ['en', '1,234', '12%', 'tr', '1.234', '%12']);
      await js("document.querySelector('#settingsBtn').click()");
      assert.ok(await js("document.querySelector('#modalRoot').childElementCount"));
      await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))");
      assert.equal(await js("document.querySelector('#modalRoot').childElementCount"), 0);
      console.log('TR/EN formatting and event bindings passed');
      app.exit(0);
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});
setTimeout(() => app.exit(2), 15000);
require('../main');
