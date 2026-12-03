'use strict';
/**
 * 홍보 도우미 — Electron 주 프로세스.
 * 창 하나를 띄우고, 화면이 부르는 일(app/handlers.js)을 이어 줍니다.
 *   electron . --smoke   창을 띄워 통로가 통하는지만 확인하고 끝냅니다(시험·설치 파일 점검용).
 */
const { app, BrowserWindow, ipcMain, dialog, safeStorage, shell, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const { createHandlers } = require('./handlers');
const { createKeys } = require('./keys');

const SMOKE = process.argv.includes('--smoke');
let win = null;
let core = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1100, height: 760, minWidth: 900, minHeight: 600, title: '홍보 도우미', show: !SMOKE, autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  // 이 창은 프로그램 화면만 보여 줍니다. 다른 주소로 가거나 새 창을 여는 일은 막습니다.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.on('closed', () => { win = null; });
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
}

async function start() {
  const keys = createKeys(safeStorage);
  await keys.loadIntoEnv();                                  // 저장해 둔 AI 키를 풀어 둔다
  core = createHandlers({
    keys,
    appVersion: app.getVersion(),
    emit: (event, payload) => { if (win && !win.isDestroyed()) win.webContents.send('hongbo:event', event, payload); },
    pickFolder: async () => {
      const r = await dialog.showOpenDialog(win, { title: '사진 폴더 고르기', properties: ['openDirectory'] });
      return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
    },
    pickFiles: async () => {
      const r = await dialog.showOpenDialog(win, { title: '사진 고르기', properties: ['openFile', 'multiSelections'], filters: [{ name: '사진 (jpg, png, webp)', extensions: ['jpg', 'jpeg', 'png', 'webp'] }, { name: '모든 파일', extensions: ['*'] }] });
      return r.canceled ? [] : r.filePaths;
    },
    confirm: async message => {
      const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['계속', '취소'], defaultId: 1, cancelId: 1, noLink: true, title: '홍보 도우미', message });
      return r.response === 0;
    },
    openPath: async p => { const err = await shell.openPath(p); if (err) throw new Error('폴더를 열지 못했습니다: ' + err); },
    copyText: text => clipboard.writeText(text),
    defaultPhotoRoot: path.join(app.getPath('documents'), '홍보사진'),
    saveFile: async (name, text) => {
      const r = await dialog.showSaveDialog(win, { title: '진단 보고서 저장', defaultPath: path.join(app.getPath('desktop'), name), filters: [{ name: '텍스트 파일', extensions: ['txt'] }] });
      if (r.canceled || !r.filePath) return null;
      fs.writeFileSync(r.filePath, text, 'utf8');
      return r.filePath;
    }
  });

  ipcMain.handle('hongbo:call', async (event, name, payload) => {
    if (!win || event.sender !== win.webContents) return { __error: '허용되지 않은 요청입니다.' };
    const fn = Object.prototype.hasOwnProperty.call(core.handlers, name) ? core.handlers[name] : null;
    if (!fn) return { __error: '모르는 요청: ' + name };
    try { return { value: await fn(payload) }; } catch (e) { return { __error: (e && e.message) || String(e) }; }
  });

  createWindow();

  if (SMOKE) {
    win.webContents.once('did-finish-load', async () => {
      // 꾸러미 안에서 화면·통로·학교 목록·사진 처리·브라우저 조종 부품이 모두 불리는지 확인한다
      const parts = [];
      let ok = true;
      const step = async (name, fn) => { try { parts.push(name + '=' + await fn()); } catch (e) { ok = false; parts.push(name + '=FAIL(' + String((e && e.message) || e).split('\n')[0] + ')'); } };
      await step('ui', async () => {
        const v = await win.webContents.executeJavaScript("window.hongbo.call('app:info').then(i => i.version + '|' + document.querySelector('#app-version').textContent)");
        if (!v.startsWith(app.getVersion() + '|')) throw new Error(v);
        return app.getVersion();
      });
      await step('schools', async () => { const n = (await core.handlers['schools:search']({ q: '초등학교' })).length; if (!n) throw new Error('학교 목록이 비어 있음'); return n; });
      await step('sharp', async () => { const m = await require('sharp')({ create: { width: 2, height: 2, channels: 3, background: '#fff' } }).jpeg().toBuffer(); return m.length > 0 ? 'ok' : 'empty'; });
      await step('browser', async () => typeof require('playwright-core').chromium.launchPersistentContext === 'function' ? 'ok' : 'missing');
      if (process.env.HONGBO_SMOKE_FAIL) await step('forced', async () => { throw new Error('일부러 낸 실패(시험용)'); });
      console.log((ok ? 'SMOKE OK ' : 'SMOKE FAIL ') + parts.join(' '));
      await core.dispose().catch(() => {});
      app.exit(ok ? 0 : 1);                                   // app.quit() 은 종료 코드를 0 으로 끝낸다. 실패를 실패로 알리려면 exit 를 써야 한다
    });
  } else {
    core.scheduler.start();                                   // 켤 때 한 번, 그 뒤 설정한 시간마다 수집
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();                                                 // 이미 켜져 있으면 그 창을 앞으로
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(start);
  app.on('window-all-closed', () => app.quit());
  let disposing = false;
  app.on('before-quit', e => {
    if (!core || disposing) return;
    disposing = true;
    e.preventDefault();
    core.dispose().catch(() => {}).finally(() => app.quit());   // 수집 주기를 멈추고, 점검용 크롬을 닫는다
  });
}
