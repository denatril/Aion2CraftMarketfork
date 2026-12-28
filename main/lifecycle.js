'use strict';

const path = require('path');

function createLifecycle({ app, BrowserWindow, screen, Tray, Menu, nativeImage }, getStore, saveStore) {
  const root = path.join(__dirname, '..');
  let mainWin = null;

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
      webPreferences: { preload: path.join(root, 'overlay-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    overlayWin.setAlwaysOnTop(true, 'screen-saver');
    overlayWin.setIgnoreMouseEvents(true);
    overlayWin.setVisibleOnAllWorkspaces(true);
    placeOverlay();
    overlayWin.loadFile(path.join(root, 'renderer', 'overlay.html'));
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
  function setOverlay(on, data) {
    overlayOn = !!on;
    if (data) overlayData = data;
    if (overlayWin && !overlayWin.isDestroyed() && overlayData) overlayWin.webContents.send('overlay:data', overlayData);
    syncOverlay();
    return overlayOn;
  }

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
    tray = new Tray(nativeImage.createFromPath(path.join(root, 'build', 'icon.ico')));
    tray.setToolTip('Aion2 Craft Market');
    tray.on('click', showMain);
    buildTrayMenu();
  }
  app.on('before-quit', () => { quitting = true; });
  function setTrayLanguage(lang) { trayLang = lang === 'en' ? 'en' : 'tr'; if (tray) buildTrayMenu(); }

  function createWindow() {
    const win = new BrowserWindow({
      width: 1440, height: 900, minWidth: 1000, minHeight: 600,
      backgroundColor: '#0f1420',
      title: 'Aion2 Craft Market',
      icon: path.join(root, 'build', 'icon.png'),
      autoHideMenuBar: true,
      webPreferences: { preload: path.join(root, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    win.webContents.once('did-finish-load', () => {
      require('../updater').checkForUpdate(app, win).catch(error => console.warn('Update:', error.message));
    });
    win.loadFile(path.join(root, 'renderer', 'index.html'));
    mainWin = win;
    win.on('focus', syncOverlay);
    for (const ev of ['blur', 'minimize', 'restore', 'hide', 'show']) win.on(ev, syncOverlay);
    win.on('close', event => {
      if (quitting || !tray) return;
      event.preventDefault();
      win.hide();
      // explain it once, the first time the window goes to the tray
      if (!getStore().trayHintShown) {
        getStore().trayHintShown = true;
        saveStore();
        tray.displayBalloon({ iconType: 'info', title: 'Aion2 Craft Market', content: TRAY_TEXT[trayLang].hint });
      }
    });
    win.on('closed', () => { if (overlayWin && !overlayWin.isDestroyed()) overlayWin.destroy(); });
  }

  return { createWindow, createTray, showMain, setOverlay, setTrayLanguage, getWindow: () => mainWin };
}

module.exports = { createLifecycle };
