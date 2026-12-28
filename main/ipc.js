'use strict';

function registerMarketIpc(ipcMain, store, lifecycle, getJson, marketRefresh) {
  ipcMain.handle('price:questMarkets', (_,source) => {
    if (store.settings.priceSource !== 'questlog') throw Error('Otomatik fiyatlar kapalı');
    return marketRefresh.refreshQuestMarkets(source==='exchange'?'exchange':'questlog');
  });
  ipcMain.handle('price:itemRange', (event, itemId, world) => {
    const {priceSource, region, serverId} = store.settings;
    if (event.sender !== lifecycle.getWindow().webContents || priceSource !== 'questlog') throw Error('Market unavailable');
    const marketId = world ? store.questPrices?.[region + '-' + serverId]?.worldId : serverId;
    return require('../market').fetchItemRange(Number(itemId), Number(marketId), getJson);
  });
  ipcMain.handle('price:history', (event, itemId, world, range) => {
    const {priceSource, region, serverId} = store.settings;
    if (event.sender !== lifecycle.getWindow().webContents || priceSource !== 'questlog') throw Error('Market unavailable');
    const marketId = world ? store.questPrices?.[region + '-' + serverId]?.worldId : serverId;
    if (!marketId) throw Error('World Market unknown');
    return require('../market').fetchItemHistory(Number(itemId), Number(marketId), String(range), getJson);
  });
  ipcMain.handle('price:ranges', () => {
    if (store.settings.priceSource !== 'questlog') throw Error('Otomatik fiyatlar kapalı');
    return marketRefresh.refreshPriceRanges();
  });
}

function registerDesktopIpc(ipcMain, lifecycle, Notification) {
  ipcMain.handle('overlay:set', (_e, on, data) => lifecycle.setOverlay(on, data));
  ipcMain.handle('tray:language', (_e, lang) => lifecycle.setTrayLanguage(lang));
  // Price alerts: a Windows notification, and the taskbar button flashes while the window is in the background.
  ipcMain.handle('notify:show', (event, title, body, action) => {
    const mainWin = lifecycle.getWindow();
    if (event.sender !== mainWin.webContents) return false;
    const text = v => String(v ?? '').slice(0, 300);
    if (!mainWin.isFocused()) mainWin.flashFrame(true);
    if (!Notification.isSupported()) return false;
    const n = new Notification({ title: text(title), body: text(body) });
    // clicking brings the window back (also from the tray) and opens the list the notification is about
    n.on('click', () => { lifecycle.showMain(); const win = lifecycle.getWindow(); if (typeof action === 'string' && win && !win.isDestroyed()) win.webContents.send('notify:click', action.slice(0, 40)); });
    n.show();
    return true;
  });
  let questPending;
  ipcMain.handle('quest:bakarma', e=>{
    if(e.sender!==lifecycle.getWindow().webContents) throw Error('Geçersiz pencere');
    if(!questPending) questPending=require('../questlog').fetchPage(1).finally(()=>{questPending=null});
    return questPending;
  });
}

module.exports = { registerMarketIpc, registerDesktopIpc };
