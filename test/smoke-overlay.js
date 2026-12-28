// In-game overlay: the selected items show in a click-through, unfocusable window at the bottom right.
const {app,BrowserWindow,screen}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const dir=fs.mkdtempSync(path.join(app.getPath('temp'),'aion-overlay-'));
app.setPath('userData',dir);
const prices={610610013:{price:4499,worldPrice:4588,ok:true},610670042:{price:null,worldPrice:7490,worldListings:9,ok:true}};
fs.writeFileSync(path.join(dir,'aion2-data.json'),JSON.stringify({settings:{autoRefresh:false,watchlist:['610610013','610670042']},
  questPrices:{'EU-1316':{at:new Date().toISOString(),prices}},alerts:[]}));
global.fetch=async()=>{throw Error('offline fixture')};
require('../main');
setTimeout(()=>app.exit(2),30000);
let first=true;
app.on('browser-window-created',(_,win)=>{
  if(!first)return;first=false;
  win.hide();
  win.webContents.once('did-finish-load',async()=>{
    const js=code=>win.webContents.executeJavaScript(code);
    const overlay=()=>BrowserWindow.getAllWindows().find(w=>w!==win);
    async function waitFor(check) {
      const deadline = Date.now() + 4000;
      do {
        if (await check()) return true;
        await new Promise(resolve => setTimeout(resolve, 50));
      } while (Date.now() < deadline);
      return false;
    }
    try{
      assert.ok(await waitFor(() => js("!!state.store && !!$('#overlayToggle')")), 'overlay controls ready');
      await js("changeWatch('610610013',true);changeWatch('610670042',true);1");
      assert.equal(overlay()?.isVisible()??false,false,'off by default');
      await js("$('#overlayToggle').click();1");
      const background = () => overlay()?.isVisible() ?? false;
      assert.ok(await waitFor(background), 'overlay shown while the app is in the background');
      const o=overlay();
      assert.equal(o.isFocusable(),false);assert.equal(o.isAlwaysOnTop(),true);
      const b=o.getBounds(),area=screen.getPrimaryDisplay().workArea;
      assert.ok(b.x+b.width<=area.x+area.width && b.x+b.width>area.x+area.width-40,'right edge');
      assert.ok(b.y+b.height<=area.y+area.height && b.y+b.height>area.y+area.height-40,'bottom edge');
      assert.ok(await waitFor(() => o.webContents.executeJavaScript("document.querySelectorAll('.row').length===2")), 'overlay rendered both items');
      const text=await o.webContents.executeJavaScript("document.getElementById('box').innerText");
      console.log(text.replace(/\n/g,' | '));
      assert.match(text,/Odyle/);assert.match(text,/4\.499/);assert.match(text,/7\.490/);assert.match(text,/World/);
      assert.equal(await js("state.store.settings.overlay"),true);
      win.show();
      win.focus();
      const foreground=()=>win.isVisible() && win.isFocused() && !win.isMinimized();
      const focused=await waitFor(foreground);
      if (focused) {
        assert.ok(await waitFor(() => foreground() && !o.isVisible()), 'hidden while the visible main window has focus');
        console.log('PASS overlay foreground focus');
      } else {
        console.error('BLOCKED overlay foreground focus: Windows did not focus the visible main window');
      }
      win.hide();
      assert.ok(await waitFor(background), 'overlay shown again after hiding the main window');
      await js("$('#overlayToggle').click();1");
      assert.ok(await waitFor(() => !o.isVisible()), 'turned off');
      console.log('PASS overlay background and toggle-off');
      app.exit(focused ? 0 : 3);
    }catch(error){console.error(error);app.exit(1)}
  });
});
