/* ============================================================
   electron/main.cjs — 桌面壳主进程
   ------------------------------------------------------------
   负责：单实例、建窗口、窗口状态持久化、全屏快捷键、加载 dist。
   存档的 IPC 实现在 ipc.cjs（便于单独做冒烟测试）。

   窗口体验约定：
     - 首次启动：1280×800 居中；记住上次位置 / 大小 / 最大化 / 全屏
     - F11 / Alt+Enter：切换全屏；全屏时 Esc 退出全屏
     - 再启动一次时激活已有窗口，不再开第二只游戏
   ============================================================ */

'use strict';

const { app, BrowserWindow, screen, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { registerIpc } = require('./ipc.cjs');
const {
  readWindowState, writeWindowState, VERSION, MIN_WIDTH, MIN_HEIGHT
} = require('./window-state.cjs');

const DIST = path.join(__dirname, '..', 'dist');

// 冒烟测试隔离用：不让自动测试碰真实存档 / 窗口状态。
// 正常启动不设置这个变量，userData 仍由 Electron 按应用名决定。
if (process.env.TYPING_FARM_USER_DATA) {
  const testDir = path.resolve(process.env.TYPING_FARM_USER_DATA);
  fs.mkdirSync(testDir, { recursive: true });
  app.setPath('userData', testDir);
}

/** @type {BrowserWindow | null} */
let mainWindow = null;
let stateSaveTimer = null;

/* ---------------- 窗口状态 ---------------- */

function windowStatePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function workAreas() {
  return screen.getAllDisplays().map((d) => d.workArea);
}

function snapshotWindowState(win) {
  return {
    version: VERSION,
    bounds: win.getNormalBounds(),
    maximized: win.isMaximized(),
    fullscreen: win.isFullScreen()
  };
}

function persistWindowState(win) {
  if (!win || win.isDestroyed()) return;
  writeWindowState(windowStatePath(), snapshotWindowState(win));
}

function trackWindowState(win) {
  const schedule = () => {
    if (win.isDestroyed()) return;
    if (stateSaveTimer) clearTimeout(stateSaveTimer);
    stateSaveTimer = setTimeout(() => {
      stateSaveTimer = null;
      persistWindowState(win);
    }, 300);
  };
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) {
    win.on(ev, schedule);
  }
  win.on('close', () => {
    if (stateSaveTimer) { clearTimeout(stateSaveTimer); stateSaveTimer = null; }
    persistWindowState(win);
  });
}

/* ---------------- 全屏快捷键 ---------------- */

function bindWindowShortcuts(win) {
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const toggle = input.key === 'F11' || (input.key === 'Enter' && input.alt);
    if (toggle) {
      event.preventDefault();   // 不要让 F11 / Alt+Enter 落到游戏按键里
      if (input.isAutoRepeat) return;
      win.setFullScreen(!win.isFullScreen());
      return;
    }
    if (input.key === 'Escape' && win.isFullScreen()) {
      // 不 preventDefault：退出全屏的同时，Esc 仍交给游戏用来关弹窗 / 取消钓鱼
      win.setFullScreen(false);
    }
  });
}

/* ---------------- 建窗口 ---------------- */

function createWindow() {
  const saved = readWindowState(windowStatePath(), workAreas());
  const win = new BrowserWindow({
    x: saved.bounds.x,
    y: saved.bounds.y,
    width: saved.bounds.width,
    height: saved.bounds.height,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    show: false,
    backgroundColor: '#2d2016',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow = win;
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });
  trackWindowState(win);
  bindWindowShortcuts(win);

  win.once('ready-to-show', () => {
    if (saved.maximized) win.maximize();
    win.show();
    if (saved.fullscreen) win.setFullScreen(true);
  });

  // 游戏是 ES module，必须走 file:// 下的 dist/index.html；
  // 相对路径资源由 vite 的 base: './' 保证
  win.loadFile(path.join(DIST, 'index.html'));

  // 外链交给系统浏览器，不在游戏窗口里跑
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  return win;
}

/* ---------------- 应用生命周期 ---------------- */

// 单实例锁：Steam 里连点两次启动，第二次只负责把已有窗口唤到前面
const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    const userDir = app.getPath('userData');
    registerIpc({
      saveDir: path.join(userDir, 'saves')
    });

    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}