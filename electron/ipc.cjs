/* ============================================================
   electron/ipc.cjs — 存档文件的 IPC 实现
   ------------------------------------------------------------
   从 main.cjs 抽出来，好处是能用 scripts/electron-smoke.cjs
   单独跑一遍端到端测试（不依赖真实窗口交互）。

   只做一件事：把渲染进程的 key/value 落到真实文件。
   没有任何网络请求——一期的发行版不接外部服务。
   ============================================================ */

const { ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

/**
 * @param {{ saveDir: string }} paths
 */
function registerIpc(paths) {
  const { saveDir } = paths;
  fs.mkdirSync(saveDir, { recursive: true });

  /* ---------------- 存档 ---------------- */

  const keyToFile = (key) => {
    const safe = String(key).replace(/[^a-zA-Z0-9._-]/g, '_');
    return path.join(saveDir, safe + '.json');
  };

  ipcMain.on('storage:get', (e, key) => {
    try {
      e.returnValue = fs.readFileSync(keyToFile(key), 'utf8');
    } catch {
      e.returnValue = null;
    }
  });

  ipcMain.on('storage:set', (e, key, value) => {
    try {
      const file = keyToFile(key);
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, String(value), 'utf8');
      fs.renameSync(tmp, file);   // 先写临时文件再改名，避免写一半崩溃留下坏档
      e.returnValue = true;
    } catch {
      e.returnValue = false;
    }
  });

  ipcMain.on('storage:remove', (e, key) => {
    try {
      fs.unlinkSync(keyToFile(key));
      e.returnValue = true;
    } catch {
      e.returnValue = false;
    }
  });
}

module.exports = { registerIpc };
