/* ============================================================
   window-state-test.cjs — 窗口状态纯逻辑的回归测试
   ------------------------------------------------------------
   用 node 直接跑（不需要 Electron）：
     node scripts/window-state-test.cjs
   ============================================================ */

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ws = require('../electron/window-state.cjs');

let passed = 0;
let failed = 0;
function it(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (err) {
    failed++;
    console.error('  ✗ ' + name + '\n    ' + (err && err.message));
  }
}

const HD = { x: 0, y: 0, width: 1920, height: 1040 };
const RIGHT = { x: 1920, y: 0, width: 1920, height: 1040 };

it('首次启动：默认 1280×800，在可用区域内居中', () => {
  const s = ws.normalizeWindowState(null, [HD]);
  assert.deepEqual(s.bounds, { x: 320, y: 120, width: 1280, height: 800 });
  assert.equal(s.maximized, false);
  assert.equal(s.fullscreen, false);
});

it('合法位置 / 大小原样恢复（连同最大化 / 全屏标记）', () => {
  const s = ws.normalizeWindowState(
    { bounds: { x: 100, y: 80, width: 1400, height: 900 }, maximized: true, fullscreen: true },
    [HD]
  );
  assert.deepEqual(s.bounds, { x: 100, y: 80, width: 1400, height: 900 });
  assert.equal(s.maximized, true);
  assert.equal(s.fullscreen, true);
});

it('超出屏幕的大小会被压回可用区域', () => {
  const s = ws.normalizeWindowState({ bounds: { x: 0, y: 0, width: 5000, height: 5000 } }, [HD]);
  assert.deepEqual(s.bounds, { x: 0, y: 0, width: 1920, height: 1040 });
});

it('完全在屏幕外的旧位置会回到主屏居中，而不是打开一个看不见的窗', () => {
  const s = ws.normalizeWindowState(
    { bounds: { x: 5000, y: 5000, width: 1280, height: 800 } },
    [HD]
  );
  assert.deepEqual(s.bounds, { x: 320, y: 120, width: 1280, height: 800 });
});

it('只剩一条边的窗口会被拉回屏幕内', () => {
  const s = ws.normalizeWindowState(
    { bounds: { x: 1700, y: 900, width: 1280, height: 800 } },
    [HD]
  );
  assert.deepEqual(s.bounds, { x: 640, y: 240, width: 1280, height: 800 });
});

it('第二块屏幕（负坐标 / 正坐标）上的位置能保留', () => {
  const left = { x: -1920, y: 0, width: 1920, height: 1040 };
  const s = ws.normalizeWindowState(
    { bounds: { x: -1800, y: 100, width: 1280, height: 800 } },
    [HD, left]
  );
  assert.deepEqual(s.bounds, { x: -1800, y: 100, width: 1280, height: 800 });
  const r = ws.normalizeWindowState(
    { bounds: { x: 2200, y: 100, width: 1280, height: 800 } },
    [HD, RIGHT]
  );
  assert.deepEqual(r.bounds, { x: 2200, y: 100, width: 1280, height: 800 });
});

it('坏数据 / 空数据不会抛异常', () => {
  for (const bad of [undefined, null, {}, { bounds: null }, { bounds: { x: 'a', width: Infinity } }]) {
    const s = ws.normalizeWindowState(bad, [HD]);
    assert.equal(Number.isFinite(s.bounds.x), true);
    assert.equal(Number.isFinite(s.bounds.width), true);
  }
});

it('读写窗口状态：文件不存在 / 损坏时回退，写入后可读回', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'typing-farm-state-'));
  const file = path.join(dir, 'nested', 'window-state.json');
  const first = ws.readWindowState(file, [HD]);
  assert.deepEqual(first.bounds, { x: 320, y: 120, width: 1280, height: 800 });
  assert.equal(ws.writeWindowState(file, {
    version: ws.VERSION,
    bounds: { x: 40, y: 50, width: 1100, height: 700 },
    maximized: false,
    fullscreen: false
  }), true);
  const again = ws.readWindowState(file, [HD]);
  assert.deepEqual(again.bounds, { x: 40, y: 50, width: 1100, height: 700 });
  fs.writeFileSync(file, '{broken', 'utf8');
  const recovered = ws.readWindowState(file, [HD]);
  assert.deepEqual(recovered.bounds, { x: 320, y: 120, width: 1280, height: 800 });
  fs.rmSync(dir, { recursive: true, force: true });
});

console.log(`\n窗口状态测试：${passed}/${passed + failed} 通过`);
if (failed > 0) process.exit(1);