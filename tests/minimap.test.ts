import { test, ok } from './harness';
import { TILE, MAP_W, MAP_H, VIEW_W, VIEW_H } from '../src/world';

// 小地图的换算公式：把地图像素坐标映射到 2px/格的缩略图坐标。
// 这里验证边界，确保视口框/玩家点不会画到小地图外面。
test('小地图坐标换算边界', () => {
  const CELL = 2;
  const mw = MAP_W * CELL, mh = MAP_H * CELL;
  // 相机像素范围
  const maxCamX = MAP_W * TILE - VIEW_W;
  const maxCamY = MAP_H * TILE - VIEW_H;
  ok(maxCamX > 0 && maxCamY > 0, '地图大于视口，相机有移动空间');
  // 最大相机位置换算成格子后，视口框右边缘应落在小地图内
  const vx = Math.floor(maxCamX / TILE) * CELL;
  const vw = Math.ceil(VIEW_W / TILE) * CELL;
  ok(vx + vw <= mw + CELL, `视口框右边缘 ${vx + vw} 不超过小地图宽 ${mw}+容差`);
  const vy = Math.floor(maxCamY / TILE) * CELL;
  const vh = Math.ceil(VIEW_H / TILE) * CELL;
  ok(vy + vh <= mh + CELL, `视口框下边缘 ${vy + vh} 不超过小地图高 ${mh}+容差`);
  // 玩家在地图最右下角时，标点落在小地图内
  const px = Math.floor((MAP_W * TILE - 1) / TILE) * CELL;
  const py = Math.floor((MAP_H * TILE - 1) / TILE) * CELL;
  ok(px < mw && py < mh, '玩家点落在小地图范围内');
  // 地图最左上角玩家在 (0,0)
  ok(Math.floor(0 / TILE) * CELL === 0, '左上角玩家换算为 0');
});
