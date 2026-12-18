/* ============================================================
   electron/window-state.cjs — 窗口位置 / 尺寸 / 全屏状态的纯逻辑
   ------------------------------------------------------------
   主进程把屏幕的 workArea 列表传进来，这里负责：
     - 新玩家：默认 1280×800，居中
     - 老玩家：恢复上次的普通窗口边界、最大化与全屏
     - 显示器换了 / 分辨率变了：把窗口拉回可见区域，不让人“开了个看不见的窗”

   不依赖 electron，可单独在 node 里测。
   ============================================================ */

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const VERSION = 1;
const DEFAULT_WIDTH = 1280;
const DEFAULT_HEIGHT = 800;
/** 与 main.cjs 的 BrowserWindow minimum 保持一致 */
const MIN_WIDTH = 1024;
const MIN_HEIGHT = 600;
/** 至少要和某块屏幕有这么大一块重叠，才认为这个位置还能恢复 */
const MIN_VISIBLE_W = 120;
const MIN_VISIBLE_H = 60;

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function validArea(a) {
  return a && isFiniteNumber(a.x) && isFiniteNumber(a.y) &&
    isFiniteNumber(a.width) && isFiniteNumber(a.height) &&
    a.width > 0 && a.height > 0;
}

function overlap(a, b) {
  const x = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return x * y;
}

/** 返回 (x, y, width, height) 已保证在屏幕内；主屏用 workAreas[0] */
function normalizeWindowState(raw, workAreas) {
  const areas = (Array.isArray(workAreas) ? workAreas : []).filter(validArea);
  const primary = areas[0] || { x: 0, y: 0, width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT };
  const b = raw && typeof raw.bounds === 'object' && raw.bounds ? raw.bounds : {};

  const maxW = Math.max(1, Math.floor(primary.width));
  const maxH = Math.max(1, Math.floor(primary.height));
  const minW = Math.min(MIN_WIDTH, maxW);
  const minH = Math.min(MIN_HEIGHT, maxH);
  const width = clamp(Math.round(isFiniteNumber(b.width) ? b.width : DEFAULT_WIDTH), minW, maxW);
  const height = clamp(Math.round(isFiniteNumber(b.height) ? b.height : DEFAULT_HEIGHT), minH, maxH);

  const hasXY = isFiniteNumber(b.x) && isFiniteNumber(b.y);
  const candidate = { x: hasXY ? Math.round(b.x) : 0, y: hasXY ? Math.round(b.y) : 0, width, height };

  let area = primary;
  let onScreen = false;
  if (hasXY) {
    let best = 0;
    for (const a of areas) {
      const o = overlap(candidate, a);
      // 只碰一点边不算“还能用”，否则会出现只剩 1px 的窗
      if (o >= MIN_VISIBLE_W * MIN_VISIBLE_H && o > best) { best = o; area = a; onScreen = true; }
    }
  }

  let x;
  let y;
  if (onScreen) {
    x = clamp(candidate.x, area.x, area.x + area.width - width);
    y = clamp(candidate.y, area.y, area.y + area.height - height);
  } else {
    x = Math.round(area.x + (area.width - width) / 2);
    y = Math.round(area.y + (area.height - height) / 2);
  }

  return {
    version: VERSION,
    bounds: { x, y, width, height },
    maximized: !!(raw && raw.maximized === true),
    fullscreen: !!(raw && raw.fullscreen === true)
  };
}

function readWindowState(file, workAreas) {
  let raw = null;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    raw = null;
  }
  return normalizeWindowState(raw, workAreas);
}

/** 原子写入：先写临时文件再改名，避免写一半关机留下坏 JSON */
function writeWindowState(file, state) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, file);
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  VERSION,
  DEFAULT_WIDTH,
  DEFAULT_HEIGHT,
  MIN_WIDTH,
  MIN_HEIGHT,
  normalizeWindowState,
  readWindowState,
  writeWindowState
};