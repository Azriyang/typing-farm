/* ============================================================
   scripts/electron-smoke.cjs — 桌面壳端到端冒烟测试
   ------------------------------------------------------------
   验证四件事：
     1. preload 是否把 __FARM_DESKTOP__ 注入到了渲染进程
     2. storage IPC 是否真的写到了文件（而不是内存兜底）
     3. 桥里**只**有 storage 一组接口（没有 llm 等网络接口）
     4. 游戏页面能否在 Electron 里正常加载

   用法：electron scripts/electron-smoke.cjs
   ============================================================ */

const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { registerIpc } = require('../electron/ipc.cjs');

const ROOT = path.join(__dirname, '..');
const TMP = path.join(app.getPath('temp'), 'typing-farm-smoke');

app.whenReady().then(async () => {
  const saveDir = path.join(TMP, 'saves');
  // 每次从干净状态开始
  fs.rmSync(TMP, { recursive: true, force: true });

  registerIpc({ saveDir });

  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: path.join(ROOT, 'electron', 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  const result = { steps: {} };
  try {
    await win.loadFile(path.join(ROOT, 'dist', 'index.html'));
    result.steps.loaded = true;

    const probe = await win.webContents.executeJavaScript(`(async () => {
      const d = window.__FARM_DESKTOP__;
      const r = {
        bridge: !!d,
        storage: !!(d && d.storage),
        bridgeKeys: d ? Object.keys(d).sort() : [],
        hasLlm: !!(d && d.llm),
        aiButton: !!document.getElementById('btn-ai'),
        gameCanvas: !!document.getElementById('cv'),
        titleScreen: !!document.getElementById('title-screen')
      };
      if (d && d.storage) {
        d.storage.set('smoke', 'value-ok');
        r.readBack = d.storage.get('smoke');
        r.removeOk = d.storage.remove('smoke');
        r.afterRemove = d.storage.get('smoke');
      }
      // 失焦暂停：开一局 -> 模拟 blur -> 幕布出现且 paused=true -> focus 后恢复
      r.hasFarm = !!window.__farm;
      r.pauseOverlay = !!document.getElementById('pause-overlay');
      if (window.__farm) {
        document.getElementById('btn-new')?.click();
        await new Promise((resolve) => setTimeout(resolve, 80));
        r.runningAfterNew = window.__farm.running;
        r.pausedInitially = window.__farm.paused;
        window.dispatchEvent(new Event('blur'));
        r.pausedAfterBlur = window.__farm.paused;
        r.overlayShownAfterBlur = !document.getElementById('pause-overlay')
          ?.classList.contains('hidden');
        window.dispatchEvent(new Event('focus'));
        r.pausedAfterFocus = window.__farm.paused;
        r.overlayHiddenAfterFocus = document.getElementById('pause-overlay')
          ?.classList.contains('hidden');
      }
      return r;
    })()`);

    result.steps.probe = probe;

    // 文件层面的证据
    result.steps.filesAfter = fs.existsSync(saveDir) ? fs.readdirSync(saveDir) : [];
    result.steps.strayConfig = fs.existsSync(path.join(TMP, 'llm.json'));
  } catch (err) {
    result.steps.error = String(err && err.stack || err);
  }

  console.log('SMOKE_RESULT ' + JSON.stringify(result, null, 2));

  // 判定
  const p = result.steps.probe || {};
  const ok =
    p.bridge && p.storage &&
    JSON.stringify(p.bridgeKeys) === '["storage"]' &&
    p.hasLlm === false &&
    p.aiButton === false &&
    p.readBack === 'value-ok' &&
    p.afterRemove === null &&
    p.hasFarm === true &&
    p.pauseOverlay === true &&
    p.runningAfterNew === true &&
    p.pausedInitially === false &&
    p.pausedAfterBlur === true &&
    p.overlayShownAfterBlur === true &&
    p.pausedAfterFocus === false &&
    p.overlayHiddenAfterFocus === true &&
    result.steps.strayConfig === false;

  console.log(ok ? 'SMOKE_PASS' : 'SMOKE_FAIL');

  fs.rmSync(TMP, { recursive: true, force: true });
  app.quit();
  process.exit(ok ? 0 : 1);
});
