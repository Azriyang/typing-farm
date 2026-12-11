/* ============================================================
   electron/preload.cjs — 主进程与渲染进程之间的桥
   ------------------------------------------------------------
   只暴露白名单接口。渲染进程拿不到 require、拿不到 fs，
   只能看到两组存档读写方法。
   ============================================================ */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('__FARM_DESKTOP__', {
  /** 真实存档文件（platform.ts 的 DesktopFileAdapter 用） */
  storage: {
    get: (key) => ipcRenderer.sendSync('storage:get', key),
    set: (key, value) => ipcRenderer.sendSync('storage:set', key, value),
    remove: (key) => ipcRenderer.sendSync('storage:remove', key)
  }
});
