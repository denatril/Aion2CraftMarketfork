// Aion2 Craft Market - Electron main process
const { app, BrowserWindow, ipcMain, dialog, shell, Notification, screen, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const { getJson } = require('./services/http');
const { createPlayNC } = require('./services/plaync');
const { createMarketRefresh } = require('./main/market-refresh');
const fs = require('fs');

const SETTINGS_VERSION = 5;

// ---------- local store ----------
const DEFAULT_STORE = {
  version: 1,
  settings: {
    locale: 'en-US',
    region: 'EU',
    serverId: 1316, // EU Bakarma (Elyos)
    priceSource: 'questlog',
    priceCacheMinutes: 10,
    autoRefresh: true, // refresh prices every 5 minutes and show suggestions

    salesTaxPct: 10,
    worldTaxPct: 20
  },
  items: {},        // id -> { id, name, image, grade, category, tradable }
  recipes: {},      // itemId -> [ { id, type, name, outputQty, fee, ingredients:[{itemId, qty}] } ]
  sources: {},      // itemId -> [ "Drop: ...", "NPC: ..." ]
  manualPrices: {}, // serverKey -> { itemId: price }
  manualWorldPrices: {}, // serverKey -> { itemId: World Market price }
  favorites: []
};

function storePath() { return path.join(app.getPath('userData'), 'aion2-data.json'); }

function loadStore() {
  let st;
  try {
    const raw = JSON.parse(fs.readFileSync(storePath(), 'utf8'));
    st = { ...DEFAULT_STORE, ...raw, settings: { ...DEFAULT_STORE.settings, ...(raw.settings || {}) } };
  } catch {
    st = JSON.parse(JSON.stringify(DEFAULT_STORE));
  }
  if ((st.settingsVersion || 1) < 2) {
    // v0.1 used NA server ids for every region; move to EU Bakarma (Elyos)
    st.settings.region = 'EU'; st.settings.serverId = 1316;
  }
  if ((st.settingsVersion || 1) < 3 && Number(st.settings.salesTaxPct) === 15) {
    // server market tax is 10% (World Market 20%)
    st.settings.salesTaxPct = 10;
  }
  if (st.settings.priceSource !== 'manual') st.settings.priceSource = 'questlog';
  if ((st.settingsVersion || 1) < 5 && st.settings.exchangeCacheMinutes)
    st.settings.priceCacheMinutes = st.settings.exchangeCacheMinutes;
  st.settingsVersion = SETTINGS_VERSION;
  return st;
}

// Bundled recipe/source data (generated from aion2hub.com pages of the Global client).
function applySeed(st) {
  let seed;
  try { seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'seed.json'), 'utf8')); }
  catch { return false; }
  if (st.seedVersion === seed.version) return false;
  for (const [id, it] of Object.entries(seed.items || {})) {
    const cur = st.items[id] || {};
    st.items[id] = { id: Number(id), ...it, ...cur, name: cur.name || it.name, grade: cur.grade || it.grade };
  }
  for (const [id, list] of Object.entries(seed.recipes || {})) {
    const mine = (st.recipes[id] || []).filter(r => r.origin !== 'aion2hub');
    st.recipes[id] = [...list.map(r => ({ ...r, origin: 'aion2hub' })), ...mine];
  }
  for (const [id, list] of Object.entries(seed.sources || {})) {
    const mine = (st.sources[id] || []).filter(x => x.origin !== 'aion2hub');
    st.sources[id] = [...list.map(x => ({ ...x, origin: 'aion2hub' })), ...mine];
  }
  st.seedVersion = seed.version;
  st.seedInfo = { version: seed.version, generatedAt: seed.generatedAt, source: seed.source, recipeItems: Object.keys(seed.recipes || {}).length };
  return true;
}

let store;
function saveStore() {
  const tmp = storePath() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmp, storePath());
}

let playNC, marketRefresh;

let mainWin = null;

// ---------- IPC ----------
function registerIpc() {
  ipcMain.handle('trade:catalog',()=>require('./data/trade-catalog.json'));
  ipcMain.handle('morph:routes',()=>require('./data/morph.json').routes);
  // Prices saved by an older version may list items that have no name yet: look them up before the first render.
  ipcMain.handle('store:get', async () => {
    const ids = Object.values(store.questPrices || {}).flatMap(p => Object.keys(p?.prices || {}));
    await Promise.race([marketRefresh.fillMissingNames(ids).catch(e => console.warn('item names:', e.message)), new Promise(r => setTimeout(r, 8000))]);
    return store;
  });
  ipcMain.handle('store:patch', (_e, patch) => {
    // patch: { settings?, items?, recipes?, sources?, manualPrices?, favorites? } - shallow merge per top-level key
    for (const [k, v] of Object.entries(patch || {})) {
      if (k === 'settings') store.settings = { ...store.settings, ...v };
      else store[k] = v;
    }

    saveStore();
    return store;
  });
  ipcMain.handle('items:search', (_e, args) => playNC.searchItems(args));
  ipcMain.handle('servers:list', (_e, region) => playNC.getServers(region));
  ipcMain.handle('items:syncAll', (e) => playNC.syncAllItems(e.sender));
  ipcMain.handle('categories:list', () => playNC.getCategories());

  ipcMain.handle('price:questMarkets', (_,source) => {
    if (store.settings.priceSource !== 'questlog') throw Error('Otomatik fiyatlar kapalı');
    return marketRefresh.refreshQuestMarkets(source==='exchange'?'exchange':'questlog');
  });
  ipcMain.handle('price:itemRange', (event, itemId, world) => {
    const {priceSource, region, serverId} = store.settings;
    if (event.sender !== mainWin.webContents || priceSource !== 'questlog') throw Error('Market unavailable');
    const marketId = world ? store.questPrices?.[region + '-' + serverId]?.worldId : serverId;
    return require('./market').fetchItemRange(Number(itemId), Number(marketId), getJson);
  });
  ipcMain.handle('price:history', (event, itemId, world, range) => {
    const {priceSource, region, serverId} = store.settings;
    if (event.sender !== mainWin.webContents || priceSource !== 'questlog') throw Error('Market unavailable');
    const marketId = world ? store.questPrices?.[region + '-' + serverId]?.worldId : serverId;
    if (!marketId) throw Error('World Market unknown');
    return require('./market').fetchItemHistory(Number(itemId), Number(marketId), String(range), getJson);
  });
  // Price alerts: a Windows notification, and the taskbar button flashes while the window is in the background.
  ipcMain.handle('notify:show', (event, title, body, action) => {
    if (event.sender !== mainWin.webContents) return false;
    const text = v => String(v ?? '').slice(0, 300);
    if (!mainWin.isFocused()) mainWin.flashFrame(true);
    if (!Notification.isSupported()) return false;
    const n = new Notification({ title: text(title), body: text(body) });
    // clicking brings the window back (also from the tray) and opens the list the notification is about
    n.on('click', () => { showMain(); if (typeof action === 'string' && mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('notify:click', action.slice(0, 40)); });
    n.show();
    return true;
  });
  ipcMain.handle('price:ranges', () => {
    if (store.settings.priceSource !== 'questlog') throw Error('Otomatik fiyatlar kapalı');
    return marketRefresh.refreshPriceRanges();
  });

  ipcMain.handle('data:export', async () => {
    const r = await dialog.showSaveDialog({ defaultPath: 'aion2-tarifler.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return false;
    const { items, recipes, sources } = store;
    fs.writeFileSync(r.filePath, JSON.stringify({ format: 'aion2-craft-market', version: 1, items, recipes, sources }, null, 2));
    return r.filePath;
  });
  ipcMain.handle('data:import', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const d = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
    store.items = { ...store.items, ...(d.items || {}) };
    store.recipes = { ...store.recipes, ...(d.recipes || {}) };
    store.sources = { ...store.sources, ...(d.sources || {}) };
    saveStore();
    return store;
  });
  ipcMain.handle('open:external', (_e, url) => {
    if (typeof url === 'string' && /^https:\/\//.test(url)) shell.openExternal(url);
  });
}

// ---------- in-game overlay ----------
// A separate always-on-top window at the bottom right of the screen with the selected items.
// It is click-through and never takes focus. It does not read from or inject into the game.
let overlayWin = null, overlayData = null, overlayOn = false;
const OVERLAY_W = 360, OVERLAY_H = 420, OVERLAY_MARGIN = 16;
function placeOverlay() {
  const area = screen.getPrimaryDisplay().workArea;
  overlayWin.setBounds({ x: area.x + area.width - OVERLAY_W - OVERLAY_MARGIN, y: area.y + area.height - OVERLAY_H - OVERLAY_MARGIN, width: OVERLAY_W, height: OVERLAY_H });
}
function ensureOverlay() {
  if (overlayWin && !overlayWin.isDestroyed()) return overlayWin;
  overlayWin = new BrowserWindow({
    width: OVERLAY_W, height: OVERLAY_H, show: false, frame: false, transparent: true, resizable: false, movable: false,
    focusable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, fullscreenable: false,
    webPreferences: { preload: path.join(__dirname, 'overlay-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  overlayWin.setIgnoreMouseEvents(true);
  overlayWin.setVisibleOnAllWorkspaces(true);
  placeOverlay();
  overlayWin.loadFile(path.join(__dirname, 'renderer', 'overlay.html'));
  overlayWin.webContents.on('did-finish-load', () => { if (overlayData) overlayWin.webContents.send('overlay:data', overlayData); });
  overlayWin.on('closed', () => { overlayWin = null; });
  return overlayWin;
}
// Shown while the app is in the background (for example while playing), hidden while the app has focus.
function syncOverlay() {
  const background = mainWin && !mainWin.isDestroyed() && (!mainWin.isFocused() || !mainWin.isVisible() || mainWin.isMinimized());
  const want = overlayOn && overlayData?.items?.length && background;
  if (!want) { if (overlayWin && !overlayWin.isDestroyed()) overlayWin.hide(); return; }
  const win = ensureOverlay();
  placeOverlay();
  if (!win.isVisible()) win.showInactive();
}
ipcMain.handle('overlay:set', (_e, on, data) => {
  overlayOn = !!on;
  if (data) overlayData = data;
  if (overlayWin && !overlayWin.isDestroyed() && overlayData) overlayWin.webContents.send('overlay:data', overlayData);
  syncOverlay();
  return overlayOn;
});

// ---------- System tray ----------
// The window's X hides the app to the tray (bottom right); the tray icon reopens it, and its menu quits.
let tray = null, quitting = false, trayLang = 'tr';
const TRAY_TEXT = {
  tr: { open: 'Aç', quit: 'Çıkış', hint: 'Uygulama sağ altta çalışmaya devam ediyor. Açmak için simgeye tıkla, kapatmak için sağ tıklayıp Çıkış de.' },
  en: { open: 'Open', quit: 'Quit', hint: 'The app keeps running at the bottom right. Click the icon to open it, right-click it and choose Quit to close it.' }
};
function showMain() {
  if (!mainWin || mainWin.isDestroyed()) { createWindow(); return; }
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.show();
  mainWin.focus();
}
function buildTrayMenu() {
  const t = TRAY_TEXT[trayLang];
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: t.open, click: showMain },
    { type: 'separator' },
    { label: t.quit, click: () => { quitting = true; app.quit(); } }
  ]));
}
function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.ico')));
  tray.setToolTip('Aion2 Craft Market');
  tray.on('click', showMain);
  buildTrayMenu();
}
app.on('before-quit', () => { quitting = true; });
ipcMain.handle('tray:language', (_e, lang) => { trayLang = lang === 'en' ? 'en' : 'tr'; if (tray) buildTrayMenu(); });

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1000, minHeight: 600,
    backgroundColor: '#0f1420',
    title: 'Aion2 Craft Market',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.webContents.once('did-finish-load', () => {
    require('./updater').checkForUpdate(app, win).catch(error => console.warn('Update:', error.message));
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWin = win;
  win.on('focus', syncOverlay);
  for (const ev of ['blur', 'minimize', 'restore', 'hide', 'show']) win.on(ev, syncOverlay);
  win.on('close', event => {
    if (quitting || !tray) return;
    event.preventDefault();
    win.hide();
    // explain it once, the first time the window goes to the tray
    if (!store.trayHintShown) {
      store.trayHintShown = true;
      saveStore();
      tray.displayBalloon({ iconType: 'info', title: 'Aion2 Craft Market', content: TRAY_TEXT[trayLang].hint });
    }
  });
  win.on('closed', () => { if (overlayWin && !overlayWin.isDestroyed()) overlayWin.destroy(); });
}

if (app.isPackaged && !app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(() => {
  store = loadStore();
  applySeed(store);
  saveStore();
  playNC = createPlayNC(store, saveStore, getJson);
  marketRefresh = createMarketRefresh(store, saveStore, getJson);
  registerIpc();
  createWindow();
  createTray();
  // starting the app again while it sits in the tray brings the window back
  app.on('second-instance', showMain);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

let questPending;
ipcMain.handle('quest:bakarma', e=>{
  if(e.sender!==mainWin.webContents) throw Error('Geçersiz pencere');
  if(!questPending) questPending=require('./questlog').fetchPage(1).finally(()=>{questPending=null});
  return questPending;
});
