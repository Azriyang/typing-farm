/* ============================================================
   render.ts — Canvas 像素渲染
   ============================================================ */

import { CROPS } from './config';
import { mapBuildings, mapDoors, charAt } from './maps';
import {
  TILE, VIEW_W, VIEW_H, T, tileAt, OBJECTS, GREENHOUSE_SLOTS,
  plotTileOf, facingTile, BUILDINGS, PENS, TOWN_BUILDINGS,
  areaUnlocked, plotAreaOf, getScene, sceneSize, isIndoor, FURNITURE, ROOMS, sceneOfAnimal, indoorAnimalPos,
  FARM_DOORS, TOWN_FOUNTAIN, TOWN_WELL
} from './world';
import type { TownBuildingKind, IndoorScene, TownBuilding, ObjectKind } from './world';
import { isWoodKind } from './types';
import type { Weather } from './types';
import { resolveTarget, heldTool, hotbarHasTool } from './action';
import { animalNearInScene, grazingPos, ANIMAL_DEFS, isProductReady } from './animals';
import { villagerNear, VILLAGER_DEFS } from './villagers';
import { TOOLS } from './tools';
import { PALETTES } from './seasons';
import type { Palette } from './seasons';
import { MAT, CHAR, shift, softShadow } from './palette';
import type { GameState, Plot, Dir, CropId, ResNode, Animal, Season, Villager } from './types';

type Ctx = CanvasRenderingContext2D;

let ctx: Ctx;
let base: HTMLCanvasElement;
let dpr = 1;

let camX = 0;
let camY = 0;

/** 当前季节色板；换季时重绘底图 */
let pal: Palette = PALETTES.spring;
/** 当前季节（用于季节装饰层：积雪/落叶/花） */
let curSeason: Season = 'spring';

/** 草场放牧区闸门是否打开（由 game.ts 同步；drawObject 拿不到 GameState） */
let pastureGateOpen = false;
export function setPastureGateOpen(open: boolean): void {
  pastureGateOpen = open;
}

/* ---------------- 粒子 ---------------- */

interface Particle {
  x: number; y: number; vx: number; vy: number;
  life: number; max: number; color: string; size: number; gravity: number;
}

interface FloatText {
  x: number; y: number; text: string; color: string; life: number; max: number; size: number;
}

const particles: Particle[] = [];
const floats: FloatText[] = [];

export function burst(x: number, y: number, color: string, n = 10, power = 1) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = (30 + Math.random() * 90) * power;
    particles.push({
      x, y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - 40 * power,
      life: 0.5 + Math.random() * 0.5,
      max: 1,
      color,
      size: 1 + Math.random() * 2.5,
      gravity: 220
    });
  }
}

export function floatText(x: number, y: number, text: string, color = '#fff6d8', size = 14) {
  floats.push({ x, y, text, color, life: 1.2, max: 1.2, size });
}

/* ---------------- 颜色工具 ---------------- */

/**
 * 确定性 2D 哈希，返回 [0,1)。
 * 注意：JS 位运算是 32 位有符号的，`h * 1274126177` 会溢出成 double 精度再被 `|0` 截断，
 * 早先这里用 `(h ^ (h >> 16)) >>> 0` 只得到 0~0.5（高位被符号位吃掉），
 * 导致所有"随机"位置都挤在格子左上角。改用 Math.imul + 无符号右移修正。
 */
function hash(x: number, y: number): number {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

/* ---------------- 初始化 ---------------- */

export function initRenderer(cv: HTMLCanvasElement, dprValue: number) {
  dpr = Math.min(2, Math.max(1, dprValue));
  cv.width = VIEW_W * dpr;
  cv.height = VIEW_H * dpr;
  const c = cv.getContext('2d', { alpha: false });
  if (!c) throw new Error('canvas 2d unavailable');
  ctx = c;
  ctx.imageSmoothingEnabled = false;

  base = document.createElement('canvas');
  rebuildBase();
}

/** 按当前场景尺寸重设底图画布并重绘（B3：每场景独立尺寸） */
function rebuildBase(): void {
  if (!base) return;
  const { w, h } = sceneSize();
  base.width = w * TILE;
  base.height = h * TILE;
  const bc = base.getContext('2d');
  if (!bc) return;
  bc.imageSmoothingEnabled = false;
  drawBaseTerrain(bc);
}

/** 切换场景后重建底图（buildScene 之后调用） */
export function rebuildSceneBase(): void {
  camX = 0;
  camY = 0;
  rebuildBase();
}

/** 切换季节色板并重绘静态底图（换季 / 读档时调用） */
export function applySeason(season: Season): void {
  pal = PALETTES[season];
  curSeason = season;
  if (!base) return;
  const bc = base.getContext('2d');
  if (!bc) return;
  const { w, h } = sceneSize();
  if (base.width !== w * TILE || base.height !== h * TILE) {
    rebuildBase();
    return;
  }
  bc.imageSmoothingEnabled = false;
  bc.clearRect(0, 0, base.width, base.height);
  drawBaseTerrain(bc);
}

/* ---------------- 底图（静态地形） ---------------- */

function drawBaseTerrain(c: Ctx) {
  const scene = getScene();
  const { w, h } = sceneSize();
  for (let ty = 0; ty < h; ty++) {
    for (let tx = 0; tx < w; tx++) {
      drawTile(c, tx, ty, tileAt(tx, ty));
    }
  }
  // B14：温室 24 个种植位画成泥土格（静态层）
  // 2026-12-04：木地板与土色太接近，槽位几乎看不见。给每格加一圈木框+内阴影，
  // 让它们读起来是"抬高的种植箱"，而不是地板上的一块土斑。
  if (scene === 'greenhouse') {
    for (const slot of GREENHOUSE_SLOTS) {
      const sx = slot.tx * TILE, sy = slot.ty * TILE;
      drawTile(c, slot.tx, slot.ty, T.SOIL);
      // 木框（外暗内亮，1px 硬边）
      c.fillStyle = '#5a4230';
      c.fillRect(sx, sy, TILE, 3);
      c.fillRect(sx, sy + TILE - 3, TILE, 3);
      c.fillRect(sx, sy, 3, TILE);
      c.fillRect(sx + TILE - 3, sy, 3, TILE);
      c.fillStyle = '#8a6a48';
      c.fillRect(sx + 1, sy + 1, TILE - 2, 1);
      c.fillRect(sx + 1, sy + 1, 1, TILE - 2);
      // 内阴影：土面比框低一档
      c.fillStyle = 'rgba(30,20,12,.22)';
      c.fillRect(sx + 3, sy + 3, TILE - 6, 2);
      c.fillRect(sx + 3, sy + 3, 2, TILE - 6);
    }
  }
  // B3：farm/town/forest 的建筑从 ASCII 地图矩形统一绘制（像素风，不用缩放）
  if (!isIndoor(scene)) {
    for (const b of mapBuildings(scene)) drawMapBuilding(c, b);
    // 镇子喷泉（Q 字符）在建筑之后画，盖住底下的水格
    if (scene === 'town') drawFountain(c);
    return;
  }
  drawIndoorWalls(c, scene);
  drawIndoorLighting(c, scene);
  drawFurniture(c, scene);
}

/**
 * 建筑形制：屋顶形态、屋顶占比、层高，决定轮廓——这是拉开建筑辨识度的关键。
 * 只换配色是不够的：商铺要平顶，铁匠要单坡，教堂要尖顶，酒馆要二层。
 */
type RoofStyle = 'gable' | 'flat' | 'shed' | 'spire';

interface BuildingForm {
  roof: RoofStyle;
  /** 屋顶占建筑高度的比例（0.2 平顶商铺 ~ 0.62 教堂尖顶） */
  roofRatio: number;
  /** 立面层数：1 = 单层，2 = 二层（会让墙更高、窗更多） */
  storeys: 1 | 2;
  /** 立面材质：决定墙上的纹理画法 */
  surface: 'plaster' | 'brick' | 'stone' | 'wood';
}

const FARM_FORMS: Record<string, BuildingForm> = {
  H: { roof: 'gable', roofRatio: 0.42, storeys: 1, surface: 'plaster' },  // 主角住宅
  B: { roof: 'gable', roofRatio: 0.4, storeys: 1, surface: 'wood' },      // 畜舍：木构大屋檐
  C: { roof: 'gable', roofRatio: 0.4, storeys: 1, surface: 'wood' },      // 鸡舍
  M: { roof: 'spire', roofRatio: 0.5, storeys: 1, surface: 'plaster' },   // 风车：锥顶塔楼
  P: { roof: 'shed', roofRatio: 0.28, storeys: 1, surface: 'wood' }       // 加工棚：单坡敞棚
};

const TOWN_FORMS: Record<string, BuildingForm> = {
  G: { roof: 'gable', roofRatio: 0.38, storeys: 1, surface: 'plaster' }, // 杂货店：高坡顶商铺（平顶看着像盖板）
  F: { roof: 'shed', roofRatio: 0.3, storeys: 1, surface: 'brick' },      // 铁匠铺：单坡砖房
  I: { roof: 'gable', roofRatio: 0.34, storeys: 2, surface: 'plaster' },  // 酒馆：二层楼
  E: { roof: 'flat', roofRatio: 0.24, storeys: 1, surface: 'brick' },     // 学校：平顶长楼
  // 教堂：陡坡顶（不是金字塔——7×6 楼体用 spire 会变成上宽下窄的大漏斗）+ 屋脊钟楼
  X: { roof: 'gable', roofRatio: 0.46, storeys: 1, surface: 'stone' },
  K: { roof: 'flat', roofRatio: 0.24, storeys: 1, surface: 'plaster' },   // 诊所：平顶小楼
  V: { roof: 'gable', roofRatio: 0.34, storeys: 2, surface: 'plaster' },  // 村长家：二层
  R: { roof: 'gable', roofRatio: 0.42, storeys: 1, surface: 'plaster' }   // 民居：标准坡顶
};

/** 立面材质纹理 */
function drawWallSurface(c: Ctx, x: number, y: number, w: number, h: number, surface: BuildingForm['surface'], seed: number): void {
  switch (surface) {
    case 'brick': {
      // 砖墙：错缝砖 + 灰缝
      c.fillStyle = 'rgba(58,44,32,.16)';
      for (let yy = y + 7; yy < y + h; yy += 7) c.fillRect(x, Math.round(yy), w, 1);
      for (let yy = y; yy < y + h; yy += 7) {
        const off = (Math.round((yy - y) / 7) % 2) * 8;
        for (let xx = x + off; xx < x + w; xx += 16) c.fillRect(Math.round(xx), Math.round(yy), 1, 7);
      }
      break;
    }
    case 'stone': {
      // 石墙：大块不规则砌石
      for (let i = 0; i < Math.max(3, Math.floor((w * h) / 900)); i++) {
        const hx = x + ((seed * (i + 3) * 37) % Math.max(1, w - 14));
        const hy = y + ((seed * (i + 7) * 53) % Math.max(1, h - 10));
        c.fillStyle = 'rgba(70,58,44,.13)';
        c.fillRect(Math.round(hx), Math.round(hy), 12, 6);
        c.fillStyle = 'rgba(255,250,235,.10)';
        c.fillRect(Math.round(hx), Math.round(hy), 12, 1);
      }
      break;
    }
    case 'wood': {
      // 木板墙：竖向板 + 板缝
      c.fillStyle = 'rgba(70,48,28,.14)';
      for (let xx = x + 9; xx < x + w; xx += 9) c.fillRect(Math.round(xx), y, 1, h);
      c.fillStyle = 'rgba(255,240,200,.08)';
      for (let xx = x + 3; xx < x + w; xx += 9) c.fillRect(Math.round(xx), y, 1, h);
      break;
    }
    default:
      // plaster：抹灰墙，只做竖向水痕
      for (let i = 0; i < 3; i++) {
        const sx = x + ((seed * (i + 2) * 41) % Math.max(1, w - 6));
        c.fillStyle = 'rgba(80,64,46,.07)';
        c.fillRect(Math.round(sx), y + 4, 2, Math.max(6, Math.round(h * 0.4)));
      }
      break;
  }
}

/** 平屋顶：女儿墙 + 排水坡（商铺/学校/诊所） */
function drawFlatRoof(c: Ctx, x: number, y: number, w: number, roofH: number, pal: BuildingPalette, OUT: string): void {
  const roofBot = y + roofH;
  // 平屋顶：薄屋顶面 + 前缘薄女儿墙（不要画成厚木梁）
  c.fillStyle = shift(pal.roof, 20);
  c.fillRect(x - 2, y + 1, w + 4, Math.max(4, roofH - 6));
  // 排水坡线
  c.fillStyle = 'rgba(0,0,0,.10)';
  for (let i = 1; i < 3; i++) {
    c.fillRect(x - 1, Math.round(y + 2 + (roofH - 7) * (i / 3)), w + 2, 1);
  }
  // 前缘女儿墙（薄）
  c.fillStyle = OUT;
  c.fillRect(x - 2, roofBot - 4, w + 4, 5);
  c.fillStyle = shift(pal.roof, 4);
  c.fillRect(x - 1, roofBot - 3, w + 2, 3);
  c.fillStyle = shift(pal.roof, 44);
  c.fillRect(x - 1, roofBot - 3, w + 2, 1);
  // 檐口阴影
  c.fillStyle = 'rgba(0,0,0,.30)';
  c.fillRect(x - 1, roofBot + 1, w + 2, 2);
}

/** 单坡顶：一边高一边低的斜面（铁匠铺/加工棚） */
function drawShedRoof(c: Ctx, x: number, y: number, w: number, roofH: number, pal: BuildingPalette, OUT: string): void {
  const roofBot = y + roofH;
  // 逐列下降：右高左低（c.row 按 x 递增升高）
  const cols = Math.max(8, Math.ceil(w / 3));
  for (let i = 0; i < cols; i++) {
    const t = i / (cols - 1);                  // 0 = 左, 1 = 右
    const cx = Math.round(x + (w * i) / cols);
    const cw = Math.max(1, Math.round(w / cols) + 1);
    const topHere = Math.round(roofBot - 6 - (roofH - 8) * t);  // 左低右高
    c.fillStyle = pal.roof;
    c.fillRect(cx, topHere, cw, roofBot - topHere);
  }
  // 斜面瓦楞
  for (let i = 0; i < cols; i++) {
    const t = i / (cols - 1);
    const cx = Math.round(x + (w * i) / cols);
    const topHere = Math.round(roofBot - 6 - (roofH - 8) * t);
    c.fillStyle = 'rgba(0,0,0,.10)';
    c.fillRect(cx, topHere, 1, roofBot - topHere);
    c.fillStyle = 'rgba(255,255,255,.07)';
    c.fillRect(cx + 1, topHere, 1, roofBot - topHere);
  }
  // 高侧檐口（厚檐板）+ 轮廓
  c.fillStyle = OUT;
  c.fillRect(x + w - 5, roofBot - roofH + 1, 5, roofH - 2);
  c.fillStyle = shift(pal.roof, -22);
  c.fillRect(x + w - 4, roofBot - roofH + 2, 3, roofH - 4);
  // 低侧檐口
  c.fillStyle = OUT;
  c.fillRect(x - 2, roofBot - 8, w + 4, 4);
  c.fillStyle = pal.ridge;
  c.fillRect(x - 1, roofBot - 7, w + 2, 2);
  c.fillStyle = 'rgba(0,0,0,.30)';
  c.fillRect(x - 1, roofBot + 1, w + 2, 2);
}

/** 尖顶：塔楼式锥形（教堂/风车） */
function drawSpireRoof(c: Ctx, x: number, y: number, w: number, roofH: number, pal: BuildingPalette, OUT: string): void {
  const roofBot = y + roofH;
  const cx = x + Math.round(w / 2);
  const halfBase = Math.round(w * 0.46);
  // 逐行收窄成锥形（步长 2px，斜边不糊）
  const rows = Math.max(10, Math.ceil(roofH / 2));
  for (let i = 0; i < rows; i++) {
    const t = i / (rows - 1);                  // 0 = 塔尖, 1 = 檐底
    const halfW = Math.max(1, Math.round(halfBase * t));
    const ry = Math.round(y + (roofH * i) / rows);
    const rh = Math.max(1, Math.round(roofH / rows) + 1);
    c.fillStyle = t < 0.5 ? shift(pal.roof, 16) : t < 0.8 ? pal.roof : shift(pal.roof, -14);
    c.fillRect(cx - halfW, ry, halfW * 2, rh);
    // 左右轮廓（硬边）
    c.fillStyle = OUT;
    c.fillRect(cx - halfW - 1, ry, 1, rh);
    c.fillRect(cx + halfW, ry, 1, rh);
  }
  // 塔尖
  c.fillStyle = OUT;
  c.fillRect(cx - 2, y - 3, 5, 5);
  c.fillStyle = pal.ridge;
  c.fillRect(cx - 1, y - 2, 3, 3);
  // 檐底压边
  c.fillStyle = pal.ridge;
  c.fillRect(cx - halfBase - 3, roofBot - 4, halfBase * 2 + 6, 5);
  c.fillStyle = 'rgba(255,255,255,.14)';
  c.fillRect(cx - halfBase - 3, roofBot - 4, halfBase * 2 + 6, 1);
  c.fillStyle = 'rgba(0,0,0,.32)';
  c.fillRect(cx - halfBase - 3, roofBot + 1, halfBase * 2 + 6, 2);
  // 塔身瓦缝（纵向）
  for (let k = 1; k < 6; k++) {
    const u = k / 6;
    for (let i = 0; i < rows; i++) {
      const t = i / (rows - 1);
      const halfW = Math.round(halfBase * t);
      const ry = Math.round(y + (roofH * i) / rows);
      const px = Math.round(cx - halfW + halfW * 2 * u);
      c.fillStyle = 'rgba(0,0,0,.08)';
      c.fillRect(px, ry, 1, 1);
    }
  }
}

/** 人字形坡顶（原有实现，民居/住宅/畜舍/酒馆/村长家） */
function drawGableRoof(c: Ctx, x: number, y: number, w: number, roofH: number, pal: BuildingPalette, OUT: string): void {
  const roofTop = y;
  const roofBot = y + roofH;
  const faceH = roofBot - roofTop;
  const topInset = Math.max(6, Math.round(w * 0.07));
  const slopeBand = Math.max(12, Math.round(w * 0.12));

  const rows = Math.max(6, Math.ceil(faceH / 2));
  for (let i = 0; i < rows; i++) {
    const t = i / (rows - 1);
    const ins = Math.round(topInset * (1 - t));
    const ry = roofTop + Math.round((faceH * i) / rows);
    const rh = Math.max(1, Math.round(faceH / rows) + 1);
    c.fillStyle = pal.roof;
    c.fillRect(x + ins, ry, w - ins * 2, rh);
    // 贴合梯形斜边的 1px 硬轮廓（左右各一条，不做矩形外扩）
    c.fillStyle = OUT;
    c.fillRect(x + ins - 1, ry, 1, rh);
    c.fillRect(x + w - ins, ry, 1, rh);
  }
  // 横向瓦楞
  for (let ry = roofTop + 6; ry < roofBot - 2; ry += 6) {
    const t = (ry - roofTop) / faceH;
    const ins = Math.round(topInset * (1 - t));
    c.fillStyle = t > 0.7 ? 'rgba(0,0,0,.13)' : 'rgba(0,0,0,.07)';
    c.fillRect(x + ins, ry, w - ins * 2, 1);
    c.fillStyle = 'rgba(255,255,255,.05)';
    c.fillRect(x + ins, ry + 1, w - ins * 2, 1);
  }
  // 竖瓦垄
  for (let k = 1; k < 14; k++) {
    const u = k / 14;
    const xt = Math.round(x + topInset + (w - topInset * 2) * u);
    const xb = Math.round(x + w * u);
    c.strokeStyle = 'rgba(0,0,0,.10)';
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(xt + 0.5, roofTop); c.lineTo(xb + 0.5, roofBot); c.stroke();
  }
  // 左右坡明暗带
  const bandRows = Math.max(6, Math.ceil(faceH / 2));
  for (let i = 0; i < bandRows; i++) {
    const t = i / (bandRows - 1);
    const ins = Math.round(topInset * (1 - t));
    const ry = roofTop + Math.round((faceH * i) / bandRows);
    const rh = Math.max(1, Math.round(faceH / bandRows) + 1);
    // 左右坡只用轻微明暗差，避免一侧黑成"黑板"
    c.fillStyle = shift(pal.roof, -8);
    c.fillRect(x + ins, ry, Math.min(slopeBand, Math.round((w - ins * 2) * 0.3)), rh);
    c.fillStyle = shift(pal.roof, 10);
    const bw = Math.min(slopeBand, Math.round((w - ins * 2) * 0.45));
    c.fillRect(x + w - ins - bw, ry, bw, rh);
  }
  // 正脊
  c.fillStyle = pal.ridge;
  c.fillRect(x + topInset - 4, roofTop - 3, w - topInset * 2 + 8, 6);
  c.fillStyle = 'rgba(255,255,255,.16)';
  c.fillRect(x + topInset - 4, roofTop - 3, w - topInset * 2 + 8, 1);
  // 檐口
  c.fillStyle = pal.ridge;
  c.fillRect(x - 3, roofBot - 4, w + 6, 4);
  c.fillStyle = 'rgba(255,255,255,.10)';
  c.fillRect(x - 3, roofBot - 4, w + 6, 1);
}

/**
 * 农场/镇子的统一建筑画法（设计稿 §9 硬规则 1：同类共用一套画法）。
 * 只用配色 + 细节标志区分功能，不写多套。
 * 屋顶固定占高度 46%（硬规则 5），檐线与立面之间一条 1px 深色檐线。
 *
 * 农场：H 住宅(红陶) / B 畜舍(棕) / C 鸡舍(赭) / M 风车(灰) / P 加工棚(绿灰)
 */
interface BuildingPalette {
  roof: string;
  roofHi: string;
  ridge: string;
  wall: string;
  wallDark: string;
  trim: string;
}

const FARM_PALETTES: Record<string, BuildingPalette> = {
  // 住宅：红陶瓦 + 白灰墙
  H: { roof: '#a8583c', roofHi: '#c4764e', ridge: '#6d3a26', wall: '#e8ddc6', wallDark: '#c2b394', trim: '#7a5334' },
  // 畜舍：棕瓦 + 夯土墙
  B: { roof: '#7d5a3c', roofHi: '#9a7350', ridge: '#4e3624', wall: '#c8a878', wallDark: '#a88a5e', trim: '#5e422a' },
  // 鸡舍：赭瓦 + 浅草泥墙
  C: { roof: '#8e6a3a', roofHi: '#ad8752', ridge: '#5c4424', wall: '#d8c090', wallDark: '#b8a070', trim: '#6b4a2e' },
  // 风车：灰瓦 + 白灰墙
  M: { roof: '#6b7480', roofHi: '#879aa8', ridge: '#424a54', wall: '#e2d6bb', wallDark: '#bfae8c', trim: '#5a4030' },
  // 加工棚：绿灰瓦 + 木墙
  P: { roof: '#5f6e52', roofHi: '#7a8a68', ridge: '#3c4736', wall: '#c9b48a', wallDark: '#a89470', trim: '#5e422a' }
};

/** 镇子建筑配色（沿用旧语义，但走同一套画法） */
const TOWN_PALETTES: Record<string, BuildingPalette> = {
  G: { roof: '#4f7385', roofHi: '#6f93a5', ridge: '#334a56', wall: '#ece4d2', wallDark: '#c9bda2', trim: '#6b4a2e' },
  I: { roof: '#8e4a3a', roofHi: '#ab6552', ridge: '#5e2e24', wall: '#e4dbc6', wallDark: '#c9bda2', trim: '#4a3527' },
  F: { roof: '#57534d', roofHi: '#736e66', ridge: '#33302d', wall: '#b3a894', wallDark: '#93887a', trim: '#3e3a35' },
  K: { roof: '#8a969e', roofHi: '#a8b2b8', ridge: '#5a6368', wall: '#f0ece2', wallDark: '#cdc6b8', trim: '#4e5e64' },
  E: { roof: '#6f7a86', roofHi: '#8b96a2', ridge: '#454d56', wall: '#c4b8a2', wallDark: '#9e9280', trim: '#6b4a2e' },
  R: { roof: '#6d5b4e', roofHi: '#8a7566', ridge: '#443a31', wall: '#e4dbc6', wallDark: '#c9bda2', trim: '#5a3c22' },
  V: { roof: '#6d5b4e', roofHi: '#8a7566', ridge: '#443a31', wall: '#e4dbc6', wallDark: '#c9bda2', trim: '#5a3c22' },
  X: { roof: '#6f7a86', roofHi: '#8b96a2', ridge: '#454d56', wall: '#e4dbc6', wallDark: '#c9bda2', trim: '#5a3c22' }
};

function drawBuilding(
  c: Ctx,
  b: { ch: string; x: number; y: number; w: number; h: number },
  pal: BuildingPalette,
  doorOffset: { tx: number; ty: number } | null
): void {
  const x = b.x * TILE, y = b.y * TILE;
  const w = b.w * TILE, h = b.h * TILE;
  const OUT = '#42301f';

  // 形制：决定屋顶形态、占比、层数、材质 —— 这是拉开建筑辨识度的关键
  const scene = getScene();
  const forms = scene === 'farm' ? FARM_FORMS : TOWN_FORMS;
  const form: BuildingForm = forms[b.ch] ?? { roof: 'gable', roofRatio: 0.42, storeys: 1, surface: 'plaster' };

  const roofH = Math.round(h * form.roofRatio);
  const wallTop = y + roofH;
  const wallBot = y + h - 10;
  const wallH = wallBot - wallTop;
  const sideW = Math.max(5, Math.round(TILE * 0.2));

  // 地面投影
  c.fillStyle = 'rgba(48,36,24,.20)';
  c.fillRect(x + 6, y + h - 5, w - 12, 5);

  // ── 墙体外轮廓（silhouette 一遍）──
  c.fillStyle = OUT;
  c.fillRect(x + sideW - 1, wallTop, w - sideW * 2 + 2, wallH + 10);

  // ── 屋顶（按形制）──
  const roofTop = y + 4;
  const roofBot = wallTop;
  if (form.roof === 'flat') {
    drawFlatRoof(c, x, y + 4, w, roofH - 4, pal, OUT);
  } else if (form.roof === 'shed') {
    drawShedRoof(c, x, y + 6, w, roofH - 6, pal, OUT);
  } else if (form.roof === 'spire') {
    drawSpireRoof(c, x, y + 6, w, roofH - 6, pal, OUT);
  } else {
    // 轮廓交给 drawGableRoof 贴着梯形斜边画，不要再铺一个矩形（会从斜边两侧露成黑边）
    drawGableRoof(c, x, roofTop, w, roofH, pal, OUT);
  }

  // ── 墙体 ──
  c.fillStyle = pal.wall;
  c.fillRect(x + sideW, wallTop + 1, w - sideW * 2, wallH);
  // 侧墙压暗（3/4 进深）
  c.fillStyle = pal.wallDark;
  c.fillRect(x + sideW, wallTop + 1, 3, wallH);
  c.fillRect(x + w - sideW - 3, wallTop + 1, 3, wallH);
  // 立面材质纹理
  drawWallSurface(c, x + sideW + 1, wallTop + 2, w - sideW * 2 - 2, wallH - 2, form.surface, b.x * 31 + b.y * 17);
  // 檐下阴影 → 干净 → 墙脚返潮
  const vg = c.createLinearGradient(0, wallTop + 1, 0, wallBot);
  vg.addColorStop(0, 'rgba(70,54,38,.22)');
  vg.addColorStop(0.25, 'rgba(70,54,38,.03)');
  vg.addColorStop(0.75, 'rgba(70,54,38,0)');
  vg.addColorStop(1, 'rgba(60,46,34,.16)');
  c.fillStyle = vg;
  c.fillRect(x + sideW, wallTop + 1, w - sideW * 2, wallH);
  // 二层分隔线（酒馆/村长家）
  if (form.storeys === 2) {
    const midY = wallTop + Math.round(wallH * 0.5);
    c.fillStyle = 'rgba(60,44,30,.26)';
    c.fillRect(x + sideW, midY, w - sideW * 2, 2);
    c.fillStyle = 'rgba(255,250,235,.12)';
    c.fillRect(x + sideW, midY + 2, w - sideW * 2, 1);
  }

  // ── 台基 ──
  c.fillStyle = '#8d8272';
  c.fillRect(x + sideW - 2, wallBot, w - sideW * 2 + 4, 10);
  c.fillStyle = '#a89c86';
  c.fillRect(x + sideW - 2, wallBot, w - sideW * 2 + 4, 2);
  c.fillStyle = 'rgba(50,44,36,.28)';
  for (let xx = x + sideW + 6; xx < x + w - sideW - 4; xx += 16) c.fillRect(xx, wallBot + 2, 1, 7);

  // ── 门 ──
  const doorW = Math.min(Math.round(w * 0.16), 42);
  const doorH = Math.min(Math.round(wallH * (form.storeys === 2 ? 0.56 : 0.72)), 46);
  const doorX = doorOffset
    ? x + doorOffset.tx * TILE + Math.round((TILE - doorW) / 2)
    : x + Math.round(w / 2 - doorW / 2);
  const doorY = wallBot - doorH - 2;
  c.fillStyle = OUT;
  c.fillRect(doorX - 2, doorY - 2, doorW + 4, doorH + 2);
  c.fillStyle = pal.trim;
  c.fillRect(doorX, doorY, doorW, doorH);
  c.fillStyle = shift(pal.trim, 28);
  c.fillRect(doorX + 3, doorY + 3, doorW - 6, doorH - 5);
  c.fillStyle = 'rgba(0,0,0,.16)';
  for (let i = 1; i < 4; i++) c.fillRect(doorX + 3 + Math.round((doorW - 6) * i / 4), doorY + 3, 1, doorH - 5);
  c.fillStyle = pal.trim;
  c.fillRect(doorX + 3, doorY + Math.round(doorH * 0.3), doorW - 6, 2);
  c.fillRect(doorX + 3, doorY + Math.round(doorH * 0.7), doorW - 6, 2);
  c.fillStyle = '#c9a44e';
  c.fillRect(doorX + Math.round(doorW / 2) - 1, doorY + Math.round(doorH * 0.5), 3, 3);
  c.fillStyle = '#a89880';
  c.fillRect(doorX - 4, wallBot, doorW + 8, 4);

  // ── 窗：**不堆数量**。按建筑宽度定上限，二层只开一排 ──
  // 之前 innerW/(winW+30) 硬算开间，266px 的墙塞 4 扇，像"窗户墙"。
  const winW = Math.max(28, Math.min(46, Math.round(w * 0.17)));
  const winH = Math.max(20, Math.min(34, Math.round(wallH * (form.storeys === 2 ? 0.24 : 0.40))));
  const margin = sideW + 18;
  const innerW = w - margin * 2;
  // 窗数硬上限：≤200px 1 扇 / ≤280px 2 扇 / 更宽 3 扇；二层再压到最多 2 扇
  let maxWins = innerW <= 200 ? 1 : innerW <= 280 ? 2 : 3;
  if (form.storeys === 2) maxWins = Math.min(2, maxWins);
  const wins: Array<{ x: number; y: number }> = [];
  const drawWindowRow = (rowY: number, avoidDoor: boolean) => {
    if (innerW <= winW * 1.2 || maxWins < 1) return;
    // 先算出所有开间中心，再剔除与门冲突的，剩下的画窗；至少保证 1 扇
    const slots: number[] = [];
    for (let i = 0; i < maxWins; i++) {
      const slotCx = x + margin + innerW * ((i + 0.5) / maxWins);
      const wx = Math.round(slotCx - winW / 2);
      if (avoidDoor && wx + winW > doorX - 10 && wx < doorX + doorW + 10) continue;
      slots.push(wx);
    }
    // 全被门挤掉时，退而求其次：在门两侧各找一处空位（优先左/右较宽侧）
    if (slots.length === 0) {
      const leftSpace = doorX - (x + margin);
      const rightSpace = (x + w - margin) - (doorX + doorW);
      if (Math.max(leftSpace, rightSpace) >= winW + 6) {
        slots.push(leftSpace >= rightSpace ? x + margin : Math.round(x + w - margin - winW));
      }
    }
    for (const wx of slots) {
      drawPeriodWindow(c, wx, rowY, winW, winH);
      wins.push({ x: wx, y: rowY });
    }
  };
  if (form.storeys === 2) {
    // 二层楼：上层 2 扇，下层 1 扇（避开门的开间），保持楼层感又不堆窗
    if (b.ch !== 'I' && b.ch !== 'V') {
      drawWindowRow(wallTop + Math.round(wallH * 0.12), false);
      drawWindowRow(wallTop + Math.round(wallH * 0.56), true);
    }
  } else if (b.ch !== 'G' && b.ch !== 'K' && b.ch !== 'E' && b.ch !== 'X') {
    // 杂货店/诊所/学校/教堂各自有专属窗，不再叠加通用窗
    drawWindowRow(wallTop + Math.round((wallH - winH) * 0.24), true);
  }

  // 住宅/民居/村长家：窗台花箱
  if (b.ch === 'H' || b.ch === 'R' || b.ch === 'V') {
    for (const wpos of wins) {
      c.fillStyle = OUT;
      c.fillRect(wpos.x - 3, wpos.y + winH + 3, winW + 6, 9);
      c.fillStyle = '#7a5334';
      c.fillRect(wpos.x - 2, wpos.y + winH + 4, winW + 4, 7);
      c.fillStyle = '#9b7350';
      c.fillRect(wpos.x - 2, wpos.y + winH + 4, winW + 4, 1);
      for (let i = 0; i < 4; i++) {
        const px = wpos.x + 3 + Math.round(i * (winW - 8) / 3);
        c.fillStyle = i % 2 ? '#4a8a4a' : '#5a9a52';
        c.fillRect(px, wpos.y + winH + 1, 4, 4);
        c.fillStyle = i % 3 ? '#e86a9a' : '#f2d45c';
        c.fillRect(px + 1, wpos.y + winH, 2, 2);
      }
    }
  }

  // ── 各建筑的功能化细节 ──
  drawBuildingFeature(c, b, x, y, w, h, {
    roofTop: roofTop, roofBot: roofBot, wallTop, wallBot, wallH, sideW,
    doorX, doorY, doorW, winY: wallTop + Math.round(wallH * 0.18), winH, OUT, pal,
    form
  });
}

/** drawBuilding 所需的几何与配色上下文 */
interface BldCtx {
  roofTop: number; roofBot: number; wallTop: number; wallBot: number; wallH: number;
  sideW: number; doorX: number; doorY: number; doorW: number;
  winY: number; winH: number; OUT: string; pal: BuildingPalette;
  form: BuildingForm;
}

/** 各建筑专属细节：按功能设计，不只是换配色 */
function drawBuildingFeature(
  c: Ctx,
  b: { ch: string; x: number; y: number; w: number; h: number },
  x: number, y: number, w: number, h: number,
  g: BldCtx
): void {
  void h;
  const { OUT } = g;
  switch (b.ch) {
    /* ---------- 农场 ---------- */
    case 'H': {
      // 住宅：烟囱 + 门侧壁灯
      const chW = 14, chX = x + Math.round(w * 0.74), chTop = Math.max(y + 1, y - 12);
      c.fillStyle = OUT;
      c.fillRect(chX - 1, chTop - 1, chW + 2, g.roofTop - chTop + 8);
      c.fillStyle = '#7d5a48';
      c.fillRect(chX, chTop, chW, Math.max(2, g.roofTop - chTop + 7));
      c.fillStyle = '#9a7260';
      c.fillRect(chX, chTop, chW, 3);
      c.fillStyle = 'rgba(0,0,0,.20)';
      for (let yy = chTop + 9; yy < g.roofTop; yy += 7) c.fillRect(chX + 2, yy, chW - 4, 1);
      c.fillStyle = '#3a2a22';
      c.fillRect(chX + 3, chTop - 4, chW - 6, 5);
      for (const side of [-1, 1]) {
        const lx = g.doorX + (side < 0 ? -13 : g.doorW + 5);
        c.fillStyle = '#3a2a1c';
        c.fillRect(lx + 3, g.doorY + 5, 2, 7);
        c.fillStyle = '#c9563f';
        c.fillRect(lx, g.doorY + 12, 9, 11);
        c.fillStyle = '#f0c66a';
        c.fillRect(lx + 2, g.doorY + 15, 5, 5);
      }
      break;
    }
    case 'B': {
      // 畜舍：深挑檐 + 草料堆 + 高窗通风
      c.fillStyle = OUT;
      c.fillRect(x - 4, g.wallTop - 10, w + 8, 6);
      c.fillStyle = '#6b4a30';
      c.fillRect(x - 3, g.wallTop - 9, w + 6, 4);
      for (const side of [-1, 1]) {
        const hx = side < 0 ? x + g.sideW + 6 : x + w - g.sideW - 26;
        c.fillStyle = OUT;
        c.fillRect(hx - 1, g.wallBot - 24, 22, 20);
        c.fillStyle = '#c8a848';
        c.fillRect(hx, g.wallBot - 23, 20, 18);
        c.fillStyle = '#e0c070';
        for (let i = 0; i < 6; i++) {
          c.fillRect(hx + 2 + (i % 3) * 6, g.wallBot - 21 + Math.floor(i / 3) * 7, 5, 2);
        }
      }
      for (let i = 0; i < 3; i++) {
        const wx = x + g.sideW + 20 + i * Math.round((w - g.sideW * 2 - 40) / 3);
        if (wx + 16 > g.doorX - 6 && wx < g.doorX + g.doorW + 6) continue;
        c.fillStyle = OUT;
        c.fillRect(wx - 1, g.winY - 14, 18, 14);
        c.fillStyle = '#3a2a1c';
        c.fillRect(wx, g.winY - 13, 16, 12);
      }
      break;
    }
    case 'C': {
      // 鸡舍：小鸡梯 + 巢箱窗口
      const ladderX = Math.min(g.doorX + g.doorW + 10, x + w - 34);
      c.fillStyle = OUT;
      for (let i = 0; i < 9; i++) c.fillRect(ladderX + i * 3, g.wallBot - 26 + i * 3, 5, 3);
      c.fillStyle = '#a9743f';
      for (let i = 0; i < 8; i++) c.fillRect(ladderX + 1 + i * 3, g.wallBot - 25 + i * 3, 3, 2);
      const nestX = x + g.sideW + 8;
      c.fillStyle = OUT;
      c.fillRect(nestX - 1, g.winY - 2, 42, 30);
      c.fillStyle = '#3a2a1c';
      c.fillRect(nestX, g.winY - 1, 40, 28);
      c.fillStyle = '#5a3c22';
      c.fillRect(nestX + 2, g.winY + 1, 17, 12);
      c.fillRect(nestX + 21, g.winY + 1, 17, 12);
      c.fillRect(nestX + 2, g.winY + 15, 17, 11);
      c.fillRect(nestX + 21, g.winY + 15, 17, 11);
      c.fillStyle = '#d8b868';
      c.fillRect(nestX + 5, g.winY + 9, 11, 3);
      c.fillRect(nestX + 24, g.winY + 9, 11, 3);
      break;
    }
    case 'M': {
      // 风车：大四叶风轮
      const cx = x + Math.round(w / 2);
      const cy = g.roofTop + Math.round((g.roofBot - g.roofTop) * 0.42);
      const bladeLen = Math.round(Math.min(w, h) * 0.3);
      c.fillStyle = '#e8dcc0';
      c.fillRect(cx - 3, cy - bladeLen, 6, bladeLen * 2);
      c.fillRect(cx - bladeLen, cy - 3, bladeLen * 2, 6);
      c.fillStyle = OUT;
      c.fillRect(cx - bladeLen, cy - 3, bladeLen * 2, 1);
      c.fillRect(cx - 3, cy - bladeLen, 1, bladeLen * 2);
      c.fillStyle = '#8a6a3a';
      c.fillRect(cx - 5, cy - 5, 11, 11);
      c.fillStyle = '#a8863a';
      c.fillRect(cx - 3, cy - 3, 7, 7);
      break;
    }
    case 'P': {
      // 加工棚：外露工作台面 + 工具
      c.fillStyle = OUT;
      c.fillRect(x + g.sideW, g.wallTop + 6, w - g.sideW * 2, 6);
      c.fillStyle = '#a9743f';
      c.fillRect(x + g.sideW + 1, g.wallTop + 7, w - g.sideW * 2 - 2, 4);
      const toolY = Math.max(y + 1, g.wallTop - 8);
      c.fillStyle = '#6e6a62';
      c.fillRect(x + g.sideW + 8, toolY, 3, 5);
      c.fillRect(x + g.sideW + 14, toolY + 1, 8, 2);
      c.fillStyle = '#8a5a30';
      c.fillRect(x + w - g.sideW - 22, toolY - 1, 2, 6);
      break;
    }
    /* ---------- 镇子 ---------- */
    case 'G': {
      // 杂货店：大玻璃橱窗 + 布篷 + 招牌 + 门口陈列（商店特征，非住宅）
      const wallL = x + g.sideW, wallR = x + w - g.sideW;
      const innerW = wallR - wallL;

      // ① 布篷：从檐下挑出（比墙宽，左右各出 8px），带褶皱 + 波浪下摆
      const awTop = g.wallTop + 8, awH = 13;
      const awL = wallL - 8, awR = wallR + 8;
      const awW = awR - awL;
      const segW = Math.max(10, Math.round(awW / 7));
      for (let i = 0; i * segW < awW; i++) {
        const sx = awL + i * segW;
        const sw = Math.min(segW, awR - sx);
        if (sw <= 0) break;
        c.fillStyle = OUT;
        c.fillRect(sx, awTop - 1, sw, awH + 2);
        c.fillStyle = i % 2 ? '#f0e2c0' : '#6b7a3a';
        c.fillRect(sx, awTop, sw, awH);
        // 布褶（每段中间一道暗线 + 底部波浪）
        c.fillStyle = i % 2 ? 'rgba(120,100,60,.30)' : 'rgba(0,0,0,.22)';
        c.fillRect(sx + Math.round(sw / 2), awTop, 1, awH);
        c.fillRect(sx, awTop + awH - 2, Math.round(sw / 2), 2);
        c.fillStyle = i % 2 ? 'rgba(255,255,255,.28)' : 'rgba(255,255,255,.16)';
        c.fillRect(sx, awTop, sw, 1);
      }

      // ② 招牌：木牌 + 描边 + 三个货品符号（不写文字，用象形）
      const signW = Math.min(76, Math.round(innerW * 0.4));
      const signX = x + Math.round((w - signW) / 2);
      const signY = g.wallTop + 2;   // 压在布篷上，不悬空
      c.fillStyle = OUT;
      c.fillRect(signX - 2, signY - 2, signW + 4, 15);
      c.fillStyle = '#6b4a2e';
      c.fillRect(signX - 1, signY - 1, signW + 2, 13);
      c.fillStyle = '#8a5f38';
      c.fillRect(signX, signY, signW, 11);
      c.fillStyle = 'rgba(255,240,200,.18)';
      c.fillRect(signX, signY, signW, 1);
      // 招牌上的货品符号（袋/瓶/币）
      const iconY = signY + 2;
      c.fillStyle = '#e8d8a8';
      c.fillRect(signX + Math.round(signW * 0.28), iconY + 2, 6, 6);
      c.fillRect(signX + Math.round(signW * 0.5) - 2, iconY + 1, 5, 7);
      c.fillRect(signX + Math.round(signW * 0.7), iconY + 2, 6, 6);
      c.fillStyle = '#4a3018';
      c.fillRect(signX + Math.round(signW * 0.28) + 2, iconY + 4, 2, 2);

      // ③ 大玻璃橱窗（门左侧）：与门齐平、落地，不做成"二楼窗"
      // 底边贴台基上沿（同门底），顶边留布篷下摆空间
      const shopWinBot = g.wallBot - 6;
      const shopWinTop = Math.max(g.wallTop + 20, shopWinBot - 52);
      const shopWinY = shopWinTop;
      const shopWinH = Math.max(24, shopWinBot - shopWinTop);
      // 宽度占满门左侧（留 12px 边距），避免右侧大片空墙
      const maxWinW = Math.max(40, g.doorX - wallL - 10);
      const shopWinW = Math.min(Math.round(innerW * 0.52), maxWinW);
      const shopWinX = wallL + 6;
      // 窗框
      c.fillStyle = OUT;
      c.fillRect(shopWinX - 2, shopWinY - 2, shopWinW + 4, shopWinH + 4);
      c.fillStyle = '#8a5f38';
      c.fillRect(shopWinX, shopWinY, shopWinW, shopWinH);
      // 玻璃内里（深色，透出商品）
      c.fillStyle = '#5f7180';
      c.fillRect(shopWinX + 3, shopWinY + 3, shopWinW - 6, shopWinH - 6);
      // 货架上的罐子/瓶子
      for (let k = 0; k * 9 < shopWinW - 12; k++) {
        const bx = shopWinX + 6 + k * 9;
        c.fillStyle = k % 2 ? '#c8a848' : '#7a9a6a';
        c.fillRect(bx, shopWinY + shopWinH - 13, 6, 8);
        c.fillStyle = k % 2 ? '#e8d08a' : '#9aba88';
        c.fillRect(bx, shopWinY + shopWinH - 13, 6, 2);
      }
      // 木隔条
      c.fillStyle = '#8a5f38';
      c.fillRect(shopWinX + Math.round(shopWinW / 2) - 1, shopWinY + 3, 2, shopWinH - 6);
      c.fillRect(shopWinX + 3, shopWinY + Math.round(shopWinH * 0.55), shopWinW - 6, 2);
      // 玻璃反光
      c.fillStyle = 'rgba(255,255,255,.22)';
      c.fillRect(shopWinX + 6, shopWinY + 5, 4, shopWinH - 12);
      c.fillRect(shopWinX + 12, shopWinY + 8, 2, shopWinH - 18);

      // ④ 门右侧：今日特价小黑板（填掉大片空墙，也更像商店）
      const boardW = Math.min(46, Math.max(30, (x + w - g.sideW) - (g.doorX + g.doorW) - 16));
      const boardX = g.doorX + g.doorW + 12;
      const boardH = Math.min(40, Math.max(26, shopWinH - 8));
      const boardY = shopWinBot - boardH;
      if (boardW >= 24 && boardX + boardW < x + w - g.sideW - 4) {
        // 木框
        c.fillStyle = OUT;
        c.fillRect(boardX - 2, boardY - 2, boardW + 4, boardH + 4);
        c.fillStyle = '#8a5f38';
        c.fillRect(boardX, boardY, boardW, boardH);
        // 黑板面
        c.fillStyle = '#2f3a34';
        c.fillRect(boardX + 3, boardY + 3, boardW - 6, boardH - 6);
        // 粉笔字（三行短划线 + 一个价签）
        c.fillStyle = '#e8e8dc';
        for (let k = 0; k < 3; k++) {
          c.fillRect(boardX + 6, boardY + 8 + k * 6, Math.round((boardW - 14) * (k === 2 ? 0.6 : 1)), 1);
        }
        // 右下角红价签
        c.fillStyle = '#c9563f';
        c.fillRect(boardX + boardW - 14, boardY + boardH - 12, 9, 6);
        // 支脚
        c.fillStyle = OUT;
        c.fillRect(boardX + 4, boardY + boardH + 2, 2, 4);
        c.fillRect(boardX + boardW - 6, boardY + boardH + 2, 2, 4);
      }

      // ⑤ 门口两侧货箱（陈列）
      const crateY = g.wallBot - 12;
      for (const side of [-1, 1]) {
        const cx2 = g.doorX + (side < 0 ? -18 : g.doorW + 6);
        c.fillStyle = OUT;
        c.fillRect(cx2, crateY, 12, 11);
        c.fillStyle = '#a9743f';
        c.fillRect(cx2 + 1, crateY + 1, 10, 9);
        c.fillStyle = '#c9955a';
        c.fillRect(cx2 + 1, crateY + 1, 10, 2);
        c.fillStyle = '#8a5a30';
        c.fillRect(cx2 + 1, crateY + 5, 10, 1);
      }
      break;
    }
    case 'F': {
      // 铁匠铺：烟囱立在单坡顶高侧 + 炉口旺火 + 铁砧 + 淬火桶
      const wallL = x + g.sideW, wallR = x + w - g.sideW;

      // ① 大烟囱：从屋顶高侧（右侧）立起，直落到墙顶
      const chW = 16;
      const chX = wallR - chW - 14;
      // 单坡顶右高左低：烟囱底部压在屋顶高侧（略低于墙顶，视觉上"穿过屋顶"）
      const chBot = g.wallTop - 6;
      const chTop = g.roofTop - 18;
      c.fillStyle = OUT;
      c.fillRect(chX - 1, chTop - 1, chW + 2, chBot - chTop + 2);
      c.fillStyle = '#6b5548';
      c.fillRect(chX, chTop, chW, chBot - chTop);
      c.fillStyle = 'rgba(40,30,22,.28)';
      for (let yy = chTop + 6; yy < chBot; yy += 6) c.fillRect(chX, yy, chW, 1);
      c.fillStyle = '#846a58';
      c.fillRect(chX, chTop, chW, 3);
      c.fillStyle = '#2a2220';
      c.fillRect(chX + 3, chTop - 3, chW - 6, 4);

      // ② 炉口：砖拱 + 内部旺火
      const fireW = 26, fireH = 22;
      const fireX = wallL + 10, fireY = g.wallBot - fireH - 12;
      c.fillStyle = 'rgba(224,122,48,.14)';
      c.fillRect(fireX - 6, fireY - 6, fireW + 12, fireH + 12);
      c.fillStyle = OUT;
      c.fillRect(fireX - 2, fireY - 2, fireW + 4, fireH + 4);
      c.fillStyle = '#8a5a3a';
      c.fillRect(fireX - 1, fireY - 1, fireW + 2, fireH + 2);
      c.fillStyle = '#1a1210';
      c.fillRect(fireX + 2, fireY + 2, fireW - 4, fireH - 4);
      c.fillStyle = '#8a2a1a';
      c.fillRect(fireX + 3, fireY + fireH - 12, fireW - 6, 9);
      c.fillStyle = '#e07a30';
      c.fillRect(fireX + 5, fireY + fireH - 10, fireW - 10, 7);
      c.fillStyle = '#f5c04a';
      c.fillRect(fireX + 8, fireY + fireH - 8, fireW - 16, 5);
      c.fillStyle = '#fff2c0';
      c.fillRect(fireX + 11, fireY + fireH - 6, fireW - 22, 2);

      // ③ 门口右侧：铁砧
      const anvilX = Math.min(g.doorX + g.doorW + 14, wallR - 22);
      const anvilY = g.wallBot - 13;
      c.fillStyle = OUT;
      c.fillRect(anvilX - 1, anvilY, 16, 12);
      c.fillStyle = '#6e6a62';
      c.fillRect(anvilX, anvilY + 1, 14, 10);
      c.fillStyle = '#9a958c';
      c.fillRect(anvilX, anvilY + 1, 14, 2);
      c.fillRect(anvilX + 13, anvilY + 4, 4, 4);

      // ④ 门口左侧：淬火水桶
      const bucketX = Math.max(g.doorX - 20, wallL + 4);
      const bucketY = g.wallBot - 12;
      c.fillStyle = OUT;
      c.fillRect(bucketX - 1, bucketY, 13, 11);
      c.fillStyle = '#8a5a30';
      c.fillRect(bucketX, bucketY + 1, 11, 9);
      c.fillStyle = '#4a93b8';
      c.fillRect(bucketX + 1, bucketY + 2, 9, 3);
      c.fillStyle = '#6e6a62';
      c.fillRect(bucketX, bucketY + 5, 11, 1);
      break;
    }
    case 'E': {
      // 学校：长条平顶楼。特征 = 屋顶钟塔 + 成排教室窗 + 门前石阶 + 旗杆
      const wallL = x + g.sideW, wallR = x + w - g.sideW;
      const innerW = wallR - wallL;

      // ① 屋顶钟塔：立在平顶正中偏右，砖柱 + 拱形开口 + 铜钟 + 尖顶
      const twW = 34;
      const twX = x + Math.round(w * 0.62 - twW / 2);
      const twTop = g.roofTop - 30;
      const twBot = g.roofTop + 2;
      // 塔身
      c.fillStyle = OUT;
      c.fillRect(twX - 1, twTop - 1, twW + 2, twBot - twTop + 1);
      c.fillStyle = '#a8785a';
      c.fillRect(twX, twTop, twW, twBot - twTop);
      c.fillStyle = '#c08e6a';
      c.fillRect(twX, twTop, twW, 3);
      // 砖缝
      c.fillStyle = 'rgba(0,0,0,.16)';
      for (let yy = twTop + 8; yy < twBot - 3; yy += 6) c.fillRect(twX + 2, yy, twW - 4, 1);
      // 拱形开口（硬边：上两行收窄）
      const opW = 18, opX = twX + Math.round((twW - opW) / 2);
      const opY = twTop + 8, opH = 14;
      c.fillStyle = '#3a2e26';
      c.fillRect(opX + 2, opY, opW - 4, 2);
      c.fillRect(opX + 1, opY + 2, opW - 2, 2);
      c.fillRect(opX, opY + 4, opW, opH - 4);
      // 铜钟
      c.fillStyle = '#c9a44e';
      c.fillRect(opX + 6, opY + 5, 6, 7);
      c.fillStyle = '#e8c87a';
      c.fillRect(opX + 6, opY + 5, 6, 2);
      c.fillStyle = '#8a6a2a';
      c.fillRect(opX + 5, opY + 12, 8, 1);
      // 尖顶
      for (let i = 0; i < 8; i++) {
        c.fillStyle = OUT;
        c.fillRect(twX + 6 + i, twTop - 8 + i, twW - 12 - i * 2, 1);
        c.fillStyle = '#6f7a86';
        c.fillRect(twX + 7 + i, twTop - 8 + i, twW - 14 - i * 2, 1);
      }
      c.fillStyle = '#c9a44e';
      c.fillRect(twX + Math.round(twW / 2) - 1, twTop - 14, 2, 6);

      // ② 成排教室窗：上下两排，每排按开间等分（学校的标志是"一排排窗"）
      const rows2 = [
        { y: g.wallTop + 14, h: 26 },
        { y: g.wallTop + Math.round(g.wallH * 0.60), h: 24 }
      ];
      const cols = 4;
      const slotW = innerW / cols;
      const cw = Math.min(34, Math.round(slotW * 0.56));
      for (const row of rows2) {
        for (let k = 0; k < cols; k++) {
          const cx2 = x + g.sideW + Math.round(slotW * (k + 0.5) - cw / 2);
          // 下排避开门的开间
          if (row === rows2[1] && cx2 + cw > g.doorX - 8 && cx2 < g.doorX + g.doorW + 8) continue;
          drawPeriodWindow(c, cx2, row.y, cw, row.h);
        }
      }

      // ③ 门前石阶：三级硬边台阶（学校门口比民居气派）
      const stepW = g.doorW + 22;
      const stepX = g.doorX - 11;
      for (let i = 0; i < 3; i++) {
        c.fillStyle = OUT;
        c.fillRect(stepX - (3 - i) * 3 - 1, g.wallBot + 2 + i * 3, stepW + (3 - i) * 6 + 2, 4);
        c.fillStyle = i === 0 ? '#d8d4ca' : '#c8c2b6';
        c.fillRect(stepX - (3 - i) * 3, g.wallBot + 3 + i * 3, stepW + (3 - i) * 6, 2);
      }

      // ④ 旗杆：立在最左窗左侧，旗面朝左展开（往右会盖住第一扇窗）
      const fpX = wallL + 6;
      const fpBase = g.wallBot + 4;
      const fpTop = g.roofTop + 10;
      c.fillStyle = '#8a8278';
      c.fillRect(fpX, fpTop, 2, fpBase - fpTop);
      c.fillStyle = '#b8b2a6';
      c.fillRect(fpX, fpTop, 1, fpBase - fpTop);
      // 旗（挂在杆左侧）
      c.fillStyle = OUT;
      c.fillRect(fpX - 14, fpTop + 2, 14, 10);
      c.fillStyle = '#c9563f';
      c.fillRect(fpX - 13, fpTop + 3, 12, 8);
      c.fillStyle = '#e8d8a8';
      c.fillRect(fpX - 13, fpTop + 3, 12, 1);
      break;
    }
    case 'X': {
      // 教堂：钟楼（拱形钟窗 + 层叠尖顶 + 金十字）+ 圆形玫瑰窗 + 尖拱长窗 + 石拱门
      const cx = x + Math.round(w / 2);
      const wallL = x + g.sideW, wallR = x + w - g.sideW;
      // BldCtx 没有 doorH，按 drawBuilding 同一公式推一次（教堂单层，0.72 系数）
      const doorH = Math.min(Math.round(g.wallH * 0.72), 46);

      // ① 钟楼：立在屋脊上（gable 的 roofTop 就是脊线），向上 40px
      const twW = 36;
      const twX = cx - Math.round(twW / 2);
      const twTop = g.roofTop - 40;        // 塔身顶
      const twBot = g.roofTop + 12;        // 底部压进屋顶，避免悬空
      c.fillStyle = OUT;
      c.fillRect(twX - 1, twTop - 1, twW + 2, twBot - twTop + 1);
      c.fillStyle = '#7a8490';
      c.fillRect(twX, twTop, twW, twBot - twTop);
      // 塔身石缝
      c.fillStyle = 'rgba(0,0,0,.16)';
      for (let yy = twTop + 9; yy < twBot - 4; yy += 8) c.fillRect(twX + 2, yy, twW - 4, 1);
      c.fillStyle = 'rgba(255,255,255,.10)';
      c.fillRect(twX, twTop, twW, 1);

      // ② 钟窗：尖拱形开口（上两行收窄）+ 铜钟
      const opW = 18, opX = cx - Math.round(opW / 2);
      const opY = twTop + 9, opH = 16;
      c.fillStyle = '#2e2a30';
      c.fillRect(opX + 3, opY, opW - 6, 2);
      c.fillRect(opX + 1, opY + 2, opW - 2, 2);
      c.fillRect(opX, opY + 4, opW, opH - 4);
      c.fillStyle = '#c9a44e';
      c.fillRect(cx - 4, opY + 6, 8, 8);
      c.fillStyle = '#e8c87a';
      c.fillRect(cx - 4, opY + 6, 8, 2);
      c.fillStyle = '#8a6a2a';
      c.fillRect(cx - 5, opY + 14, 10, 1);

      // ③ 层叠尖顶：**上窄下宽**（i=0 是塔尖、i 越大越宽）
      const spireH = 24;
      for (let i = 0; i < spireH; i++) {
        const t = i / (spireH - 1);                    // 0 = 尖, 1 = 檐
        const halfW = Math.max(1, Math.round((twW / 2) * t));
        const ry = twTop - spireH + i;
        c.fillStyle = OUT;
        c.fillRect(cx - halfW - 1, ry, halfW * 2 + 2, 1);
        c.fillStyle = i < spireH * 0.45 ? '#8b96a2' : '#6f7a86';
        c.fillRect(cx - halfW, ry, halfW * 2, 1);
      }
      // 檐口压边
      c.fillStyle = '#4a525a';
      c.fillRect(twX - 3, twTop - 3, twW + 6, 4);

      // ④ 金十字：立在塔尖
      const crossY = twTop - spireH - 2;
      c.fillStyle = '#c9a44e';
      c.fillRect(cx - 1, crossY - 14, 2, 16);
      c.fillRect(cx - 6, crossY - 10, 12, 2);
      c.fillStyle = '#e8c87a';
      c.fillRect(cx - 1, crossY - 14, 1, 16);

      // ⑤ 玫瑰窗：门正上方的圆窗（硬边十字分割，不用 arc 描边）
      // gable 后墙顶 599、门顶 664，中间 65px；窗心放在两者中点
      const roseR = 14;
      const roseY = Math.round((g.wallTop + g.doorY) / 2);
      // 先挖出深色圆洞（逐行收窄），再填玻璃，避免方框感
      for (let dy = -roseR - 2; dy <= roseR + 2; dy++) {
        const hw = Math.round(Math.sqrt(Math.max(0, (roseR + 2) * (roseR + 2) - dy * dy)));
        c.fillStyle = OUT;
        c.fillRect(cx - hw, roseY + dy, hw * 2 + 1, 1);
      }
      for (let dy = -roseR; dy <= roseR; dy++) {
        const hw = Math.round(Math.sqrt(Math.max(0, roseR * roseR - dy * dy)));
        c.fillStyle = '#7a9ac0';
        c.fillRect(cx - hw, roseY + dy, hw * 2 + 1, 1);
      }
      // 十字分割 + 高光
      c.fillStyle = '#4a5a6a';
      c.fillRect(cx - 1, roseY - roseR, 2, roseR * 2 + 1);
      c.fillRect(cx - roseR, roseY - 1, roseR * 2 + 1, 2);
      c.fillStyle = '#b8d8f0';
      c.fillRect(cx - roseR + 4, roseY - roseR + 4, 3, 3);
      c.fillRect(cx + 3, roseY + 3, 3, 3);

      // ⑥ 尖拱长窗：门左右各两扇（下沿对齐门底，顶做尖拱）
      const lancW = 22, lancH = 44;
      const lancY = g.wallBot - lancH - 2;
      for (const sideX of [
        wallL + 12, wallL + 12 + lancW + 14,
        wallR - 12 - lancW - 14 - lancW, wallR - 12 - lancW
      ]) {
        if (sideX + lancW > g.doorX - 8 && sideX < g.doorX + g.doorW + 8) continue;
        c.fillStyle = OUT;
        c.fillRect(sideX - 2, lancY - 2, lancW + 4, lancH + 4);
        c.fillStyle = '#6a7a8a';
        c.fillRect(sideX, lancY, lancW, lancH);
        // 尖拱顶：上三行收窄
        c.fillStyle = OUT;
        c.fillRect(sideX + 7, lancY, lancW - 14, 2);
        c.fillRect(sideX + 4, lancY + 2, lancW - 8, 2);
        c.fillStyle = '#8fb0c8';
        c.fillRect(sideX + 3, lancY + 4, lancW - 6, lancH - 7);
        // 竖棂
        c.fillStyle = '#5a6a7a';
        c.fillRect(sideX + Math.round(lancW / 2) - 1, lancY + 5, 2, lancH - 8);
        // 玻璃暖光
        c.fillStyle = 'rgba(232,196,120,.30)';
        c.fillRect(sideX + 3, lancY + Math.round(lancH * 0.55), lancW - 6, Math.round(lancH * 0.35));
      }

      // ⑦ 石拱门框：把门包进一道拱形石框（教堂的门比民居更厚）
      const archW = g.doorW + 16;
      const archX = g.doorX - 8;
      c.fillStyle = OUT;
      c.fillRect(archX - 2, g.doorY - 14, archW + 4, doorH + 16);
      c.fillStyle = '#b8b2a6';
      c.fillRect(archX, g.doorY - 12, archW, doorH + 14);
      // 拱顶：上两行收窄
      c.fillStyle = OUT;
      c.fillRect(archX + 6, g.doorY - 18, archW - 12, 4);
      c.fillStyle = '#b8b2a6';
      c.fillRect(archX + 7, g.doorY - 17, archW - 14, 3);
      // 内层门洞（露出原来的木门）
      c.fillStyle = OUT;
      c.fillRect(g.doorX - 2, g.doorY - 2, g.doorW + 4, doorH + 2);

      // ⑧ 门前石阶：两级
      const stW = g.doorW + 30;
      for (let i = 0; i < 2; i++) {
        c.fillStyle = OUT;
        c.fillRect(g.doorX - 15 - (2 - i) * 4 - 1, g.wallBot + 2 + i * 4, stW + (2 - i) * 8 + 2, 5);
        c.fillStyle = i === 0 ? '#d8d4ca' : '#c8c2b6';
        c.fillRect(g.doorX - 15 - (2 - i) * 4, g.wallBot + 3 + i * 4, stW + (2 - i) * 8, 3);
      }
      break;
    }
    case 'I': {
      // 酒馆：两层楼。特征 = 阁楼窗 + 灶房烟囱 + 门前木雨篷 + 悬挂双灯笼 + 店招 + 酒桶
      const wallL = x + g.sideW, wallR = x + w - g.sideW;
      const innerW = wallR - wallL;

      // 0) 灶房烟囱：立在坡顶右坡（动态层从这里冒炊烟）
      const chW = 15;
      const chX = x + Math.round(w * 0.70);
      const chTop = Math.max(y + 1, g.roofTop - 14);
      c.fillStyle = OUT;
      c.fillRect(chX - 1, chTop - 1, chW + 2, g.roofBot - chTop + 4);
      c.fillStyle = '#8a6a52';
      c.fillRect(chX, chTop, chW, g.roofBot - chTop + 3);
      c.fillStyle = '#a8816a';
      c.fillRect(chX, chTop, chW, 3);
      // 砖缝
      c.fillStyle = 'rgba(0,0,0,.18)';
      for (let yy = chTop + 8; yy < g.roofBot; yy += 7) c.fillRect(chX + 2, yy, chW - 4, 1);
      // 烟囱口
      c.fillStyle = '#3a2a22';
      c.fillRect(chX + 2, chTop - 4, chW - 4, 5);

      // ① 山墙阁楼窗：坡顶正中偏下（t≈0.62 处梯形仍有 215px 宽），开一扇小方窗
      const atticCx = x + Math.round(w / 2);
      const atticY = g.roofTop + Math.round((g.roofBot - g.roofTop) * 0.62);
      const atticW = 18, atticH = 14;
      c.fillStyle = OUT;
      c.fillRect(atticCx - atticW / 2 - 2, atticY - 2, atticW + 4, atticH + 4);
      c.fillStyle = '#4a3a30';
      c.fillRect(atticCx - atticW / 2, atticY, atticW, atticH);
      c.fillStyle = '#6d8290';
      c.fillRect(atticCx - atticW / 2 + 2, atticY + 2, atticW - 4, atticH - 4);
      // 拱形顶：顶部两行收窄（不用曲线，硬边）
      c.fillStyle = '#4a3a30';
      c.fillRect(atticCx - atticW / 2 + 3, atticY - 1, atticW - 6, 2);
      // 窗棂十字
      c.fillStyle = '#4a3a30';
      c.fillRect(atticCx - 1, atticY + 2, 2, atticH - 4);
      c.fillRect(atticCx - atticW / 2 + 2, atticY + Math.round(atticH / 2) - 1, atticW - 4, 2);
      // 透出的暖光
      c.fillStyle = 'rgba(226,168,92,.42)';
      c.fillRect(atticCx - atticW / 2 + 2, atticY + atticH - 7, atticW - 4, 5);

      // ② 二层窗：两扇窄窗，落在墙面上半部（通用窗已让位，这里自己排）
      const winW2 = 24, winH2 = 27;
      const winY2 = g.wallTop + Math.round(g.wallH * 0.14);
      for (const side of [-1, 1]) {
        const wx = side < 0
          ? wallL + 14
          : wallR - 14 - winW2;
        drawPeriodWindow(c, wx, winY2, winW2, winH2);
      }

      // ③ 一层：门前木雨篷（从门楣挑出，比门宽，遮住门口）
      // 立面竖向分带（6×6 楼实测 wallH=140）：
      //   二层窗 592..619 / 招牌 624..637 / 雨篷 645..659 / 门 664..710
      const canW = Math.min(innerW - 24, 92);
      const canX = g.doorX + Math.round((g.doorW - canW) / 2);
      const canY = g.doorY - 12;
      // 篷面：上窄下宽的梯形（像从墙里挑出来的斜篷），逐行加宽
      const canH = 10;
      for (let i = 0; i < canH; i++) {
        const grow = i;                          // 每行左右各外扩 1px
        const lx = canX - grow, rx = canX + canW + grow;
        const ry = canY - canH + i;
        c.fillStyle = OUT;
        c.fillRect(lx - 1, ry, rx - lx + 2, 1);
        c.fillStyle = i < 2 ? '#8a563a' : i < 6 ? '#7a4a32' : '#6b4a2e';
        c.fillRect(lx, ry, rx - lx, 1);
      }
      // 篷面木条（沿斜向的浅色分缝）
      for (let k = 1; k < 6; k++) {
        const bx = canX + Math.round(canW * k / 6);
        c.fillStyle = 'rgba(0,0,0,.18)';
        for (let i = 0; i < canH; i++) c.fillRect(bx - Math.round(i / 2), canY - canH + i, 1, 1);
      }
      // 下摆：波浪边（硬像素锯齿）
      const hemY = canY - 1;
      c.fillStyle = OUT;
      for (let bx = canX - canH; bx < canX + canW + canH; bx += 8) {
        c.fillRect(bx, hemY, 4, 3);
      }
      c.fillStyle = '#8a563a';
      for (let bx = canX - canH; bx < canX + canW + canH; bx += 8) {
        c.fillRect(bx + 1, hemY, 2, 2);
      }
      // 篷底阴影
      c.fillStyle = 'rgba(40,28,18,.42)';
      c.fillRect(canX - 4, canY + 1, canW + 8, 3);
      // 两根斜撑（从墙面斜到篷尖）
      for (const side of [0, 1]) {
        const ax = side === 0 ? canX + 5 : canX + canW - 5;
        for (let i = 0; i < 9; i++) {
          c.fillStyle = '#4a3222';
          c.fillRect(ax + (side === 0 ? i : -i), canY + 2 + i, 2, 1);
        }
      }

      // ④ 悬挂双灯笼：挂在雨篷下沿的吊杆上（避免和雨篷重叠）
      const lampTop = canY + 4;            // 雨篷底部
      for (const side of [-1, 1]) {
        const lx = g.doorX + (side < 0 ? -12 : g.doorW + 7);
        const ly = lampTop + 7;
        // 吊绳（从雨篷底挂下）
        c.fillStyle = '#3a2a1c';
        c.fillRect(lx + 4, lampTop, 1, 6);
        // 灯体：六角灯笼（硬边）
        c.fillStyle = OUT;
        c.fillRect(lx + 1, ly - 3, 8, 12);
        c.fillStyle = '#c9563f';
        c.fillRect(lx + 2, ly - 2, 6, 10);
        c.fillStyle = '#e8a050';
        c.fillRect(lx + 3, ly, 4, 6);
        c.fillStyle = '#fff0c0';
        c.fillRect(lx + 4, ly + 2, 2, 2);
        // 上下箍
        c.fillStyle = '#8a6a3a';
        c.fillRect(lx + 1, ly - 4, 8, 2);
        c.fillRect(lx + 1, ly + 9, 8, 2);
        // 流苏
        c.fillStyle = '#c9563f';
        c.fillRect(lx + 4, ly + 11, 2, 4);
      }

      // ⑤ 店招：二层窗与雨篷之间的一整条横木招牌（不压雨篷、不压窗）
      const signW = Math.min(innerW - 40, 84);
      const signX = x + Math.round((w - signW) / 2);
      const signY = g.wallTop + Math.round(g.wallH * 0.37);
      c.fillStyle = OUT;
      c.fillRect(signX - 2, signY - 2, signW + 4, 15);
      c.fillStyle = '#5e3a24';
      c.fillRect(signX - 1, signY - 1, signW + 2, 13);
      c.fillStyle = '#7a4e2e';
      c.fillRect(signX, signY, signW, 11);
      c.fillStyle = 'rgba(255,236,200,.16)';
      c.fillRect(signX, signY, signW, 1);
      // 招牌图案：一只酒杯 + 一滴酒（象形，不写字）
      const gx = signX + Math.round(signW / 2) - 5;
      c.fillStyle = '#e8d8a8';
      c.fillRect(gx, signY + 3, 7, 5);          // 杯身
      c.fillRect(gx + 1, signY + 7, 5, 1);
      c.fillRect(gx + 3, signY + 8, 1, 2);      // 杯脚
      c.fillRect(gx + 1, signY + 10, 5, 1);     // 杯底
      c.fillStyle = '#c99a4a';
      c.fillRect(gx + 1, signY + 4, 5, 2);      // 酒液

      // ⑥ 门口酒桶：左右各一只（酒馆的"能喝一杯"暗示）
      const barrelY = g.wallBot - 14;
      for (const side of [-1, 1]) {
        const bx = g.doorX + (side < 0 ? -19 : g.doorW + 7);
        c.fillStyle = OUT;
        c.fillRect(bx, barrelY, 13, 14);
        c.fillStyle = '#8a5f38';
        c.fillRect(bx + 1, barrelY + 1, 11, 12);
        c.fillStyle = '#a8763f';
        c.fillRect(bx + 2, barrelY + 2, 9, 4);
        c.fillStyle = '#5a4a3a';
        c.fillRect(bx + 1, barrelY + 5, 11, 1);
        c.fillRect(bx + 1, barrelY + 10, 11, 1);
      }
      break;
    }
    case 'K': {
      // 诊所：平顶 + 女儿墙 + 屋顶红十字 + 落地候诊玻璃窗 + 门前长椅
      // 5×4 很紧（墙高仅 106px，门占 46px），细节只做四件事，不堆。
      const wallL = x + g.sideW, wallR = x + w - g.sideW;
      void wallR;

      // ① 女儿墙：平顶自带前缘女儿墙（drawFlatRoof 画在 roofBot-4..roofBot）。
      // 这里只把它加高 4px + 压一圈浅色台面和立柱，不另起一层（否则中间露出屋顶面）。
      const parapetTop = g.roofBot - 8;
      c.fillStyle = OUT;
      c.fillRect(x - 2, parapetTop - 1, w + 4, 6);
      c.fillStyle = '#d8d4ca';
      c.fillRect(x - 1, parapetTop, w + 2, 4);
      c.fillStyle = '#f2efe8';
      c.fillRect(x - 1, parapetTop, w + 2, 1);
      c.fillStyle = '#b8b2a6';
      for (let px = x + 8; px < x + w - 8; px += 16) c.fillRect(px, parapetTop + 1, 2, 3);

      // ② 屋顶十字标：红十字，白底（医馆的通用符号，象形不写字）
      const ccx = x + Math.round(w / 2);
      const ccy = g.roofTop - 16;
      c.fillStyle = OUT;
      c.fillRect(ccx - 10, ccy - 10, 20, 20);
      c.fillStyle = '#f4f2ec';
      c.fillRect(ccx - 9, ccy - 9, 18, 18);
      c.fillStyle = '#c8443c';
      c.fillRect(ccx - 2, ccy - 7, 4, 14);       // 竖
      c.fillRect(ccx - 7, ccy - 2, 14, 4);       // 横

      // ③ 落地候诊玻璃窗：门左侧一整片（诊所标志性的"亮堂堂"）
      // 不顶屋檐：顶边留 18px 墙带，底边贴台基上沿
      const winBot = g.wallBot - 6;
      const winTop = Math.max(g.wallTop + 18, winBot - 62);
      const winH2 = Math.max(28, winBot - winTop);
      const winW2 = Math.max(30, g.doorX - wallL - 12);
      const winX = wallL + 5;
      // 窗框
      c.fillStyle = OUT;
      c.fillRect(winX - 2, winTop - 2, winW2 + 4, winH2 + 4);
      c.fillStyle = '#cfd8dc';
      c.fillRect(winX, winTop, winW2, winH2);
      // 玻璃（比住宅窗更亮更冷，像消毒过的诊室）
      c.fillStyle = '#8fb6c4';
      c.fillRect(winX + 2, winTop + 2, winW2 - 4, winH2 - 4);
      c.fillStyle = 'rgba(232,246,250,.55)';
      c.fillRect(winX + 2, winTop + 2, winW2 - 4, Math.round(winH2 * 0.34));
      // 竖向窗棂两道
      c.fillStyle = '#7a8e96';
      c.fillRect(winX + Math.round(winW2 / 3), winTop + 2, 2, winH2 - 4);
      c.fillRect(winX + Math.round(winW2 * 2 / 3), winTop + 2, 2, winH2 - 4);
      // 玻璃反光
      c.fillStyle = 'rgba(255,255,255,.30)';
      c.fillRect(winX + 5, winTop + 4, 3, winH2 - 10);
      // 窗台
      c.fillStyle = '#b8b2a6';
      c.fillRect(winX - 3, winBot, winW2 + 6, 3);

      // ④ 门右侧：一块小白牌 + 门前的候诊长椅
      const plateW = Math.min(44, Math.max(26, (x + w - g.sideW) - (g.doorX + g.doorW) - 14));
      if (plateW >= 24) {
        const plateX = g.doorX + g.doorW + 10;
        const plateY = g.wallTop + 20;
        c.fillStyle = OUT;
        c.fillRect(plateX - 1, plateY - 1, plateW + 2, 13);
        c.fillStyle = '#f4f2ec';
        c.fillRect(plateX, plateY, plateW, 11);
        // 牌上的红十字（小号）
        const mx = plateX + Math.round(plateW / 2);
        c.fillStyle = '#c8443c';
        c.fillRect(mx - 1, plateY + 2, 3, 7);
        c.fillRect(mx - 3, plateY + 4, 7, 3);
      }

      // 门前长椅：靠墙外侧，避开玩家站位（玩家站在门前一格，会把中间挡住）
      const benchW = 30;
      const benchX = g.doorX + g.doorW + 8;
      const benchY = g.wallBot + 4;
      if (benchX + benchW < x + w - 6) {
        c.fillStyle = OUT;
        c.fillRect(benchX - 1, benchY - 1, benchW + 2, 5);
        c.fillStyle = '#a8763f';
        c.fillRect(benchX, benchY, benchW, 3);
        c.fillStyle = '#c9955a';
        c.fillRect(benchX, benchY, benchW, 1);
        for (const lx2 of [benchX + 3, benchX + benchW - 5]) {
          c.fillStyle = OUT;
          c.fillRect(lx2 - 1, benchY + 3, 5, 6);
          c.fillStyle = '#8a5f38';
          c.fillRect(lx2, benchY + 3, 3, 5);
        }
      }
      break;
    }
    case 'V': {
      // 村长家：5×4 二层小楼。墙高只有 90px，石柱不能通到顶（像脚手架）。
      // 特征 = 角石 + 只到门楣高的门廊石柱 + 三角山花门罩 + 上层双窗
      const wallL = x + g.sideW, wallR = x + w - g.sideW;
      const doorH2 = Math.min(Math.round(g.wallH * 0.56), 46);

      // ① 角石（quoins）：墙两端交错凸出的石块，宅子的"厚实感"来自这里
      for (const sideX of [wallL, wallR - 9]) {
        for (let i = 0; i * 11 < g.wallH - 6; i++) {
          const qy = g.wallTop + 4 + i * 11;
          const qw = i % 2 ? 9 : 6;
          c.fillStyle = OUT;
          c.fillRect(sideX - 1, qy - 1, qw + 2, 9);
          c.fillStyle = i % 2 ? '#e8e2d4' : '#d8d2c4';
          c.fillRect(sideX, qy, qw, 7);
          c.fillStyle = 'rgba(255,255,255,.35)';
          c.fillRect(sideX, qy, qw, 1);
        }
      }

      // ② 门廊石柱：只到门楣高度（不通到屋檐），柱头柱础分明
      const colH = doorH2 + 10;
      const colY = g.wallBot - colH;
      for (const side of [-1, 1]) {
        const px = g.doorX + (side < 0 ? -17 : g.doorW + 7);
        // 柱础
        c.fillStyle = OUT;
        c.fillRect(px - 1, g.wallBot - 7, 14, 7);
        c.fillStyle = '#d8d2c4';
        c.fillRect(px, g.wallBot - 6, 12, 5);
        // 柱身
        c.fillStyle = OUT;
        c.fillRect(px - 1, colY, 14, colH);
        c.fillStyle = '#e8e2d4';
        c.fillRect(px, colY + 1, 12, colH - 2);
        c.fillStyle = '#f6f3ea';
        c.fillRect(px + 1, colY + 1, 4, colH - 2);
        c.fillStyle = 'rgba(0,0,0,.12)';
        c.fillRect(px + 10, colY + 1, 2, colH - 2);
        // 柱头
        c.fillStyle = OUT;
        c.fillRect(px - 2, colY - 5, 16, 6);
        c.fillStyle = '#e8e2d4';
        c.fillRect(px - 1, colY - 4, 14, 4);
      }

      // ③ 门罩三角山花：架在两根柱头之间（古典门廊的标志）
      // 上窄下宽：i=0 是最上面那条（最窄），i 越大越宽。
      const pedW = g.doorW + 30;
      const pedX = g.doorX - 15;
      const pedY = colY - 5;
      const pedH = 7;                       // 7 条 × 2px = 14px
      for (let i = 0; i < pedH; i++) {
        const inset = (pedH - 1 - i) * 3;   // 顶部缩进最多，底部 0
        const ww = pedW - inset * 2;
        if (ww <= 0) continue;
        const ry = pedY - pedH * 2 + i * 2;
        c.fillStyle = i < 2 ? '#f6f3ea' : '#e8e2d4';
        c.fillRect(pedX + inset, ry, ww, 2);
      }
      // 三角的左右斜边（硬边轮廓）
      for (let i = 0; i < pedH; i++) {
        const inset = (pedH - 1 - i) * 3;
        const ry = pedY - pedH * 2 + i * 2;
        c.fillStyle = OUT;
        c.fillRect(pedX + inset - 1, ry, 1, 2);
        c.fillRect(pedX + pedW - inset, ry, 1, 2);
      }
      // 山花横梁
      c.fillStyle = OUT;
      c.fillRect(pedX - 1, pedY - 1, pedW + 2, 4);
      c.fillStyle = '#d8d2c4';
      c.fillRect(pedX, pedY, pedW, 2);

      // ④ 上层双窗：村长家的二层要看得出来（通用窗已让位，自己排）
      const winW3 = 26, winH3 = 24;
      const winY3 = g.wallTop + 10;
      for (const wx of [
        wallL + 12,
        wallR - 12 - winW3
      ]) {
        drawPeriodWindow(c, wx, winY3, winW3, winH3);
      }
      break;
    }
    case 'R': {
      // 民居 ×4 共用同一套画法，按**位置与门位**做三种变体，避免南巷三栋完全一样。
      // 变体不是随机：由 (b.x, b.y) 决定，同一栋每次绘制都一致。
      //   0 = 带院墙小栅门（北面两栋 4×4）
      //   1 = 带柴棚（南巷左栋 6×4）
      //   2 = 带花架（南巷右栋 6×4）
      const variant = b.y < 12 ? 0 : (b.x < 20 ? 1 : 2);

      if (variant === 0) {
        // 院墙：门两侧各一段矮墙 + 中间一扇小栅门（北面两栋）
        const gwY = g.wallBot + 8;
        for (const side of [-1, 1]) {
          const gx0 = side < 0 ? x + 6 : g.doorX + g.doorW + 8;
          const gx1 = side < 0 ? g.doorX - 8 : x + w - 6;
          if (gx1 <= gx0) continue;
          c.fillStyle = OUT;
          c.fillRect(gx0, gwY, gx1 - gx0, 5);
          c.fillStyle = '#c8c2b6';
          c.fillRect(gx0, gwY + 1, gx1 - gx0, 3);
          c.fillStyle = 'rgba(255,255,255,.18)';
          c.fillRect(gx0, gwY + 1, gx1 - gx0, 1);
        }
        // 小栅门：门正前方的矮门（两扇，中间留缝）
        const gateW = Math.min(30, g.doorW + 4);
        const gateX = g.doorX + Math.round((g.doorW - gateW) / 2);
        c.fillStyle = OUT;
        c.fillRect(gateX - 1, gwY - 3, gateW + 2, 8);
        c.fillStyle = '#8a6a48';
        c.fillRect(gateX, gwY - 2, Math.round(gateW / 2) - 1, 6);
        c.fillRect(gateX + Math.round(gateW / 2) + 1, gwY - 2, Math.round(gateW / 2) - 1, 6);
        c.fillStyle = '#a8845e';
        c.fillRect(gateX, gwY - 2, gateW, 1);
      } else if (variant === 1) {
        // 柴棚：门右侧贴墙一个斜顶小棚 + 堆柴（南巷左栋）
        const shW = 38, shH = 26;
        const shX = x + w - g.sideW - shW - 10;
        const shY = g.wallBot - shH;
        if (shX > g.doorX + g.doorW + 6) {
          // 棚顶（单坡，向左低）
          for (let i = 0; i < 6; i++) {
            c.fillStyle = OUT;
            c.fillRect(shX - 2 + i, shY - 6 + i, shW + 4 - i * 2, 2);
            c.fillStyle = '#6b4a2e';
            c.fillRect(shX - 1 + i, shY - 5 + i, shW + 2 - i * 2, 1);
          }
          // 棚柱
          c.fillStyle = OUT;
          c.fillRect(shX + 2, shY + 2, 3, shH - 2);
          c.fillRect(shX + shW - 5, shY + 2, 3, shH - 2);
          c.fillStyle = '#8a5f38';
          c.fillRect(shX + 3, shY + 2, 1, shH - 4);
          c.fillRect(shX + shW - 4, shY + 2, 1, shH - 4);
          // 柴堆：交叉堆叠的圆木（硬边小矩形）
          for (let r = 0; r < 3; r++) {
            for (let k = 0; k * 11 < shW - 12; k++) {
              const lx = shX + 5 + k * 11 + (r % 2 ? 5 : 0);
              const ly = g.wallBot - 7 - r * 6;
              if (lx + 10 > shX + shW - 3) continue;
              c.fillStyle = OUT;
              c.fillRect(lx, ly, 10, 6);
              c.fillStyle = r % 2 ? '#a8763f' : '#8a5f38';
              c.fillRect(lx + 1, ly + 1, 8, 4);
              c.fillStyle = '#c9955a';
              c.fillRect(lx + 2, ly + 1, 5, 1);
            }
          }
        }
      } else {
        // 花架：门左侧木架 + 斜撑 + 垂下的藤（南巷右栋）
        const perW = 52;
        const perX = x + g.sideW + 8;
        const perTop = g.wallTop + 20;
        if (perX + perW < g.doorX - 6) {
          // 架顶横木（两根）
          c.fillStyle = OUT;
          c.fillRect(perX - 1, perTop - 1, perW + 2, 5);
          c.fillStyle = '#8a5f38';
          c.fillRect(perX, perTop, perW, 3);
          c.fillStyle = '#a8763f';
          c.fillRect(perX, perTop, perW, 1);
          // 两根斜撑：从墙上的锚点斜到架外端（2px 宽，硬边步进）
          for (const side of [0, 1]) {
            const ax = side === 0 ? perX + perW - 6 : perX + 4;
            const dir = side === 0 ? 1 : -1;
            for (let i = 0; i < 16; i++) {
              c.fillStyle = '#6b4a2e';
              c.fillRect(ax + dir * Math.round(i * 0.55), perTop + 4 + i, 2, 1);
            }
          }
          // 藤蔓：从横木垂下的绿条 + 花点
          for (let k = 0; k * 8 < perW - 4; k++) {
            const vx = perX + 4 + k * 8;
            const len = 10 + ((k * 13) % 14);
            c.fillStyle = k % 2 ? '#4a7a3a' : '#5a8a46';
            c.fillRect(vx, perTop + 3, 2, len);
            c.fillStyle = k % 3 ? '#e86a9a' : '#f2d45c';
            c.fillRect(vx - 1, perTop + 3 + len, 4, 3);
          }
        }
      }
      break;
    }
    default:
      // 其它字符（暂未设计）：最简，不加附件
      break;
  }
}

/**
 * 温室专用外观（玻璃棚，不是房屋）：
 * 拱形玻璃顶 + 骨架肋条 + 通体玻璃墙（内含作物轮廓）+ 木框玻璃门。
 */
function drawGreenhouse(c: Ctx, b: { ch: string; x: number; y: number; w: number; h: number }): void {
  const x = b.x * TILE, y = b.y * TILE;
  const w = b.w * TILE, h = b.h * TILE;
  const OUT = '#42301f';
  const FRAME = '#6b5a3e';
  const FRAME_HI = '#8d7a56';
  const GLASS = '#bfe0e8';
  const GLASS_HI = '#e8f6fa';
  const GLASS_LO = '#8fc4d0';

  const roofH = Math.round(h * 0.5);
  const wallTop = y + roofH;
  const wallBot = y + h - 8;
  const sideW = 5;

  c.fillStyle = 'rgba(48,36,24,.18)';
  c.fillRect(x + 4, y + h - 4, w - 8, 4);

  // 拱形玻璃顶：逐行按半椭圆收窄
  const rows = Math.max(10, Math.ceil(roofH / 2));
  const cx = x + w / 2;
  for (let i = 0; i < rows; i++) {
    const t = rows > 1 ? i / (rows - 1) : 1;
    const k = Math.sqrt(Math.max(0, 1 - (1 - t) * (1 - t)));
    const halfW = Math.round((w / 2) * (0.3 + 0.7 * k));
    const ry = y + 3 + Math.round((roofH - 3) * t);
    const rh = Math.max(1, Math.round(roofH / rows) + 1);
    c.fillStyle = t < 0.4 ? GLASS_HI : t < 0.78 ? GLASS : GLASS_LO;
    c.fillRect(Math.round(cx - halfW), ry, halfW * 2, rh);
    // 拱顶外轮廓（1px 硬边）
    c.fillStyle = OUT;
    c.fillRect(Math.round(cx - halfW) - 1, ry, 1, rh);
    c.fillRect(Math.round(cx + halfW), ry, 1, rh);
  }
  // 顶部封边
  c.fillStyle = OUT;
  c.fillRect(Math.round(cx - (w / 2) * 0.3) - 1, y + 2, Math.round(w * 0.3) + 2, 2);
  c.fillStyle = FRAME_HI;
  c.fillRect(Math.round(cx - (w / 2) * 0.3), y + 6, Math.round(w * 0.3), 2);

  // 拱顶横向弧肋（2 道）
  for (const frac of [0.42, 0.78]) {
    const k = Math.sqrt(Math.max(0, 1 - (1 - frac) * (1 - frac)));
    const halfW = Math.round((w / 2) * (0.3 + 0.7 * k));
    const ry = y + 3 + Math.round((roofH - 3) * frac);
    c.fillStyle = FRAME;
    c.fillRect(Math.round(cx - halfW), ry, halfW * 2, 2);
    c.fillStyle = FRAME_HI;
    c.fillRect(Math.round(cx - halfW), ry, halfW * 2, 1);
  }
  // 拱顶竖向肋（4 道，沿拱面走向）
  for (let i = 1; i < 5; i++) {
    const u = i / 5;
    for (let r = 0; r < rows; r++) {
      const t = rows > 1 ? r / (rows - 1) : 1;
      const k = Math.sqrt(Math.max(0, 1 - (1 - t) * (1 - t)));
      const halfW = (w / 2) * (0.3 + 0.7 * k);
      const px = Math.round(cx - halfW + halfW * 2 * u);
      const ry = y + 3 + Math.round((roofH - 3) * t);
      c.fillStyle = 'rgba(107,90,62,.55)';
      c.fillRect(px, ry, 1, 2);
    }
  }

  // 玻璃墙：内部作物 → 玻璃罩 → 反光带
  const wallH = wallBot - wallTop;
  c.fillStyle = '#7ba05a';
  c.fillRect(x + sideW, wallTop, w - sideW * 2, wallH);
  for (let i = 0; i < Math.floor((w - sideW * 2) / 20); i++) {
    const px = x + sideW + 8 + i * 20;
    c.fillStyle = '#4f8a3e';
    c.fillRect(px, wallBot - 10, 9, 8);
    c.fillStyle = '#69a850';
    c.fillRect(px + 1, wallBot - 11, 7, 4);
  }
  c.fillStyle = 'rgba(232,246,250,.58)';
  c.fillRect(x + sideW, wallTop, w - sideW * 2, wallH);
  for (let i = 0; i < 4; i++) {
    const gx = x + sideW + 8 + i * Math.round((w - sideW * 2 - 16) / 4);
    c.fillStyle = 'rgba(255,255,255,.28)';
    c.fillRect(gx, wallTop + 2, 4, wallH - 4);
  }
  // 玻璃框立柱 + 腰梁
  for (let i = 0; i <= 4; i++) {
    const px = Math.round(x + sideW + (w - sideW * 2) * (i / 4));
    c.fillStyle = FRAME;
    c.fillRect(px - 1, wallTop, 2, wallH);
    c.fillStyle = 'rgba(141,122,86,.7)';
    c.fillRect(px - 1, wallTop, 1, wallH);
  }
  c.fillStyle = FRAME;
  c.fillRect(x + sideW, wallTop + Math.round(wallH * 0.5), w - sideW * 2, 2);

  // 墙体轮廓
  c.fillStyle = OUT;
  c.fillRect(x + sideW - 1, wallTop, 1, wallH);
  c.fillRect(x + w - sideW, wallTop, 1, wallH);
  c.fillRect(x + sideW - 1, wallBot, w - sideW * 2 + 2, 1);

  // 矮砖基座
  c.fillStyle = '#8d8272';
  c.fillRect(x + 2, wallBot, w - 4, 8);
  c.fillStyle = '#a89c86';
  c.fillRect(x + 2, wallBot, w - 4, 2);
  c.fillStyle = 'rgba(50,44,36,.26)';
  for (let px = x + 10; px < x + w - 8; px += 16) c.fillRect(px, wallBot + 2, 1, 5);

  // 门：木框玻璃门
  const door = mapDoors(getScene()).find(
    (d) => d.x >= b.x && d.x < b.x + b.w && d.y >= b.y && d.y < b.y + b.h
  );
  const doorW = 30;
  const doorH = Math.min(wallH - 4, 40);
  const doorX = door
    ? x + (door.x - b.x) * TILE + Math.round((TILE - doorW) / 2)
    : x + Math.round(w / 2 - doorW / 2);
  const doorY = wallBot - doorH;
  c.fillStyle = OUT;
  c.fillRect(doorX - 2, doorY - 2, doorW + 4, doorH + 2);
  c.fillStyle = FRAME;
  c.fillRect(doorX, doorY, doorW, doorH);
  c.fillStyle = '#cfe8ee';
  c.fillRect(doorX + 3, doorY + 3, doorW - 6, doorH - 6);
  c.fillStyle = 'rgba(255,255,255,.36)';
  c.fillRect(doorX + 5, doorY + 5, 5, doorH - 12);
  c.fillStyle = FRAME;
  c.fillRect(doorX + Math.round(doorW / 2) - 1, doorY + 3, 2, doorH - 6);
  c.fillStyle = '#a89880';
  c.fillRect(doorX - 4, wallBot, doorW + 8, 4);
}

/**
 * 按 ASCII 地图的建筑矩形画一栋房子。
 * 温室（P）是玻璃棚，与房屋不是同一类，走独立画法；其余共用 drawBuilding。
 */
function drawMapBuilding(c: Ctx, b: { ch: string; x: number; y: number; w: number; h: number }): void {
  const scene = getScene();
  if (scene === 'farm' && b.ch === 'P') {
    drawGreenhouse(c, b);
    return;
  }
  const pal = (scene === 'farm' ? FARM_PALETTES : TOWN_PALETTES)[b.ch]
    ?? TOWN_PALETTES.R;
  const door = mapDoors(scene).find(
    (d) => d.x >= b.x && d.x < b.x + b.w && d.y >= b.y && d.y < b.y + b.h
  );
  const doorOffset = door ? { tx: door.x - b.x, ty: door.y - b.y } : null;
  drawBuilding(c, b, pal, doorOffset);
}

// B3：旧建筑绘制函数保留供回滚，ASCII 场景不再调用；用 void 引用避免 noUnusedLocals
void [drawHouse, drawPens, drawCoop, drawBarn, drawTownBuildings];

function drawTile(c: Ctx, tx: number, ty: number, t: number) {
  const x = tx * TILE, y = ty * TILE;
  const r = hash(tx, ty);

  switch (t) {
    case T.GRASS:
    case T.FLOWER: {
      c.fillStyle = pal.grass;
      c.fillRect(x, y, TILE, TILE);

      // 大尺度色块：让整片草地不是均匀一色（按 3×3 格为单位）
      const patch = hash(Math.floor(tx / 3) * 31, Math.floor(ty / 3) * 47);
      if (patch > 0.72) {
        c.fillStyle = 'rgba(28,58,20,.13)';
        c.fillRect(x, y, TILE, TILE);
      } else if (patch < 0.22) {
        c.fillStyle = 'rgba(200,215,140,.10)';
        c.fillRect(x, y, TILE, TILE);
      }
      // 更细的一层：单格明暗微差，破掉网格感
      const micro = hash(tx * 13, ty * 7);
      if (micro > 0.85) {
        c.fillStyle = 'rgba(20,45,15,.07)';
        c.fillRect(x, y, TILE, TILE);
      }

      // 草叶：暗底 + 亮顶，营造细密纹理
      for (let i = 0; i < 9; i++) {
        const rr = hash(tx * 7 + i, ty * 13 + i * 3);
        const px = Math.floor(x + 3 + rr * (TILE - 8));
        const py = Math.floor(y + 5 + hash(tx + i * 5, ty + i) * (TILE - 14));
        const hh = 3 + Math.floor(hash(tx + i, ty * 2 + i) * 3);
        c.fillStyle = pal.grassDark;
        c.fillRect(px, py, 2, hh);
        c.fillStyle = pal.grassHi;
        c.fillRect(px, py, 2, 2);
      }

      // 零星深色小坑，制造起伏
      for (let i = 0; i < 2; i++) {
        const rr = hash(tx * 17 + i * 3, ty * 29 + i);
        c.fillStyle = pal.grassDark;
        c.fillRect(
          Math.floor(x + 8 + rr * (TILE - 18)),
          Math.floor(y + 10 + hash(tx * 3, ty + i) * (TILE - 20)),
          3, 2
        );
      }

      if (t === T.FLOWER && pal.bloom) {
        const cols = ['#f2d45c', '#f08fb0', '#fffdf7', '#e88f6a'];
        for (let i = 0; i < 3; i++) {
          const rr = hash(tx * 31 + i, ty * 17 + i);
          const px = Math.floor(x + 9 + rr * (TILE - 20));
          const py = Math.floor(y + 11 + hash(tx + i * 9, ty * 3 + i) * (TILE - 24));
          // 花茎
          c.fillStyle = pal.flowerStem;
          c.fillRect(px + 1, py + 3, 1, 4);
          // 花瓣（环状四点 + 花心）
          c.fillStyle = cols[Math.floor(rr * cols.length)];
          c.fillRect(px, py, 3, 3);
          c.fillRect(px - 1, py + 1, 1, 1);
          c.fillRect(px + 3, py + 1, 1, 1);
          c.fillRect(px + 1, py - 1, 1, 1);
          c.fillStyle = '#fff8d8';
          c.fillRect(px + 1, py + 1, 1, 1);
        }
      }

      // 季节装饰层：按 curSeason 画 1px 硬边颗粒，换季时 applySeason 重绘 base
      const deco = hash(tx * 29 + 7, ty * 31 + 13);
      if (curSeason === 'spring' && deco > 0.6) {
        // 春：飘落的花瓣（粉/白小点）
        c.fillStyle = deco > 0.85 ? '#f7c8d8' : '#fff2f6';
        c.fillRect(Math.floor(x + 6 + deco * (TILE - 14)), Math.floor(y + 8 + r * (TILE - 16)), 2, 2);
      } else if (curSeason === 'autumn' && deco > 0.55) {
        // 秋：枯叶（棕/橙 3x2 块）
        c.fillStyle = deco > 0.8 ? '#b5652f' : '#d99a3c';
        const lx = Math.floor(x + 5 + deco * (TILE - 14));
        const ly = Math.floor(y + 9 + r * (TILE - 16));
        c.fillRect(lx, ly, 3, 2);
        c.fillRect(lx + 1, ly - 1, 1, 1);
      } else if (curSeason === 'winter' && deco > 0.42) {
        // 冬：积雪斑块（白/浅蓝 4x2 硬边，不用半透明）
        c.fillStyle = deco > 0.75 ? '#ffffff' : '#dbe8f0';
        c.fillRect(Math.floor(x + 4 + deco * (TILE - 16)), Math.floor(y + 10 + r * (TILE - 18)), 4, 2);
      }
      break;
    }
    case T.PATH: {
      c.fillStyle = MAT.path.base;
      c.fillRect(x, y, TILE, TILE);
      // 碎石颗粒（亮/暗交错）
      for (let i = 0; i < 10; i++) {
        const rr = hash(tx * 11 + i, ty * 23 + i * 5);
        const px = Math.floor(x + 3 + rr * (TILE - 9));
        const py = Math.floor(y + 3 + hash(tx + i, ty * 7 + i) * (TILE - 9));
        c.fillStyle = i % 2 === 0 ? MAT.path.mid : MAT.path.hi;
        c.fillRect(px, py, 3, 2);
      }
      // 接缝的暗线，让路面有砖块感
      c.fillStyle = MAT.path.line;
      c.globalAlpha = 0.18;
      c.fillRect(x, y + TILE - 1, TILE, 1);
      c.globalAlpha = 1;
      break;
    }
    case T.SAND: {
      // 沙滩：底色 + 三档颗粒 + 零星贝壳点，全部整数硬边
      c.fillStyle = MAT.sand.base;
      c.fillRect(x, y, TILE, TILE);
      for (let i = 0; i < 8; i++) {
        const rr = hash(tx * 13 + i, ty * 7 + i * 3);
        c.fillStyle = i % 3 === 0 ? MAT.sand.mid : MAT.sand.hi;
        c.fillRect(
          Math.floor(x + 3 + rr * (TILE - 8)),
          Math.floor(y + 4 + hash(tx + i * 5, ty + i) * (TILE - 10)),
          2 + (i % 2), 2
        );
      }
      // 贝壳：3x2 亮块 + 1px 芯
      if (r > 0.55) {
        const bx = Math.floor(x + 8 + r * (TILE - 20));
        const by = Math.floor(y + 12 + hash(tx, ty + 3) * (TILE - 20));
        c.fillStyle = '#fffdf4';
        c.fillRect(bx, by, 3, 2);
        c.fillStyle = '#d9b08c';
        c.fillRect(bx + 1, by, 1, 1);
      }
      break;
    }
    case T.ROCK: {
      // 岩滩：底色 + 大小不一的碎石块，三档明暗，硬边
      c.fillStyle = MAT.shore.base;
      c.fillRect(x, y, TILE, TILE);
      for (let i = 0; i < 10; i++) {
        const rr = hash(tx * 11 + i, ty * 17 + i * 5);
        const px = Math.floor(x + 2 + rr * (TILE - 8));
        const py = Math.floor(y + 3 + hash(tx + i * 3, ty + i) * (TILE - 9));
        const sz = 2 + Math.floor(hash(tx + i, ty * 7) * 3);
        c.fillStyle = MAT.shore.mid;
        c.fillRect(px, py, sz, sz);
        c.fillStyle = MAT.shore.hi;
        c.fillRect(px, py, sz, 1);
      }
      break;
    }
    case T.WATER: {
      c.fillStyle = MAT.water.base;
      c.fillRect(x, y, TILE, TILE);
      // 深水底纹
      c.fillStyle = MAT.water.mid;
      c.globalAlpha = 0.35;
      c.fillRect(x + 4 + r * 10, y + 26 + r * 10, 20, 4);
      c.globalAlpha = 1;
      // 波纹高光
      c.fillStyle = MAT.water.hi;
      c.fillRect(x + 5 + r * 12, y + 11 + r * 18, 16, 2);
      c.fillRect(x + 24, y + 31 + r * 6, 12, 2);
      // 岸沿
      c.fillStyle = 'rgba(255,255,255,.22)';
      c.fillRect(x, y, TILE, 2);
      // 冬天结冰：浅蓝冰面 + 白色冰裂纹，硬边，不用半透明
      if (curSeason === 'winter') {
        c.fillStyle = '#bcd8e8';
        c.fillRect(x, y, TILE, TILE);
        c.fillStyle = '#eaf4fa';
        c.fillRect(x + 3, y + 5 + r * 8, 12, 2);
        c.fillRect(x + 18, y + 20 + r * 6, 10, 2);
        c.fillStyle = '#9fc0d4';
        c.fillRect(x + 14, y + 8, 2, 10);
        c.fillRect(x + 24, y + 24, 8, 2);
      }
      break;
    }
    case T.SOIL: {
      c.fillStyle = MAT.soil.base;
      c.fillRect(x, y, TILE, TILE);
      // 垄沟：三道横向暗槽，上下各带一条高光，形成"犁过"的立体感
      for (let i = 0; i < 3; i++) {
        const gy = Math.floor(y + 9 + i * 13);
        c.fillStyle = MAT.soil.dark;
        c.fillRect(x + 4, gy, TILE - 8, 3);
        c.fillStyle = MAT.soil.hi;
        c.fillRect(x + 4, gy - 1, TILE - 8, 1);
      }
      // 土粒
      for (let i = 0; i < 6; i++) {
        const rr = hash(tx * 3 + i, ty * 19 + i);
        c.fillStyle = i % 2 ? MAT.soil.mid : MAT.soil.hi;
        c.fillRect(
          Math.floor(x + 4 + rr * (TILE - 10)),
          Math.floor(y + 4 + hash(tx + i * 2, ty + i) * (TILE - 10)),
          3, 2
        );
      }
      break;
    }
    case T.WALL:
    case T.ROOF:
      // 由 drawHouse / drawCoop / drawBarn 统一绘制
      c.fillStyle = pal.grass;
      c.fillRect(x, y, TILE, TILE);
      break;
    case T.CLIFF: {
      // 山壁：岩体色块 + 1px 硬边 + 岩层横纹 + 暗部。与树丛明显区分，山口才看得出是通路
      const C = { base: '#8b7f6b', hi: '#a39680', lo: '#6b6052', dark: '#4e463a' };
      c.fillStyle = C.base;
      c.fillRect(x, y, TILE, TILE);
      // 岩块（2×2 硬边色块，确定性哈希）
      for (let by = 0; by < 2; by++) for (let bx = 0; bx < 2; bx++) {
        const hv = hash(tx * 7 + bx * 3, ty * 11 + by * 5);
        const px = x + bx * 19, py = y + by * 19;
        c.fillStyle = hv > 0.5 ? C.hi : C.lo;
        c.fillRect(px + 1, py + 1, 17, 17);
        // 左上高光 + 右下暗边（立体感）
        c.fillStyle = 'rgba(255,250,235,.18)';
        c.fillRect(px + 1, py + 1, 17, 1);
        c.fillRect(px + 1, py + 1, 1, 17);
        c.fillStyle = 'rgba(40,32,24,.26)';
        c.fillRect(px + 1, py + 17, 17, 1);
        c.fillRect(px + 17, py + 1, 1, 17);
      }
      // 岩缝（横竖交错）
      c.fillStyle = C.dark;
      c.fillRect(x, y + 18, TILE, 1);
      c.fillRect(x + 18, y, 1, TILE);
      c.fillRect(x + 6, y + 6, 4, 2);
      c.fillRect(x + 26, y + 25, 5, 2);
      break;
    }
    case T.TREE: {
      c.fillStyle = pal.grass;
      c.fillRect(x, y, TILE, TILE);
      // 草场的蘑菇/岩石是独立道具，不要画成树
      const tch = getScene() === 'pasture' ? charAt('pasture', tx, ty) : '';
      if (tch === 'G') { drawMushroom(c, x, y, tx, ty); break; }
      if (tch === 'R') { drawBoulder(c, x, y, tx, ty); break; }
      drawThicket(c, x + TILE / 2, y + TILE - 6, tx * 31 + ty * 7, 0.92 + r * 0.16);
      break;
    }
    case T.HEDGE: {
      // 先按原始地图字符分辨道具：路灯/信箱/出货箱/井/水槽/花坛
      const ch = charAt(getScene(), tx, ty);
      // 喷泉底座是石板（不是草地），这样圆形喷泉外圈不会有绿角
      c.fillStyle = ch === 'Q' ? MAT.path.base : pal.grass;
      c.fillRect(x, y, TILE, TILE);
      if (ch === 'l') { drawLamp(c, x, y); break; }
      if (ch === 'm') { drawMailbox(c, x, y); break; }
      if (ch === 'o') { drawShippingBin(c, x, y); break; }
      if (ch === 'W' && getScene() === 'farm') { drawWellTile(c, x, y); break; }
      if (ch === 'w') { drawWaterTrough(c, x, y); break; }
      if (ch === 'g') { drawFlowerBed(c, x, y, tx, ty); break; }
      if (ch === 'n') { drawNoticeBoard(c, x, y); break; }
      if (ch === 'h') { drawHayRack(c, x, y); break; }
      if (ch === 'F') { drawWildflower(c, x, y, tx, ty); break; }
      if (ch === 'Q') { break; }   // 喷泉本体由 drawFountain 画
      // `+` 是木栅栏（畜栏/围栏），不能画成灌木丛——这正是"草乱摆"的主因
      if (ch === '+') { drawFence(c, x, y, tx, ty); break; }
      // 其余（边界灌木带）走灌木
      drawHedge(c, x, y, tx * 131 + ty * 17);
      break;
    }
    /* ---------------- 室内 ---------------- */
    case T.FLOOR: {
      // 木地板：横向长板 + 板缝
      c.fillStyle = '#c9a06a';
      c.fillRect(x, y, TILE, TILE);
      c.fillStyle = '#b98d5c';
      for (let i = 0; i < 3; i++) c.fillRect(x, y + 15 + i * 16, TILE, 2);
      c.fillStyle = '#d8b481';
      for (let i = 0; i < 3; i++) c.fillRect(x, y + 13 + i * 16, TILE, 1);
      // 随机板端竖缝
      const seam = Math.floor(hash(tx, ty) * 3) * 16 + 4;
      c.fillStyle = '#b98d5c';
      c.fillRect(x + seam, y, 2, TILE);
      c.fillStyle = 'rgba(255,255,255,.06)';
      c.fillRect(x, y, TILE, 1);
      break;
    }
    case T.FLOOR_STONE: {
      // 石地板：方砖 + 缝
      c.fillStyle = '#a9a49b';
      c.fillRect(x, y, TILE, TILE);
      c.fillStyle = '#b8b3aa';
      c.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
      c.fillStyle = '#8f8a82';
      c.fillRect(x, y, TILE, 2);
      c.fillRect(x, y, 2, TILE);
      const r2 = hash(tx * 5, ty * 7);
      c.fillStyle = '#c4bfb6';
      c.fillRect(x + 6 + r2 * 20, y + 8 + r2 * 18, 10, 6);
      break;
    }
    case T.WALL_IN: {
      // 室内墙：暗色木墙 + 顶部亮边
      c.fillStyle = '#5a4636';
      c.fillRect(x, y, TILE, TILE);
      c.fillStyle = '#6b5544';
      c.fillRect(x, y, TILE, TILE - 4);
      c.fillStyle = 'rgba(0,0,0,.18)';
      c.fillRect(x, y + TILE - 6, TILE, 6);
      // 砖缝
      c.fillStyle = 'rgba(0,0,0,.14)';
      const off = (ty % 2) * 24;
      c.fillRect(x + ((tx * 24 + off) % TILE), y, 2, TILE);
      break;
    }
    case T.DOOR: {
      if (getScene() === 'mine') {
        // 矿洞出口：向上的洞口
        c.fillStyle = '#2b2220';
        c.fillRect(x, y, TILE, TILE);
        c.fillStyle = '#4a3a34';
        c.fillRect(x + 6, y + 6, TILE - 12, TILE - 12);
        c.fillStyle = '#141010';
        c.beginPath();
        c.ellipse(x + TILE / 2, y + TILE / 2, 12, 14, 0, 0, Math.PI * 2);
        c.fill();
      } else if (getScene() === 'farm') {
        // 农场上的门：house 的门会被 drawHouse 覆盖，这里给 coop/barn/矿洞画门
        c.fillStyle = pal.grass;
        c.fillRect(x, y, TILE, TILE);
        // 矿洞入口画成石拱
        if (tx === FARM_DOORS.mine.tx && ty === FARM_DOORS.mine.ty) {
          c.fillStyle = '#6b6058';
          c.beginPath();
          c.moveTo(x + 2, y + TILE);
          c.lineTo(x + 2, y + 20);
          c.quadraticCurveTo(x + TILE / 2, y - 4, x + TILE - 2, y + 20);
          c.lineTo(x + TILE - 2, y + TILE);
          c.closePath();
          c.fill();
          c.fillStyle = '#100c0c';
          c.beginPath();
          c.moveTo(x + 9, y + TILE);
          c.lineTo(x + 9, y + 24);
          c.quadraticCurveTo(x + TILE / 2, y + 6, x + TILE - 9, y + 24);
          c.lineTo(x + TILE - 9, y + TILE);
          c.closePath();
          c.fill();
        } else {
          c.fillStyle = '#5a3c22';
          c.fillRect(x + 6, y + 8, TILE - 12, TILE - 8);
          c.fillStyle = '#7a5334';
          c.fillRect(x + 9, y + 11, TILE - 18, TILE - 11);
          c.fillStyle = '#e8c86a';
          c.fillRect(x + TILE - 16, y + 26, 4, 4);
        }
      } else {
        // 室内门：木门 + 门框
        c.fillStyle = '#3d2f24';
        c.fillRect(x, y, TILE, TILE);
        c.fillStyle = '#7a5334';
        c.fillRect(x + 4, y + 2, TILE - 8, TILE - 2);
        c.fillStyle = '#9b7350';
        c.fillRect(x + 7, y + 5, TILE - 14, TILE - 8);
        c.fillStyle = '#e8c86a';
        c.fillRect(x + TILE - 16, y + TILE / 2, 4, 4);
      }
      break;
    }
    /* ---------------- 矿洞 ---------------- */
    case T.MINE_WALL: {
      c.fillStyle = '#2f2724';
      c.fillRect(x, y, TILE, TILE);
      c.fillStyle = '#3d332e';
      c.fillRect(x, y, TILE, TILE - 3);
      // 岩块纹理
      const rr = hash(tx * 7, ty * 11);
      c.fillStyle = '#4a3f39';
      c.fillRect(x + 4 + rr * 20, y + 6 + rr * 18, 12, 8);
      c.fillStyle = 'rgba(0,0,0,.22)';
      c.fillRect(x, y + TILE - 5, TILE, 5);
      break;
    }
    case T.MINE_FLOOR: {
      c.fillStyle = '#4a4038';
      c.fillRect(x, y, TILE, TILE);
      c.fillStyle = '#544940';
      c.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
      // 碎石
      for (let i = 0; i < 5; i++) {
        const rr = hash(tx * 13 + i, ty * 17 + i * 3);
        c.fillStyle = i % 2 ? '#5e5249' : '#3f362f';
        c.fillRect(Math.floor(x + 5 + rr * (TILE - 12)), Math.floor(y + 6 + hash(tx + i, ty + i) * (TILE - 14)), 4, 3);
      }
      break;
    }
    case T.LADDER: {
      // 矿洞口的 `u`：在森林里是**山壁上的洞口**（两侧是 % 山壁），不是地上的木梯。
      // 其余场景（矿洞内部的上下梯）仍按木梯画。
      if (getScene() === 'forest') {
        // 岩壁底
        c.fillStyle = '#6b6052';
        c.fillRect(x, y, TILE, TILE);
        // 每格一个独立洞口，左右各留 8px 岩柱 → 两个 u 之间自然形成一根石柱
        const openW = TILE - 16, openX = x + 8;
        const archH = 9;
        // 拱边石：画在洞口**外侧**（先画，再让洞口盖住内侧）
        c.fillStyle = '#a39680';
        for (let i = 0; i < archH; i++) {
          const inset = Math.round((archH - i) * 1.5);
          c.fillRect(openX + inset - 3, y + i, 3, 1);
          c.fillRect(openX + openW - inset, y + i, 3, 1);
        }
        c.fillRect(openX - 3, y + archH, 3, TILE - archH);
        c.fillRect(openX + openW, y + archH, 3, TILE - archH);
        // 洞口内膛（黑）：上窄下宽的拱形，逐行画硬边
        c.fillStyle = '#141010';
        for (let i = 0; i < TILE; i++) {
          const inset = i < archH ? Math.round((archH - i) * 1.5) : 0;
          c.fillRect(openX + inset, y + i, openW - inset * 2, 1);
        }
        // 洞口里的梯子（提示"可以下去"）：两根细梁 + 三道横档
        c.fillStyle = '#7a5a34';
        c.fillRect(x + Math.round(TILE / 2) - 7, y + 21, 3, TILE - 21);
        c.fillRect(x + Math.round(TILE / 2) + 4, y + 21, 3, TILE - 21);
        c.fillStyle = '#a8844e';
        for (let i = 0; i < 3; i++) {
          c.fillRect(x + Math.round(TILE / 2) - 7, y + 24 + i * 5, TILE - 28, 2);
        }
        break;
      }
      c.fillStyle = '#4a4038';
      c.fillRect(x, y, TILE, TILE);
      // 梯子：两根竖梁 + 横档
      c.fillStyle = '#8a6a3e';
      c.fillRect(x + 12, y + 2, 5, TILE - 4);
      c.fillRect(x + TILE - 17, y + 2, 5, TILE - 4);
      c.fillStyle = '#a8844e';
      for (let i = 0; i < 5; i++) {
        c.fillRect(x + 12, y + 6 + i * 9, TILE - 24, 4);
      }
      break;
    }
    default: {
      c.fillStyle = pal.grass;
      c.fillRect(x, y, TILE, TILE);
    }
  }
}

/* ---------------- 室内家具 ---------------- */

/** 房间内一圈暖色光晕，让室内不像一块平的色板 */
/* ---------------- 室内：墙体立面 ---------------- */

/** 窗户在房间里的相对位置（0~1），底图与动态层共用 */
export function windowRects(scene: string): Array<{ x: number; y: number; w: number; h: number }> {
  const r = ROOMS[scene as IndoorScene];
  if (!r) return [];
  const L = r.x0 * TILE;
  const R = (r.x1 + 1) * TILE;
  const width = R - L;
  const T0 = r.y0 * TILE;
  const winY = T0 - TILE * 1.55;
  const winW = 44;
  const winH = 34;
  // 房间宽就开两扇，窄就一扇
  const two = width >= TILE * 11;
  if (two) {
    return [
      { x: L + width * 0.22 - winW / 2, y: winY, w: winW, h: winH },
      { x: L + width * 0.72 - winW / 2, y: winY, w: winW, h: winH }
    ];
  }
  return [{ x: L + width / 2 - winW / 2, y: winY, w: winW, h: winH }];
}

/**
 * 室内墙体：把上方画成「看得见墙面」的立面，两侧与下方只留墙沿。
 * 这是让俯视室内「像房间」而不是「一堆砖」的关键。
 */
function drawIndoorWalls(c: Ctx, scene: string) {
  const r = ROOMS[scene as IndoorScene];
  if (!r) return;

  const L = r.x0 * TILE;
  const R = (r.x1 + 1) * TILE;
  const T0 = r.y0 * TILE;
  const B = (r.y1 + 1) * TILE;
  const { w: sw, h: sh } = sceneSize();
  const W = sw * TILE;
  const H = sh * TILE;

  // 1) 房间外压暗：突出「房间在一个更大的建筑内部」
  //    注意跳过门格那一格，否则门会被一起压暗
  const doorPx = r.door.tx * TILE;
  c.fillStyle = 'rgba(8,6,5,.80)';
  c.fillRect(0, 0, W, T0);
  c.fillRect(0, B + TILE, W, H - B - TILE);        // 下墙行以下
  c.fillRect(0, B, doorPx, TILE);                   // 下墙行·门左
  c.fillRect(doorPx + TILE, B, W - doorPx - TILE, TILE); // 下墙行·门右
  c.fillRect(0, 0, L, H);
  c.fillRect(R, 0, W - R, H);

  // 2) 上方墙立面（向外 2.6 格，能看到「墙面」）
  const facadeH = TILE * 2.6;
  const fy = T0 - facadeH;

  // 墙面：上暗下亮的渐变（光从窗户和地面反弹）
  const g = c.createLinearGradient(0, fy, 0, T0);
  g.addColorStop(0, '#241a14');
  g.addColorStop(0.30, '#463229');
  g.addColorStop(0.72, '#6b5040');
  g.addColorStop(1, '#7d6149');
  c.fillStyle = g;
  c.fillRect(L, fy, R - L, facadeH);

  // 墙板竖纹
  c.fillStyle = 'rgba(0,0,0,.14)';
  for (let x = L + 30; x < R; x += 52) c.fillRect(x, fy + 6, 1, facadeH - 26);
  // 横向腰线
  c.fillStyle = 'rgba(255,230,190,.07)';
  c.fillRect(L, fy + facadeH * 0.30, R - L, 1);

  // 墙裙（踢脚线）
  c.fillStyle = '#2e211a';
  c.fillRect(L, T0 - 18, R - L, 18);
  c.fillStyle = '#4a3527';
  c.fillRect(L, T0 - 18, R - L, 3);
  c.fillStyle = 'rgba(0,0,0,.22)';
  c.fillRect(L, T0 - 3, R - L, 3);

  // 3) 窗户框（玻璃颜色在动态层，随时间变）
  for (const w of windowRects(scene)) {
    // 外框
    c.fillStyle = '#3a2a1e';
    c.fillRect(w.x - 3, w.y - 3, w.w + 6, w.h + 6);
    c.fillStyle = '#5a4230';
    c.fillRect(w.x - 2, w.y - 2, w.w + 4, w.h + 4);
    // 玻璃底色（中性，动态层会覆盖）
    c.fillStyle = '#6a7a86';
    c.fillRect(w.x, w.y, w.w, w.h);
    // 窗棂
    c.fillStyle = '#5a4230';
    c.fillRect(w.x + w.w / 2 - 1, w.y, 3, w.h);
    c.fillRect(w.x, w.y + w.h / 2 - 1, w.w, 3);
    // 窗台
    c.fillStyle = '#7d6149';
    c.fillRect(w.x - 5, w.y + w.h + 2, w.w + 10, 4);
    c.fillStyle = 'rgba(255,240,210,.18)';
    c.fillRect(w.x - 5, w.y + w.h + 2, w.w + 10, 1);
  }

  // 4) 左右侧墙：一窄条，表现墙的厚度
  c.fillStyle = '#4a3527';
  c.fillRect(L - 10, T0, 10, B - T0);
  c.fillRect(R, T0, 10, B - T0);
  c.fillStyle = 'rgba(255,230,190,.10)';
  c.fillRect(L - 10, T0, 3, B - T0);
  c.fillStyle = 'rgba(0,0,0,.3)';
  c.fillRect(R + 7, T0, 3, B - T0);

  // 5) 下墙：整一格高，门的位置留洞——门是「墙上的门」，不是「地板上的洞」
  //
  // 2026-12-04 修：原先下墙画在 B = (y1+1)*TILE，而房间铺满地图（y1=14），
  // B = 15*38 正好落在画面之外——整道下墙和门框被裁掉，只剩门板孤零零挂在最底行，
  // 看起来像"一块木板贴在画面下方"。把下墙基准上移一格（画在 y1 那一行）即可，
  // 门格本身仍然保留可通行，墙只画在门两侧与门楣。
  const wallY = B - TILE;
  const doorX = r.door.tx * TILE;
  const leftW = doorX - (L - 10);
  const rightX = doorX + TILE;
  const rightW = (R + 10) - rightX;

  c.fillStyle = '#3a2a1e';
  if (leftW > 0) c.fillRect(L - 10, wallY, leftW, TILE);
  if (rightW > 0) c.fillRect(rightX, wallY, rightW, TILE);
  // 墙顶高光 + 底部投影
  c.fillStyle = '#5a4230';
  if (leftW > 0) c.fillRect(L - 10, wallY, leftW, 3);
  if (rightW > 0) c.fillRect(rightX, wallY, rightW, 3);
  c.fillStyle = 'rgba(0,0,0,.28)';
  if (leftW > 0) c.fillRect(L - 10, wallY + TILE - 4, leftW, 4);
  if (rightW > 0) c.fillRect(rightX, wallY + TILE - 4, rightW, 4);

  // 门框：把门嵌进墙里
  c.fillStyle = '#241a14';
  c.fillRect(doorX - 3, wallY - 2, TILE + 6, 4);       // 门楣
  c.fillStyle = '#2e211a';
  c.fillRect(doorX - 3, wallY, 3, TILE);                // 左门框
  c.fillRect(doorX + TILE, wallY, 3, TILE);             // 右门框
  c.fillStyle = '#4a3527';
  c.fillRect(doorX - 3, wallY - 2, TILE + 6, 1);

  // 门槛：一小条浅色石阶，表示「从这里出去」
  c.fillStyle = '#8a7a68';
  c.fillRect(doorX + 1, wallY + TILE - 5, TILE - 2, 5);
  c.fillStyle = 'rgba(255,240,210,.22)';
  c.fillRect(doorX + 1, wallY + TILE - 5, TILE - 2, 1);

  // 门板：下墙画在门格同一行，会把先前 drawTile 画的门盖住，所以这里补画一次，
  // 让它叠在墙上（门是嵌在墙里的，必须在上层）
  c.fillStyle = '#3d2f24';
  c.fillRect(doorX, wallY, TILE, TILE);
  c.fillStyle = '#7a5334';
  c.fillRect(doorX + 4, wallY + 2, TILE - 8, TILE - 2);
  c.fillStyle = '#9b7350';
  c.fillRect(doorX + 7, wallY + 5, TILE - 14, TILE - 8);
  c.fillStyle = '#e8c86a';
  c.fillRect(doorX + TILE - 16, wallY + TILE / 2, 4, 4);
}

/** 室内的窗户天光：颜色随时间和天气变 */
function drawIndoorWindowLight(c: Ctx, scene: string, time: number, weather: Weather) {
  const wins = windowRects(scene);
  if (wins.length === 0) return;

  let tint: string;
  let alpha: number;
  if (weather === 'rain') { tint = '#8fa6b8'; alpha = 0.72; }
  else if (weather === 'snow') { tint = '#cfdce8'; alpha = 0.78; }
  else if (time < 420) { tint = '#5a6a8a'; alpha = 0.72; }        // 黎明前
  else if (time < 540) { tint = '#ffd9a0'; alpha = 0.80; }        // 清晨
  else if (time < 1020) { tint = '#fff4d0'; alpha = 0.86; }       // 白天
  else if (time < 1140) { tint = '#ffb87a'; alpha = 0.82; }       // 傍晚
  else { tint = '#2a3a5a'; alpha = 0.80; }                         // 夜

  for (const w of wins) {
    c.globalAlpha = alpha;
    c.fillStyle = tint;
    c.fillRect(w.x, w.y, w.w, w.h);
    c.globalAlpha = 1;
    // 斜向反光
    c.fillStyle = 'rgba(255,255,255,.16)';
    c.beginPath();
    c.moveTo(w.x + 4, w.y + w.h);
    c.lineTo(w.x + w.w * 0.55, w.y);
    c.lineTo(w.x + w.w * 0.78, w.y);
    c.lineTo(w.x + w.w * 0.3, w.y + w.h);
    c.closePath();
    c.fill();
  }
}

function drawIndoorLighting(c: Ctx, scene: string) {
  const r = ROOMS[scene as 'house' | 'coop' | 'barn'];
  if (!r) return;
  const rx = (r.x0 + r.x1 + 1) / 2 * TILE;
  const ry = (r.y0 + r.y1 + 1) / 2 * TILE;
  const g = c.createRadialGradient(rx, ry, 40, rx, ry, 280);
  g.addColorStop(0, 'rgba(255,225,160,.14)');
  g.addColorStop(1, 'rgba(255,225,160,0)');
  c.fillStyle = g;
  c.fillRect(r.x0 * TILE, r.y0 * TILE, (r.x1 - r.x0 + 1) * TILE, (r.y1 - r.y0 + 1) * TILE);
}

function drawFurniture(c: Ctx, scene: string) {
  // 地毯是**地面装饰**，必须先画——否则会盖住放在它上面的桌子
  const ordered = FURNITURE
    .filter((f) => f.scene === scene)
    .sort((a, b) => (a.kind === 'rug' ? 0 : 1) - (b.kind === 'rug' ? 0 : 1));

  for (const f of ordered) {
    const x = f.tx * TILE, y = f.ty * TILE;
    const w = f.w * TILE, h = f.h * TILE;

    switch (f.kind) {
      case 'rug': {
        c.fillStyle = 'rgba(160,80,70,.25)';
        c.fillRect(x + 2, y + 2, w - 4, h - 4);
        c.fillStyle = 'rgba(200,120,100,.22)';
        c.fillRect(x + 8, y + 8, w - 16, h - 16);
        c.strokeStyle = 'rgba(180,100,85,.35)';
        c.lineWidth = 2;
        c.strokeRect(x + 4, y + 4, w - 8, h - 8);
        break;
      }
      case 'bed': {
        // 床架
        c.fillStyle = '#6b4a2e';
        c.fillRect(x + 2, y + 2, w - 4, h - 4);
        c.fillStyle = '#8a6340';
        c.fillRect(x + 4, y + 4, w - 8, h - 8);
        // 床垫
        c.fillStyle = '#f2ece0';
        c.fillRect(x + 7, y + 8, w - 14, h - 14);
        c.fillStyle = '#fffdf7';
        c.fillRect(x + 7, y + 8, w - 14, 5);
        // 枕头
        c.fillStyle = '#e8eef5';
        c.fillRect(x + 10, y + 10, w - 20, 14);
        c.fillStyle = '#cfdae5';
        c.fillRect(x + 10, y + 20, w - 20, 3);
        // 被子
        c.fillStyle = '#8fb8d8';
        c.fillRect(x + 7, y + 28, w - 14, h - 36);
        c.fillStyle = '#a8cbe6';
        c.fillRect(x + 7, y + 28, w - 14, 4);
        // 被角
        c.fillStyle = '#7aa5c6';
        c.fillRect(x + 7, y + 28, 3, h - 36);
        break;
      }
      case 'shelf': {
        c.fillStyle = '#5a3c22';
        c.fillRect(x + 2, y + 4, w - 4, h - 8);
        c.fillStyle = '#8a6340';
        c.fillRect(x + 5, y + 7, w - 10, h - 14);
        // 书脊
        const cols = ['#c9563f', '#4a8fbe', '#6fae4e', '#e2a13c', '#b06a8f'];
        for (let i = 0; i < 6; i++) {
          c.fillStyle = cols[i % cols.length];
          c.fillRect(x + 8 + i * 7, y + 10, 5, h - 22);
        }
        c.fillStyle = 'rgba(0,0,0,.18)';
        c.fillRect(x + 5, y + h - 8, w - 10, 3);
        break;
      }
      case 'table': {
        c.fillStyle = '#6b4a2e';
        c.fillRect(x + 4, y + 6, w - 8, h - 14);
        c.fillStyle = '#a97c4f';
        c.fillRect(x + 6, y + 8, w - 12, h - 20);
        c.fillStyle = '#c1966a';
        c.fillRect(x + 6, y + 8, w - 12, 3);
        // 桌腿
        c.fillStyle = '#5a3c22';
        c.fillRect(x + 8, y + h - 10, 5, 8);
        c.fillRect(x + w - 13, y + h - 10, 5, 8);
        break;
      }
      case 'nest': {
        c.fillStyle = '#8a6a3e';
        c.fillRect(x + 4, y + 8, w - 8, h - 10);
        c.fillStyle = '#a8844e';
        c.fillRect(x + 6, y + 10, w - 12, h - 14);
        // 草垫
        c.fillStyle = '#c9a95e';
        for (let i = 0; i < 7; i++) {
          c.fillRect(x + 8 + i * 18, y + 14 + (i % 2) * 4, 14, 3);
        }
        // 蛋
        c.fillStyle = '#f7f2e8';
        c.beginPath(); c.ellipse(x + w / 2 - 20, y + 20, 5, 6, 0, 0, Math.PI * 2); c.fill();
        c.beginPath(); c.ellipse(x + w / 2 + 18, y + 22, 5, 6, 0, 0, Math.PI * 2); c.fill();
        break;
      }
      case 'trough': {
        c.fillStyle = '#6b4a2e';
        c.fillRect(x + 2, y + 6, w - 4, h - 6);
        c.fillStyle = '#a97c4f';
        c.fillRect(x + 4, y + 8, w - 8, h - 12);
        // 槽内饲料
        c.fillStyle = '#c9a95e';
        c.fillRect(x + 7, y + 11, w - 14, h - 20);
        c.fillStyle = '#dcc07a';
        for (let i = 0; i < Math.floor(w / 20); i++) {
          c.fillRect(x + 9 + i * 20, y + 13, 8, 3);
        }
        break;
      }
      case 'hay': {
        c.fillStyle = '#a8843e';
        c.fillRect(x + 1, y + 4, w - 2, h - 6);
        c.fillStyle = '#c9a44e';
        c.fillRect(x + 3, y + 6, w - 6, h - 10);
        // 干草纹
        c.fillStyle = '#dcc06a';
        for (let i = 0; i < 5; i++) {
          c.fillRect(x + 5 + (i % 2) * 3, y + 8 + i * 8, w - 12, 2);
        }
        c.fillStyle = '#8a6a30';
        c.fillRect(x + 1, y + h - 6, w - 2, 4);
        break;
      }
      case 'chest': {
        // 旧木箱：带铜扣的深色木箱
        c.fillStyle = '#4a3018';
        c.fillRect(x + 2, y + 10, w - 4, h - 12);
        c.fillStyle = '#6b4a2e';
        c.fillRect(x + 4, y + 12, w - 8, h - 16);
        // 箱盖
        c.fillStyle = '#7d5738';
        c.fillRect(x + 3, y + 6, w - 6, 8);
        c.fillStyle = '#8f6544';
        c.fillRect(x + 3, y + 6, w - 6, 2);
        // 木纹
        c.fillStyle = '#5a3c22';
        c.fillRect(x + 4, y + 16, w - 8, 1);
        c.fillRect(x + 4, y + 22, w - 8, 1);
        // 铜扣
        c.fillStyle = '#c9a44e';
        c.fillRect(x + w / 2 - 4, y + 11, 8, 7);
        c.fillStyle = '#e8c86a';
        c.fillRect(x + w / 2 - 4, y + 11, 8, 2);
        c.fillStyle = '#8a6a2e';
        c.fillRect(x + w / 2 - 1, y + 14, 2, 3);
        break;
      }
      case 'counter': {
        // 长吧台：台面 + 前板 + 台面上的杯子
        c.fillStyle = '#5a3c22';
        c.fillRect(x + 2, y + 8, w - 4, h - 10);
        c.fillStyle = '#8a5f38';
        c.fillRect(x + 3, y + 9, w - 6, h - 12);
        // 台面
        c.fillStyle = '#c1966a';
        c.fillRect(x + 1, y + 6, w - 2, 5);
        c.fillStyle = '#d8b184';
        c.fillRect(x + 1, y + 6, w - 2, 2);
        // 前板木纹
        c.fillStyle = '#6b4a2e';
        for (let i = 0; i < Math.floor(w / 18); i++) {
          c.fillRect(x + 6 + i * 18, y + 13, 12, 1);
          c.fillRect(x + 6 + i * 18, y + 20, 12, 1);
        }
        // 杯子
        c.fillStyle = '#e8e2d0';
        c.fillRect(x + 10, y + 2, 6, 5);
        c.fillRect(x + 26, y + 2, 6, 5);
        c.fillStyle = '#c9a44e';
        c.fillRect(x + 10, y + 3, 6, 1);
        c.fillRect(x + 26, y + 3, 6, 1);
        break;
      }
      case 'barrel': {
        // 酒桶
        c.fillStyle = '#5a3c22';
        c.fillRect(x + 8, y + 8, 32, h - 10);
        c.fillStyle = '#8a5f38';
        c.fillRect(x + 10, y + 10, 28, h - 14);
        // 桶箍
        c.fillStyle = '#6b6b6b';
        c.fillRect(x + 8, y + 14, 32, 3);
        c.fillRect(x + 8, y + 26, 32, 3);
        c.fillStyle = '#9a9a9a';
        c.fillRect(x + 8, y + 14, 32, 1);
        c.fillRect(x + 8, y + 26, 32, 1);
        // 桶盖
        c.fillStyle = '#a97c4f';
        c.beginPath(); c.ellipse(x + 24, y + 9, 15, 5, 0, 0, Math.PI * 2); c.fill();
        break;
      }
      case 'forge': {
        // 铁匠炉：砖砌炉膛 + 火光
        c.fillStyle = '#4a3a34';
        c.fillRect(x + 2, y + 6, w - 4, h - 8);
        c.fillStyle = '#6b5548';
        c.fillRect(x + 4, y + 8, w - 8, h - 14);
        // 砖缝
        c.fillStyle = 'rgba(0,0,0,.2)';
        c.fillRect(x + 4, y + 16, w - 8, 1);
        c.fillRect(x + w / 2, y + 8, 1, 8);
        // 炉口火光
        c.fillStyle = '#2a1a14';
        c.fillRect(x + 14, y + 12, w - 28, h - 24);
        c.fillStyle = '#e8823a';
        c.fillRect(x + 17, y + 15, w - 34, h - 30);
        c.fillStyle = '#f5c04a';
        c.fillRect(x + 21, y + 18, w - 42, h - 36);
        break;
      }
      case 'anvil': {
        // 铁砧
        c.fillStyle = '#3d3a38';
        c.fillRect(x + 14, y + h - 12, 20, 10);
        c.fillStyle = '#4e4a47';
        c.fillRect(x + 8, y + 10, 32, 8);
        c.fillRect(x + 12, y + 18, 24, h - 22);
        c.fillStyle = '#6a6663';
        c.fillRect(x + 8, y + 10, 32, 2);
        break;
      }
      case 'blackboard': {
        // 黑板 + 粉笔字
        c.fillStyle = '#5a3c22';
        c.fillRect(x + 1, y + 6, w - 2, h - 8);
        c.fillStyle = '#3a4a42';
        c.fillRect(x + 4, y + 8, w - 8, h - 14);
        c.fillStyle = 'rgba(230,230,220,.55)';
        // 几行"字"
        for (let i = 0; i < 3; i++) {
          c.fillRect(x + 10, y + 14 + i * 8, w * 0.62 - i * 18, 2);
        }
        c.fillStyle = 'rgba(230,230,220,.35)';
        c.fillRect(x + 10, y + 38, w * 0.3, 2);
        break;
      }
      case 'stove': {
        // 灶台：砖砌灶身 + 铜锅 + 旺火 + 烟囱，要一眼能看出是"灶"
        const OUT = '#42301f';
        // 外形轮廓（硬边，外扩 1px）
        c.fillStyle = OUT;
        c.fillRect(x + 2, y + 12, w - 4, h - 14);
        // 砖砌灶身（红陶砖）
        c.fillStyle = '#8c5a3e';
        c.fillRect(x + 3, y + 13, w - 6, h - 15);
        // 砖缝（横竖交错）
        c.fillStyle = 'rgba(60,36,24,.35)';
        for (let by = y + 20; by < y + h - 4; by += 8) c.fillRect(x + 3, by, w - 6, 1);
        for (let bx = x + 12; bx < x + w - 4; bx += 14) c.fillRect(bx, y + 13, 1, h - 15);
        // 灶口（拱形，内里火光旺）
        c.fillStyle = '#2a1a12';
        c.fillRect(x + Math.round(w * 0.22), y + Math.round(h * 0.62), Math.round(w * 0.34), Math.round(h * 0.30));
        c.fillStyle = '#e8823a';
        c.fillRect(x + Math.round(w * 0.24), y + Math.round(h * 0.70), Math.round(w * 0.30), Math.round(h * 0.20));
        c.fillStyle = '#f5c04a';
        c.fillRect(x + Math.round(w * 0.28), y + Math.round(h * 0.76), Math.round(w * 0.22), Math.round(h * 0.12));
        c.fillStyle = '#fff2c0';
        c.fillRect(x + Math.round(w * 0.36), y + Math.round(h * 0.82), Math.round(w * 0.08), Math.round(h * 0.06));
        // 灶面（深色铁板）
        c.fillStyle = '#3d3a38';
        c.fillRect(x + 4, y + 10, w - 8, 8);
        c.fillStyle = '#4e4a47';
        c.fillRect(x + 4, y + 10, w - 8, 2);
        // 铜锅（锅沿 + 锅内汤）
        const potX = x + Math.round(w * 0.38);
        c.fillStyle = OUT;
        c.beginPath(); c.ellipse(potX, y + 10, 16, 7, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#a8763c';
        c.beginPath(); c.ellipse(potX, y + 9, 14, 6, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#c9a44e';
        c.beginPath(); c.ellipse(potX, y + 9, 11, 4.4, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#fff0c0';
        c.fillRect(potX - 3, y + 7, 2, 1);
        // 锅把手（两侧）
        c.fillStyle = '#6b4a2e';
        c.fillRect(potX - 22, y + 8, 6, 3);
        c.fillRect(potX + 16, y + 8, 6, 3);
        // 小烟囱（灶台后侧）
        c.fillStyle = OUT;
        c.fillRect(x + w - 20, y + 2, 10, 12);
        c.fillStyle = '#7d5a48';
        c.fillRect(x + w - 19, y + 3, 8, 10);
        c.fillStyle = '#3a2a22';
        c.fillRect(x + w - 18, y + 1, 6, 3);
        break;
      }
      case 'bench': {
        // 加工台：木质操作台 + 台面上的罐子与工具
        c.fillStyle = '#5a3c22';
        c.fillRect(x + 2, y + 8, w - 4, h - 10);
        c.fillStyle = '#a97c4f';
        c.fillRect(x + 4, y + 10, w - 8, h - 16);
        // 台面高光
        c.fillStyle = '#c1966a';
        c.fillRect(x + 4, y + 10, w - 8, 3);
        // 桌腿
        c.fillStyle = '#4a3018';
        c.fillRect(x + 6, y + h - 8, 4, 8);
        c.fillRect(x + w - 10, y + h - 8, 4, 8);
        // 罐子
        c.fillStyle = '#7a8a9a';
        c.fillRect(x + 10, y + 12, 9, 11);
        c.fillStyle = '#98a8b8';
        c.fillRect(x + 10, y + 12, 9, 2);
        c.fillStyle = '#c9a44e';
        c.fillRect(x + 9, y + 9, 11, 4);
        // 小桶
        c.fillStyle = '#8a6340';
        c.fillRect(x + 26, y + 14, 12, 9);
        c.fillStyle = '#b98d5c';
        c.fillRect(x + 26, y + 14, 12, 2);
        c.fillStyle = '#6b4a2e';
        c.fillRect(x + 26, y + 17, 12, 1);
        c.fillRect(x + 26, y + 20, 12, 1);
        break;
      }
    }

    // 家具底部统一加一条接触阴影
    c.fillStyle = 'rgba(40,30,20,.14)';
    c.fillRect(x + 2, y + h - 3, w - 4, 3);
  }
}


/**
 * 边界灌木带（T.HEDGE）：**先铺满，再叠质感**。
 *
 * 之前把每格画成一团灌木，团与团之间天然有起伏缝隙，看起来是"一丛丛"。
 * 这里改成两段式：
 *   1. 先用最深的叶色把整格**全部铺满**，连成一条带子 —— 物理上不可能有洞
 *   2. 再在上面叠三团带明暗的叶簇，只负责表面质感
 * 所以无论从哪个角度看，都是一道钻不过去的墙。
 */
function drawHedge(c: Ctx, x: number, y: number, seed: number) {
  const base = y + TILE - 6;
  const R = 24;

  // ① 实底：整格铺满；上沿做成一串小凸起，避免一刀切
  const topEdge = base - (30 + hash(seed, 3) * 12);
  c.fillStyle = pal.foliage[0];
  c.beginPath();
  c.moveTo(x - 2, base + 2);
  const steps = 5;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = x - 2 + t * (TILE + 4);
    const bump = Math.sin(t * Math.PI * 3.3 + hash(seed, 7) * 6) * 3.2;
    c.lineTo(px, topEdge - bump + hash(seed + i * 13, i * 7) * 4);
  }
  c.lineTo(x + TILE + 2, base + 2);
  c.closePath();
  c.fill();

  // ② 质感：三团带明暗的叶簇
  const draw = (dx: number, dy: number, r: number, s: number) => {
    pixelCanopy(
      c, x + TILE / 2 + dx, base - dy, r, s,
      pal.foliageLine, pal.foliage[0], pal.foliage[1], pal.foliage[2]
    );
  };
  draw(-13, 12, R * 0.8, seed + 37);
  draw(13, 10, R * 0.78, seed + 79);
  draw(0, 24 + hash(seed, 11) * 6, R * 0.86, seed + 113);

  // ③ 底部暗带：把根部和地面接住
  c.fillStyle = 'rgba(24,38,18,.3)';
  c.fillRect(x - 2, base - 3, TILE + 4, 5);

  // ④ 零星浆果
  if (hash(seed, 23) > 0.5) {
    const bx = x + 10 + hash(seed, 29) * 28;
    const by = base - 16 - hash(seed, 31) * 10;
    c.fillStyle = '#b8495f';
    c.beginPath(); c.arc(bx, by, 1.7, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255,220,220,.5)';
    c.fillRect(bx - 0.5, by - 1.5, 1, 1);
  }
}
/**
 * 地图边界与树篱：一道**茂密到看得出走不过去**的灌木墙。
 *
 * 关键是"咬合"：每格画的不止一团，而是
 *   贴地三层（左 / 中 / 右，各自半径都超过半格）→ 相邻格子必然重叠、不留缝
 *   中层两团 → 把高度堆起来
 *   顶层一团（高度按哈希起伏）→ 天际线不是一条直线
 * 最后在底部压一条暗带，把地面封死，视觉上"钻不过去"。
 */
/* ---------------- 地图装饰道具（像素风，硬边，不缩放） ---------------- */

/** 野花丛：三五株彩色小花 + 绿叶（草场采集点） */
function drawWildflower(c: Ctx, x: number, y: number, tx: number, ty: number): void {
  const OUT = '#42301f';
  const cx = Math.round(x + TILE / 2), cy = Math.round(y + TILE * 0.62);
  // 叶丛
  c.fillStyle = '#4a8a3e';
  c.fillRect(cx - 10, cy, 20, 6);
  c.fillStyle = '#5fa04c';
  c.fillRect(cx - 8, cy - 3, 16, 4);
  // 花（五瓣小圆点，交替配色）
  const cols = ['#f2d45c', '#e86a9a', '#fffdf7', '#e88f6a'];
  for (let i = 0; i < 4; i++) {
    const hx = cx - 8 + i * 5 + Math.floor(hash(tx + i, ty) * 3);
    const hy = cy - 8 - Math.floor(hash(tx, ty + i) * 6);
    c.fillStyle = OUT;
    c.fillRect(hx - 1, hy - 1, 4, 4);
    c.fillStyle = cols[i % cols.length];
    c.fillRect(hx, hy, 2, 2);
    c.fillStyle = '#5fa04c';
    c.fillRect(hx + 1, hy + 2, 1, 3);
  }
}

/** 蘑菇：一簇小蘑菇（伞盖 + 白茎 + 白点） */
function drawMushroom(c: Ctx, x: number, y: number, tx: number, ty: number): void {
  void tx; void ty;
  const OUT = '#42301f';
  const cx = Math.round(x + TILE / 2), cy = Math.round(y + TILE * 0.72);
  // 草底
  c.fillStyle = '#5fa04c';
  c.fillRect(cx - 11, cy + 4, 22, 4);
  // 三朵蘑菇（大小不一）
  const shrooms = [[-7, 0, 5], [2, -3, 6], [9, 2, 4]];
  for (const [dx, dy, r] of shrooms) {
    const px = cx + dx, py = cy + dy;
    // 白茎
    c.fillStyle = OUT;
    c.fillRect(px - Math.round(r * 0.35) - 1, py - 2, Math.round(r * 0.7) + 2, Math.round(r) + 3);
    c.fillStyle = '#efe6d2';
    c.fillRect(px - Math.round(r * 0.35), py - 1, Math.round(r * 0.7), Math.round(r) + 2);
    // 伞盖（红褐 + 白点）
    c.fillStyle = OUT;
    c.fillRect(px - r - 1, py - r - 2, r * 2 + 2, r + 1);
    c.fillStyle = '#b5493a';
    c.fillRect(px - r, py - r - 1, r * 2, r - 1);
    c.fillStyle = '#d9756a';
    c.fillRect(px - r, py - r - 1, r * 2, 1);
    c.fillStyle = '#fff6e8';
    c.fillRect(px - Math.round(r * 0.5), py - r, 1, 1);
    c.fillRect(px + Math.round(r * 0.2), py - r + 1, 1, 1);
  }
}

/** 大岩石：灰岩块 + 高光 + 阴影 */
function drawBoulder(c: Ctx, x: number, y: number, tx: number, ty: number): void {
  const OUT = '#42301f';
  const cx = Math.round(x + TILE / 2), cy = Math.round(y + TILE * 0.68);
  c.fillStyle = 'rgba(48,36,24,.20)';
  c.fillRect(cx - 14, cy + 8, 28, 5);
  // 主体（多边形近似：多层硬边矩形）
  c.fillStyle = OUT;
  c.fillRect(cx - 14, cy - 4, 28, 14);
  c.fillRect(cx - 11, cy - 9, 22, 5);
  c.fillRect(cx - 7, cy - 12, 14, 4);
  c.fillStyle = '#8b7f6b';
  c.fillRect(cx - 13, cy - 3, 26, 12);
  c.fillRect(cx - 10, cy - 8, 20, 5);
  c.fillRect(cx - 6, cy - 11, 12, 4);
  // 高光（左上）
  c.fillStyle = '#a39680';
  c.fillRect(cx - 10, cy - 8, 8, 2);
  c.fillRect(cx - 12, cy - 3, 6, 3);
  // 暗部（右下）
  c.fillStyle = '#6b6052';
  c.fillRect(cx + 2, cy + 2, 11, 7);
  c.fillRect(cx + 4, cy - 6, 6, 3);
  // 裂纹
  c.fillStyle = OUT;
  c.fillRect(cx - 2, cy - 9, 1, 6);
  c.fillRect(cx + 3, cy - 2, 5, 1);
  void tx; void ty;
}

/** 木栅栏：立柱 + 横梁，按四邻是否也是栅栏决定连接方向，能连成围栏 *//** 木栅栏：立柱 + 横梁，按四邻是否也是栅栏决定连接方向，能连成围栏 */
function drawFence(c: Ctx, x: number, y: number, tx: number, ty: number): void {
  const OUT = '#42301f';
  const scene = getScene();
  const isFence = (dx: number, dy: number) => charAt(scene, tx + dx, ty + dy) === '+';
  const L = isFence(-1, 0), R = isFence(1, 0), U = isFence(0, -1), D = isFence(0, 1);
  const cx = Math.round(x + TILE / 2);
  const cy = Math.round(y + TILE / 2);

  // 影子
  c.fillStyle = 'rgba(48,36,24,.16)';
  c.fillRect(x + 3, y + TILE - 5, TILE - 6, 3);

  // ── 横向连接：两道横梁（上下各一），从本格边到另一边 ──
  if (L || R) {
    const bx0 = L ? x : cx - 3;
    const bx1 = R ? x + TILE : cx + 3;
    for (const by of [y + 12, y + 26]) {
      c.fillStyle = OUT;
      c.fillRect(bx0, by - 1, bx1 - bx0, 6);
      c.fillStyle = '#8a5a30';
      c.fillRect(bx0, by, bx1 - bx0, 4);
      c.fillStyle = '#a9743f';
      c.fillRect(bx0, by, bx1 - bx0, 1);
    }
  }

  // ── 纵向连接：中间一道竖梁（栅栏是"一柱一梁"的竖排观感）──
  if (U || D) {
    const by0 = U ? y : cy - 3;
    const by1 = D ? y + TILE : cy + 3;
    c.fillStyle = OUT;
    c.fillRect(cx - 4, by0, 8, by1 - by0);
    c.fillStyle = '#8a5a30';
    c.fillRect(cx - 3, by0, 6, by1 - by0);
    c.fillStyle = '#a9743f';
    c.fillRect(cx - 3, by0, 2, by1 - by0);
  }

  // ── 立柱（压在所有横梁之上，形成"木桩串起横梁"的正确观感）──
  c.fillStyle = OUT;
  c.fillRect(cx - 5, y + 5, 11, TILE - 8);
  c.fillStyle = '#8a5a30';
  c.fillRect(cx - 4, y + 6, 9, TILE - 10);
  c.fillStyle = '#b07a44';
  c.fillRect(cx - 4, y + 6, 2, TILE - 10);
  // 柱顶斜切（封头）
  c.fillStyle = OUT;
  c.fillRect(cx - 5, y + 4, 11, 3);
  c.fillStyle = '#c9955a';
  c.fillRect(cx - 4, y + 4, 9, 1);
  // 钉眼
  c.fillStyle = OUT;
  c.fillRect(cx - 1, y + 13, 1, 1);
  c.fillRect(cx - 1, y + 27, 1, 1);
}

/** 路灯：石座 + 木杆 + 灯罩 + 暖光 */
function drawLamp(c: Ctx, x: number, y: number): void {
  const OUT = '#42301f';
  const cx = x + TILE / 2;
  // 影子
  c.fillStyle = 'rgba(48,36,24,.20)';
  c.fillRect(cx - 7, y + TILE - 5, 14, 4);
  // 石座
  c.fillStyle = OUT;
  c.fillRect(cx - 5, y + TILE - 11, 10, 8);
  c.fillStyle = '#9a9488';
  c.fillRect(cx - 4, y + TILE - 10, 8, 6);
  c.fillStyle = '#b5afa2';
  c.fillRect(cx - 4, y + TILE - 10, 8, 1);
  // 木杆
  c.fillStyle = OUT;
  c.fillRect(cx - 2, y + 10, 4, TILE - 20);
  c.fillStyle = '#7a5334';
  c.fillRect(cx - 1, y + 11, 2, TILE - 22);
  // 灯罩
  c.fillStyle = OUT;
  c.fillRect(cx - 7, y + 3, 14, 11);
  c.fillStyle = '#3a2a1c';
  c.fillRect(cx - 6, y + 4, 12, 9);
  // 灯芯（暖光）
  c.fillStyle = '#f0c66a';
  c.fillRect(cx - 4, y + 6, 8, 5);
  c.fillStyle = '#fff2c0';
  c.fillRect(cx - 2, y + 7, 4, 3);
}

/** 信箱：木柱 + 箱体 + 红标志 */
function drawMailbox(c: Ctx, x: number, y: number): void {
  const OUT = '#42301f';
  const cx = x + TILE / 2;
  c.fillStyle = 'rgba(48,36,24,.18)';
  c.fillRect(cx - 5, y + TILE - 5, 10, 3);
  // 立柱
  c.fillStyle = OUT;
  c.fillRect(cx - 2, y + TILE - 22, 4, 20);
  c.fillStyle = '#8a5a30';
  c.fillRect(cx - 1, y + TILE - 21, 2, 18);
  // 箱体
  c.fillStyle = OUT;
  c.fillRect(cx - 9, y + 12, 18, 13);
  c.fillStyle = '#4a7ab8';
  c.fillRect(cx - 8, y + 13, 16, 11);
  c.fillStyle = '#6a9ad8';
  c.fillRect(cx - 8, y + 13, 16, 2);
  // 投信口
  c.fillStyle = OUT;
  c.fillRect(cx - 5, y + 17, 10, 2);
  // 小红旗
  c.fillStyle = '#c94a3a';
  c.fillRect(cx + 8, y + 9, 2, 7);
  c.fillRect(cx + 10, y + 9, 5, 4);
}

/** 出货箱：木箱 + 铜边 + 投入口 */
function drawShippingBin(c: Ctx, x: number, y: number): void {
  const OUT = '#42301f';
  c.fillStyle = 'rgba(48,36,24,.22)';
  c.fillRect(x + 3, y + TILE - 6, TILE - 6, 5);
  // 箱体
  c.fillStyle = OUT;
  c.fillRect(x + 3, y + 9, TILE - 6, TILE - 13);
  c.fillStyle = '#a9743f';
  c.fillRect(x + 4, y + 10, TILE - 8, TILE - 15);
  // 顶面
  c.fillStyle = '#c9955a';
  c.fillRect(x + 4, y + 10, TILE - 8, 7);
  // 木板缝
  c.fillStyle = '#8b5c30';
  c.fillRect(x + 4, y + 20, TILE - 8, 2);
  c.fillRect(x + 4, y + 28, TILE - 8, 2);
  // 投入口
  c.fillStyle = OUT;
  c.fillRect(x + 9, y + 12, TILE - 18, 4);
  c.fillStyle = '#3a2a1c';
  c.fillRect(x + 10, y + 13, TILE - 20, 2);
  // 铜角
  c.fillStyle = '#d8a84a';
  c.fillRect(x + 4, y + 10, 3, 3);
  c.fillRect(x + TILE - 7, y + 10, 3, 3);
  c.fillRect(x + 4, y + TILE - 8, 3, 3);
  c.fillRect(x + TILE - 7, y + TILE - 8, 3, 3);
}

/** 井：石砌井圈 + 水面 + 木架 */
function drawWellTile(c: Ctx, x: number, y: number): void {
  const OUT = '#42301f';
  const cx = x + TILE / 2;
  c.fillStyle = 'rgba(48,36,24,.20)';
  c.fillRect(cx - 14, y + TILE - 6, 28, 5);
  // 井圈
  c.fillStyle = OUT;
  c.fillRect(cx - 13, y + 10, 26, TILE - 14);
  c.fillStyle = '#9a9488';
  c.fillRect(cx - 12, y + 11, 24, TILE - 16);
  // 石块横缝
  c.fillStyle = '#7a7468';
  c.fillRect(cx - 12, y + 17, 24, 1);
  c.fillRect(cx - 12, y + 24, 24, 1);
  c.fillRect(cx - 12, y + 30, 24, 1);
  // 井口（深色 + 水面微光）
  c.fillStyle = '#1a1614';
  c.fillRect(cx - 8, y + 13, 16, 9);
  c.fillStyle = '#4a93b8';
  c.fillRect(cx - 6, y + 16, 12, 4);
  c.fillStyle = '#78b8d8';
  c.fillRect(cx - 4, y + 17, 5, 1);
  // 木架
  c.fillStyle = OUT;
  c.fillRect(cx - 11, y + 2, 2, 10);
  c.fillRect(cx + 9, y + 2, 2, 10);
  c.fillRect(cx - 12, y + 1, 24, 2);
  c.fillStyle = '#7a5334';
  c.fillRect(cx - 11, y + 2, 1, 8);
  c.fillRect(cx + 9, y + 2, 1, 8);
}

/** 水槽：石沿 + 水面 */
function drawWaterTrough(c: Ctx, x: number, y: number): void {
  const OUT = '#42301f';
  c.fillStyle = 'rgba(48,36,24,.20)';
  c.fillRect(x + 2, y + TILE - 5, TILE - 4, 4);
  c.fillStyle = OUT;
  c.fillRect(x + 2, y + 14, TILE - 4, 18);
  c.fillStyle = '#9a9488';
  c.fillRect(x + 3, y + 15, TILE - 6, 16);
  c.fillStyle = '#4a93b8';
  c.fillRect(x + 5, y + 18, TILE - 10, 10);
  c.fillStyle = '#78b8d8';
  c.fillRect(x + 7, y + 20, 8, 2);
}

/** 花坛：木框 + 花 */
function drawFlowerBed(c: Ctx, x: number, y: number, tx: number, ty: number): void {
  const OUT = '#42301f';
  c.fillStyle = OUT;
  c.fillRect(x + 2, y + 10, TILE - 4, TILE - 12);
  c.fillStyle = '#7a5334';
  c.fillRect(x + 3, y + 11, TILE - 6, TILE - 14);
  c.fillStyle = '#5a3c22';
  c.fillRect(x + 5, y + 14, TILE - 10, TILE - 18);
  const cols = ['#f2d45c', '#e86a9a', '#fffdf7', '#e8933a'];
  for (let i = 0; i < 5; i++) {
    const px = x + 7 + Math.floor(hash(tx * 13 + i, ty * 7) * (TILE - 16));
    const py = y + 17 + Math.floor(hash(tx + i * 3, ty * 11 + i) * (TILE - 24));
    c.fillStyle = cols[Math.floor(hash(i, tx + ty) * cols.length)];
    c.fillRect(px, py, 3, 3);
    c.fillStyle = '#5a9a48';
    c.fillRect(px + 1, py + 3, 1, 3);
  }
}

/** 公告板：木柱 + 板面 + 纸条 */
function drawNoticeBoard(c: Ctx, x: number, y: number): void {
  const OUT = '#42301f';
  const cx = x + TILE / 2;
  c.fillStyle = 'rgba(48,36,24,.18)';
  c.fillRect(cx - 10, y + TILE - 5, 20, 4);
  c.fillStyle = OUT;
  c.fillRect(cx - 9, y + 12, 2, TILE - 16);
  c.fillRect(cx + 7, y + 12, 2, TILE - 16);
  c.fillRect(cx - 13, y + 6, 26, 22);
  c.fillStyle = '#8a5a30';
  c.fillRect(cx - 12, y + 7, 24, 20);
  c.fillStyle = '#d8c49a';
  c.fillRect(cx - 10, y + 9, 20, 16);
  c.fillStyle = '#fffdf7';
  c.fillRect(cx - 8, y + 11, 7, 5);
  c.fillRect(cx + 1, y + 12, 7, 6);
  c.fillRect(cx - 6, y + 18, 8, 4);
  c.fillStyle = '#7a5334';
  c.fillRect(cx - 10, y + 9, 20, 1);
}

/** 草料架：木框 + 干草 */
function drawHayRack(c: Ctx, x: number, y: number): void {
  const OUT = '#42301f';
  c.fillStyle = 'rgba(48,36,24,.18)';
  c.fillRect(x + 3, y + TILE - 5, TILE - 6, 4);
  c.fillStyle = OUT;
  c.fillRect(x + 3, y + 10, TILE - 6, TILE - 14);
  c.fillStyle = '#8a6a3a';
  c.fillRect(x + 4, y + 11, TILE - 8, TILE - 16);
  // 干草
  c.fillStyle = '#e0c070';
  for (let i = 0; i < 12; i++) {
    const px = x + 6 + Math.floor(hash(i * 7, 3) * (TILE - 14));
    const py = y + 14 + Math.floor(hash(3, i * 5) * (TILE - 24));
    c.fillRect(px, py, 5, 2);
  }
  c.fillStyle = OUT;
  c.fillRect(x + 4, y + 20, TILE - 8, 1);
  c.fillRect(x + 4, y + 27, TILE - 8, 1);
}

function drawThicket(c: Ctx, cx: number, baseY: number, seed: number, scale: number) {
  const R = 23 * scale;
  const draw = (x: number, yOff: number, r: number, s: number) => {
    pixelCanopy(
      c, x, baseY - yOff * scale, r * scale, s,
      pal.foliageLine, pal.foliage[0], pal.foliage[1], pal.foliage[2]
    );
  };

  // 贴地层：往左右各铺一格，保证和邻居叠上
  draw(cx - 16 * scale, 9, R * 0.86, seed + 37);
  draw(cx, 11, R * 0.94, seed + 71);
  draw(cx + 16 * scale, 9, R * 0.86, seed + 113);

  // 中层：两团，高度错开
  draw(cx - 9 * scale, 20 + hash(seed, 5) * 3, R * 0.76, seed + 151);
  draw(cx + 10 * scale, 18 + hash(seed, 9) * 3, R * 0.72, seed + 193);

  // 顶层：一团，高度按格子抖出天际线
  draw(cx + (hash(seed, 11) - 0.5) * 12, 31 + hash(seed, 13) * 10, R * 0.56, seed + 229);

  // 底部暗带：把地面封住，看起来"没有缝可以钻"
  c.fillStyle = 'rgba(26,42,20,.26)';
  c.fillRect(cx - 26, baseY - 4, 52, 5);
  c.fillStyle = 'rgba(18,30,14,.18)';
  c.fillRect(cx - 26, baseY - 1, 52, 3);

  // 几根探出的细枝，破掉"一堵墙"的呆板
  c.strokeStyle = shift(pal.trunk, -14);
  c.lineWidth = 1.5;
  const tw = (hash(seed, 17) - 0.5) * 14;
  c.beginPath();
  c.moveTo(cx + tw, baseY - 12 * scale);
  c.lineTo(cx + tw - 9, baseY - 26 * scale);
  c.moveTo(cx - tw * 0.7, baseY - 18 * scale);
  c.lineTo(cx - tw * 0.7 + 8, baseY - 32 * scale);
  c.stroke();

  // 零星浆果：只长在部分格子上，做出疏密
  if (hash(seed, 23) > 0.55) {
    const bx = cx + (hash(seed, 29) - 0.5) * 22;
    const by = baseY - (13 + hash(seed, 31) * 10) * scale;
    c.fillStyle = '#b8495f';
    c.beginPath(); c.arc(bx, by, 1.7, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(bx + 4, by + 3, 1.4, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255,220,220,.55)';
    c.fillRect(bx - 0.5, by - 1.5, 1, 1);
  }
}

/**
 * 玩家的小屋。
 *
 * 和镇上建筑共用同一套形制，只是大一号：
 *   青瓦坡顶（正脊 + 两端起翘 + 瓦当）／白灰墙（隅石 + 檐下影 + 墙脚返潮）
 *   ／石砌台基／木格窗（暖光）／内凹木门（门簪 + 铜门环）
 * 这样玩家家看起来就是"这个镇子里的房子"，而不是另立一套。
 */
function drawHouse(c: Ctx) {
  const x0 = 3 * TILE, y0 = 2 * TILE;
  const w = 5 * TILE, h = 4 * TILE;          // 240 × 192

  const tile = '#727a82';                     // 青瓦
  const ridge = '#4a5157';
  const mat = TOWN_MATERIAL.plaster;

  c.fillStyle = 'rgba(48,36,24,.22)';
  c.beginPath(); c.ellipse(x0 + w / 2, y0 + h - 3, w * 0.54, 12, 0, 0, Math.PI * 2); c.fill();

  const wallTop = y0 + Math.round(h * 0.52);  // 屋顶与墙的分界
  const plinthH = 15;
  const wallBot = y0 + h - plinthH;
  const wallL = x0 + 7;
  const wallR = x0 + w - 7;

  // 侧墙（表现进深）
  c.fillStyle = shift(mat.dark, -22);
  c.fillRect(x0 + 2, wallTop, 6, wallBot - wallTop + plinthH);
  c.fillRect(x0 + w - 8, wallTop, 6, wallBot - wallTop + plinthH);

  // 主墙
  c.fillStyle = mat.base;
  c.fillRect(wallL, wallTop, wallR - wallL, wallBot - wallTop + plinthH);

  // 风化：檐下阴影 → 干净 → 墙脚返潮
  const vg = c.createLinearGradient(0, wallTop, 0, wallBot + plinthH);
  vg.addColorStop(0, 'rgba(86,66,46,.28)');
  vg.addColorStop(0.22, 'rgba(86,66,46,.05)');
  vg.addColorStop(0.68, 'rgba(86,66,46,0)');
  vg.addColorStop(1, 'rgba(66,52,38,.22)');
  c.fillStyle = vg;
  c.fillRect(wallL, wallTop, wallR - wallL, wallBot - wallTop + plinthH);

  // 竖向水痕
  for (let i = 0; i < 5; i++) {
    const sx = wallL + 12 + hash(i * 13, 7) * (wallR - wallL - 24);
    c.fillStyle = 'rgba(80,64,46,.07)';
    c.fillRect(Math.round(sx), wallTop + 8, 2, 12 + hash(7, i * 5) * 24);
  }

  // 墙角隅石
  c.fillStyle = 'rgba(90,78,62,.30)';
  c.fillRect(wallL, wallTop, 4, wallBot - wallTop + plinthH);
  c.fillRect(wallR - 4, wallTop, 4, wallBot - wallTop + plinthH);
  c.fillStyle = 'rgba(255,250,235,.16)';
  c.fillRect(wallL, wallTop, 1, wallBot - wallTop + plinthH);
  c.fillRect(wallR - 1, wallTop, 1, wallBot - wallTop + plinthH);

  // ── 台基（门洞处断开，改门前石阶）──
  const doorW = 30, doorH = 36;
  const doorX = Math.round(x0 + w / 2 - doorW / 2);
  const doorY = wallBot - doorH + 6;

  stonePlinth(c, x0 + 4, wallBot, doorX - 8 - (x0 + 4), plinthH);
  stonePlinth(c, doorX + doorW + 8, wallBot, (x0 + w - 4) - (doorX + doorW + 8), plinthH);
  c.fillStyle = '#b3ab9c';
  c.fillRect(doorX - 6, y0 + h - 8, doorW + 12, 8);
  c.fillStyle = '#cfc7b6';
  c.fillRect(doorX - 6, y0 + h - 8, doorW + 12, 2);
  c.fillStyle = 'rgba(40,28,16,.28)';
  c.fillRect(doorX - 6, y0 + h - 1, doorW + 12, 3);

  // ── 青瓦坡顶 ──
  drawTileRoof(c, x0 - 9, x0 + w + 9, y0 - 12, wallTop, false, tile, ridge);
  c.fillStyle = 'rgba(40,30,20,.30)';
  c.fillRect(x0 - 9, wallTop, w + 18, 7);

  // 砖砌烟囱（压在屋脊右侧）
  const chX = x0 + w - 56;
  c.fillStyle = '#7d5a48';
  c.fillRect(chX, y0 - 28, 16, 30);
  c.fillStyle = '#9a7260';
  c.fillRect(chX, y0 - 28, 16, 3);
  c.fillStyle = 'rgba(0,0,0,.20)';
  c.fillRect(chX + 3, y0 - 20, 10, 1);
  c.fillRect(chX + 3, y0 - 14, 10, 1);
  c.fillStyle = '#5a3f32';
  c.fillRect(chX + 2, y0 - 26, 12, 2);

  // ── 木格窗（和镇上同一套：暖光 + 木棂 + 窗楣 + 窗台）──
  const winW = 26, winH = 22;
  const winY = wallTop + 13;
  const winLX = x0 + 28;
  const winRX = x0 + w - 28 - winW;
  drawPeriodWindow(c, winLX, winY, winW, winH);
  drawPeriodWindow(c, winRX, winY, winW, winH);

  // 窗下花箱
  for (const wx of [winLX, winRX]) {
    c.fillStyle = '#7a5334';
    c.fillRect(wx - 2, winY + winH + 8, winW + 4, 9);
    c.fillStyle = '#9b7350';
    c.fillRect(wx - 2, winY + winH + 8, winW + 4, 2);
    for (let i = 0; i < 4; i++) {
      const bx = wx + 3 + i * 7;
      c.fillStyle = i % 2 ? '#4a8a4a' : '#5a9a52';
      c.beginPath(); c.arc(bx, winY + winH + 7, 3, 0, Math.PI * 2); c.fill();
      c.fillStyle = i % 3 ? '#e86a9a' : '#f2d45c';
      c.beginPath(); c.arc(bx + 1, winY + winH + 5.5, 1.7, 0, Math.PI * 2); c.fill();
    }
  }

  // ── 内凹木门（门簪 + 铜门环，和镇上同一套）──
  drawPeriodDoor(c, doorX, doorY, doorW, doorH, 'down');

  // 门边挂灯
  c.fillStyle = '#3a2a1c';
  c.fillRect(doorX + doorW + 11, doorY + 6, 3, 10);
  c.fillStyle = '#c9563f';
  c.beginPath(); c.ellipse(doorX + doorW + 12.5, doorY + 20, 5.5, 7, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = 'rgba(255,226,150,.75)';
  c.beginPath(); c.ellipse(doorX + doorW + 12.5, doorY + 19, 2.8, 4, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#8a3a2e';
  c.fillRect(doorX + doorW + 7, doorY + 12, 11, 2);
  c.fillRect(doorX + doorW + 7, doorY + 27, 11, 2);
}

/* ---------------- 畜栏与棚舍 ---------------- */

function drawPens(c: Ctx) {
  for (const p of Object.values(PENS)) {
    const x = p.x0 * TILE, y = p.y0 * TILE;
    const w = (p.x1 - p.x0 + 1) * TILE, h = (p.y1 - p.y0 + 1) * TILE;
    // 栏内地面略深
    c.fillStyle = 'rgba(120,150,80,.16)';
    c.fillRect(x, y, w, h);
    // 围栏柱
    c.fillStyle = '#9c7a4f';
    const post = (px: number, py: number) => c.fillRect(px - 2, py - 12, 4, 14);
    for (let px = x; px <= x + w; px += TILE) { post(px, y); post(px, y + h); }
    for (let py = y + TILE; py < y + h; py += TILE) { post(x, py); post(x + w, py); }
    // 横栏
    c.fillStyle = '#b8905e';
    c.fillRect(x, y - 8, w, 3);
    c.fillRect(x, y - 3, w, 3);
    c.fillRect(x, y + h - 8, w, 3);
    c.fillRect(x, y + h - 3, w, 3);
    c.fillRect(x - 1, y - 8, 3, h + 8);
    c.fillRect(x + w - 2, y - 8, 3, h + 8);
  }
}

/** 竖向木板墙：底色 + 板缝 + 受光边。鸡舍牛棚共用 */
function plankWall(
  c: Ctx, x: number, y: number, w: number, h: number,
  base: string, dark: string, hi: string, plankW = 9
) {
  c.fillStyle = base;
  c.fillRect(x, y, w, h);
  // 顶部受光
  c.fillStyle = hi;
  c.fillRect(x, y, w, 2);
  // 竖向板缝
  c.fillStyle = dark;
  for (let px = x + plankW; px < x + w; px += plankW) {
    c.fillRect(Math.round(px), y + 1, 1, h - 1);
  }
  // 底部压暗（接地处的潮气）
  const g = c.createLinearGradient(0, y + h * 0.55, 0, y + h);
  g.addColorStop(0, 'rgba(40,26,14,0)');
  g.addColorStop(1, 'rgba(40,26,14,.26)');
  c.fillStyle = g;
  c.fillRect(x, y + h * 0.55, w, h * 0.45);
}

/** 石砌台基 */
function stonePlinth(c: Ctx, x: number, y: number, w: number, h: number) {
  c.fillStyle = TOWN_MATERIAL.stone.dark;
  c.fillRect(x, y, w, h);
  c.fillStyle = TOWN_MATERIAL.stone.base;
  c.fillRect(x, y, w, h - 3);
  c.fillStyle = TOWN_MATERIAL.stone.hi;
  c.fillRect(x, y, w, 1);
  c.fillStyle = 'rgba(50,44,36,.30)';
  for (let sx = x + 12; sx < x + w - 4; sx += 18) c.fillRect(sx, y + 2, 1, h - 6);
  c.fillStyle = 'rgba(40,28,16,.26)';
  c.fillRect(x, y + h - 2, w, 2);
}

function drawCoop(c: Ctx) {
  const b = BUILDINGS.coop;
  const x = b.x * TILE, y = b.y * TILE, w = b.w * TILE, h = b.h * TILE;

  c.fillStyle = 'rgba(60,40,20,.20)';
  c.beginPath(); c.ellipse(x + w / 2, y + h - 2, w * 0.52, 9, 0, 0, Math.PI * 2); c.fill();

  const wallTop = y + 40;
  const plinthH = 9;
  const wallBot = y + h - plinthH + 2;

  // 墙：浅木色竖板
  plankWall(c, x + 5, wallTop, w - 10, wallBot - wallTop, '#e8d3a8', '#c9ab77', '#f6e6c4');

  // 瓦顶（小屋：坡度陡、出檐宽）
  drawTileRoof(c, x - 8, x + w + 8, y - 10, wallTop, false, '#b06a45', '#7d4526');
  c.fillStyle = 'rgba(40,30,20,.28)';
  c.fillRect(x - 8, wallTop, w + 16, 6);

  // 山墙上的通风小窗
  c.fillStyle = '#5a3c22';
  c.fillRect(x + w / 2 - 7, y + 4, 14, 12);
  c.fillStyle = '#cdbfa4';
  c.fillRect(x + w / 2 - 5, y + 6, 10, 8);
  c.fillStyle = '#5a3c22';
  c.fillRect(x + w / 2 - 1, y + 6, 2, 8);
  c.fillRect(x + w / 2 - 5, y + 9, 10, 1.5);

  // 屋顶风向鸡
  const vx = x + w - 22, vy = y - 12;
  c.strokeStyle = '#4a4038'; c.lineWidth = 1.6;
  c.beginPath(); c.moveTo(vx, vy); c.lineTo(vx, vy + 14); c.stroke();
  c.fillStyle = '#4a4038';
  c.beginPath();
  c.moveTo(vx - 7, vy + 2); c.lineTo(vx + 5, vy - 1);
  c.lineTo(vx + 5, vy + 5); c.lineTo(vx - 7, vy + 6);
  c.closePath(); c.fill();
  c.beginPath(); c.arc(vx + 7, vy + 2, 2.4, 0, Math.PI * 2); c.fill();

  // 门：内凹 + 门框 + 上部门窗
  const dw = 30, dh = 34;
  const dx = x + w / 2 - dw / 2;
  const dy = y + h - plinthH - dh + 2;
  c.fillStyle = 'rgba(30,22,14,.55)';
  c.fillRect(dx - 3, dy - 3, dw + 6, dh + 5);
  c.fillStyle = '#6f4a2b';
  c.fillRect(dx, dy, dw, dh);
  c.fillStyle = '#8a5f38';
  c.fillRect(dx + 3, dy + 3, dw - 6, dh - 3);
  c.fillStyle = 'rgba(50,32,16,.28)';
  for (let i = 1; i < 3; i++) c.fillRect(dx + (dw * i) / 3, dy + 3, 1, dh - 3);
  // 门上的小窗
  c.fillStyle = '#7fb8d4';
  c.fillRect(dx + 5, dy + 5, dw - 10, 8);
  c.fillStyle = 'rgba(255,255,255,.35)';
  c.fillRect(dx + 6, dy + 5, (dw - 12) * 0.45, 8);
  c.fillStyle = '#5a3c22';
  c.fillRect(dx + dw / 2 - 1, dy + 5, 2, 8);
  c.fillStyle = '#c9a44e';
  c.fillRect(dx + dw - 9, dy + dh * 0.55, 4, 4);

  // 门前斜板（鸡自己能走上去）
  c.fillStyle = '#a98a5e';
  c.beginPath();
  c.moveTo(dx - 5, y + h - 1);
  c.lineTo(dx + dw + 5, y + h - 1);
  c.lineTo(dx + dw + 1, y + h - 6);
  c.lineTo(dx - 1, y + h - 6);
  c.closePath();
  c.fill();

  // 侧墙鸡窝（突出的小木箱 + 出蛋口）
  const nw = 16, nh = 13;
  const nx = x + w - nw - 8;
  const ny = y + h - plinthH - nh - 6;
  c.fillStyle = '#8a5f38';
  c.fillRect(nx, ny, nw, nh);
  c.fillStyle = '#a97c4f';
  c.fillRect(nx + 1, ny + 1, nw - 2, nh - 4);
  c.fillStyle = '#2a2018';
  c.fillRect(nx + 3, ny + nh - 8, nw - 6, 5);
  c.fillStyle = '#c9a44e';
  c.beginPath(); c.arc(nx + nw / 2, ny + nh - 9, 2.2, 0, Math.PI * 2); c.fill();

  // 台基
  stonePlinth(c, x + 5, y + h - plinthH + 2, w - 10, plinthH);

  c.font = '13px serif';
  c.fillText('🐔', x + 9, wallTop + 14);
}

function drawBarn(c: Ctx) {
  const b = BUILDINGS.barn;
  const x = b.x * TILE, y = b.y * TILE, w = b.w * TILE, h = b.h * TILE;

  c.fillStyle = 'rgba(60,40,20,.20)';
  c.beginPath(); c.ellipse(x + w / 2, y + h - 2, w * 0.52, 11, 0, 0, Math.PI * 2); c.fill();

  const wallTop = y + 44;
  const plinthH = 10;
  const wallBot = y + h - plinthH + 2;

  // 墙：暗红竖板
  plankWall(c, x + 5, wallTop, w - 10, wallBot - wallTop, '#b9544a', '#8e3b33', '#d0695c', 11);

  // 白色腰线 + 角柱
  c.fillStyle = '#f2ead8';
  c.fillRect(x + 5, wallTop, w - 10, 3);
  c.fillRect(x + 5, wallTop, 4, wallBot - wallTop);
  c.fillRect(x + w - 9, wallTop, 4, wallBot - wallTop);

  // 瓦顶
  drawTileRoof(c, x - 9, x + w + 9, y - 12, wallTop, false, '#8a4a3a', '#5e2f24');
  c.fillStyle = 'rgba(40,30,20,.30)';
  c.fillRect(x - 9, wallTop, w + 18, 7);

  // 山墙干草吊门
  const hw = 26, hh = 22;
  const hx = x + w / 2 - hw / 2;
  const hy = y + 8;
  c.fillStyle = '#f2ead8';
  c.fillRect(hx - 2, hy - 2, hw + 4, hh + 4);
  c.fillStyle = '#5a3c22';
  c.fillRect(hx, hy, hw, hh);
  c.strokeStyle = '#f2ead8'; c.lineWidth = 2;
  c.beginPath();
  c.moveTo(hx, hy); c.lineTo(hx + hw, hy + hh);
  c.moveTo(hx + hw, hy); c.lineTo(hx, hy + hh);
  c.stroke();

  // 大门：白框 + 双开 + 交叉加固
  const dw = 62, dh = 46;
  const dx = x + w / 2 - dw / 2;
  const dy = y + h - plinthH - dh + 2;
  c.fillStyle = '#f2ead8';
  c.fillRect(dx - 4, dy - 4, dw + 8, dh + 6);
  c.fillStyle = '#8a4a3a';
  c.fillRect(dx, dy, dw, dh);
  c.fillStyle = '#5e2f24';
  c.fillRect(dx + dw / 2 - 1.5, dy, 3, dh);
  c.fillStyle = 'rgba(50,24,16,.22)';
  for (const q of [0.22, 0.78]) c.fillRect(dx + dw * q, dy, 1, dh);
  c.strokeStyle = '#f2ead8'; c.lineWidth = 3;
  c.beginPath();
  c.moveTo(dx + 3, dy + dh - 3); c.lineTo(dx + dw / 2 - 3, dy + 3);
  c.moveTo(dx + dw / 2 + 3, dy + 3); c.lineTo(dx + dw - 3, dy + dh - 3);
  c.stroke();
  // 推拉门轨
  c.fillStyle = '#3a2a1c';
  c.fillRect(dx - 6, dy - 7, dw + 12, 3);

  // 两侧小窗
  for (const wx of [x + 20, x + w - 40]) {
    c.fillStyle = '#f2ead8';
    c.fillRect(wx - 2, wallTop + 12, 24, 18);
    c.fillStyle = '#7fb8d4';
    c.fillRect(wx, wallTop + 14, 20, 14);
    c.fillStyle = 'rgba(255,255,255,.35)';
    c.beginPath();
    c.moveTo(wx + 2, wallTop + 28); c.lineTo(wx + 10, wallTop + 14);
    c.lineTo(wx + 14, wallTop + 14); c.lineTo(wx + 6, wallTop + 28);
    c.closePath(); c.fill();
    c.fillStyle = '#f2ead8';
    c.fillRect(wx + 9, wallTop + 14, 2, 14);
    c.fillRect(wx, wallTop + 20, 20, 2);
  }

  // 门口草垛
  const bales: Array<[number, number, number]> = [[x + 8, y + h - 22, 20], [x + 8, y + h - 34, 16]];
  for (const [bx, by, bw] of bales) {
    c.fillStyle = '#c9a44e';
    c.fillRect(bx, by, bw, 12);
    c.fillStyle = '#dcc06a';
    c.fillRect(bx, by, bw, 3);
    c.fillStyle = 'rgba(120,90,30,.35)';
    c.fillRect(bx + 2, by + 6, bw - 4, 1);
    c.fillRect(bx + bw / 2 - 1, by, 2, 12);
  }

  // 台基
  stonePlinth(c, x + 5, y + h - plinthH + 2, w - 10, plinthH);

  c.font = '13px serif';
  c.fillText('🐄', x + 10, wallTop + 15);
}

/* ---------------- 小镇建筑 ---------------- */

/** 每种建筑的招牌 */
const TOWN_SIGN: Record<TownBuildingKind, { text: string; color: string } | null> = {
  store: { text: '杂货店', color: '#f7e9c4' },
  tavern: { text: '酒馆', color: '#f7e9c4' },
  smith: { text: '铁匠铺', color: '#e2dcd0' },
  clinic: { text: '诊所', color: '#eef6f8' },
  school: { text: '学堂', color: '#f2e8d4' },
  tower: null,
  house: null
};

/* ---------------- 小镇建筑（上世纪乡镇风格） ---------------- */

/**
 * 建筑材料配色：白灰墙、青砖、石材台基。
 * 不用纯饱和色——老房子被雨淋了几十年，颜色要压灰。
 */
const TOWN_MATERIAL = {
  plaster: { base: '#e4dbc6', dark: '#c9bda2', hi: '#f4efdf' },
  brick:   { base: '#b3a894', dark: '#93887a', hi: '#cdc2ae' },
  stone:   { base: '#9a9488', dark: '#7a7468', hi: '#b5afa2' }
} as const;

/** 每类建筑的形制：墙material、瓦色、脊色、木作色 */
interface TownBuildStyle {
  wall: keyof typeof TOWN_MATERIAL;
  roof: string;
  ridge: string;
  trim: string;
  /** 雨棚 / 幌子布色 */
  cloth?: string;
}

const TOWN_BUILD_STYLE: Record<string, TownBuildStyle> = {
  store:  { wall: 'plaster', roof: '#5b7a8c', ridge: '#3a4f5c', trim: '#6b4a2e', cloth: '#3f6b8a' },
  tavern: { wall: 'plaster', roof: '#8e4a3a', ridge: '#5e2e24', trim: '#4a3527', cloth: '#a8433a' },
  smith:  { wall: 'brick',   roof: '#57534d', ridge: '#33302d', trim: '#3e3a35' },
  clinic: { wall: 'plaster', roof: '#7e8e96', ridge: '#525f66', trim: '#4e5e64' },
  school: { wall: 'brick',   roof: '#87603f', ridge: '#553c27', trim: '#6b4a2e' },
  house:  { wall: 'plaster', roof: '#6d5b4e', ridge: '#443a31', trim: '#5a3c22' }
};

/** 两个颜色按比例混合（a 为主，t 越大越偏 b） */
function mixHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
  const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
  const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1);
}

/**
 * 一片瓦顶。
 * ridgeAtBottom = true 表示屋脊在下、檐口在上（北向门、看见的是北面）。
 */
/**
 * 瓦顶（2.5D 坡顶）：屋脊在上且比檐口窄，两侧向外斜出成梯形。
 * top=脊线，bottom=檐口。ridgeAtBottom 用于倒置的视角（暂未用）。
 */
function drawTileRoof(
  c: Ctx, roofL: number, roofR: number, top: number, bottom: number,
  ridgeAtBottom: boolean, tile: string, ridge: string
) {
  const hgt = bottom - top;
  const fullW = roofR - roofL;
  if (hgt <= 6 || fullW <= 8) return;

  // 屋脊比檐口窄：每侧内收 slopeInset，形成坡面
  const slopeInset = Math.min(Math.round(fullW * 0.14), Math.round(hgt * 0.85));
  const ridgeL = roofL + slopeInset;
  const ridgeR = roofR - slopeInset;

  // 逐行画梯形瓦面（每行左右边界随深度线性外扩）
  // 用小步长（3px/级）让坡边台阶细密，接近斜线而不糊
  const STEP = 3;
  const steps = Math.max(3, Math.ceil(hgt / STEP));
  for (let i = 0; i < steps; i++) {
    const t0 = i / steps;
    const inset = Math.round(slopeInset * (1 - t0));
    const y0 = Math.round(top + hgt * t0);
    const y1 = Math.round(top + hgt * ((i + 1) / steps));
    const rowH = Math.max(1, y1 - y0);
    // 瓦片底色：越往下越暗一点，模拟背光
    c.fillStyle = i % 2 === 0 ? tile : shift(tile, -5);
    c.fillRect(roofL + inset, y0, fullW - inset * 2, rowH);
    // 每行底部的浅横楞
    if (rowH >= 2) {
      c.fillStyle = `rgba(0,0,0,${0.04 + t0 * 0.08})`;
      c.fillRect(roofL + inset, y1 - 1, fullW - inset * 2, 1);
    }
  }

  // 竖向瓦垄（筒瓦）：从脊到檐向外张开
  for (let k = 1; k < Math.floor(fullW / 8); k++) {
    const u = k / Math.floor(fullW / 8);
    const xTop = Math.round(ridgeL + (ridgeR - ridgeL) * u);
    const xBot = Math.round(roofL + fullW * u);
    c.strokeStyle = 'rgba(0,0,0,.13)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(xTop + 0.5, top);
    c.lineTo(xBot + 0.5, bottom);
    c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.07)';
    c.beginPath();
    c.moveTo(xTop + 1.5, top);
    c.lineTo(xBot + 1.5, bottom);
    c.stroke();
  }

  // 檐口：向外挑出的檐板 + 滴水瓦当
  const eaveY = ridgeAtBottom ? top : bottom - 5;
  c.fillStyle = shift(tile, -46);
  c.fillRect(roofL - 2, eaveY, fullW + 4, 5);
  c.fillStyle = 'rgba(255,255,255,.10)';
  c.fillRect(roofL - 2, eaveY, fullW + 4, 1);
  // 瓦当半圆（沿檐口一排）
  for (let xx = roofL; xx < roofR - 5; xx += 9) {
    c.fillStyle = shift(tile, -22);
    c.beginPath(); c.arc(xx + 4, eaveY + 5, 3.2, 0, Math.PI); c.fill();
    c.fillStyle = 'rgba(255,255,255,.14)';
    c.beginPath(); c.arc(xx + 3, eaveY + 5, 1.4, 0, Math.PI); c.fill();
  }

  // 正脊：压在脊线上，两端出挑
  const ridgeY = ridgeAtBottom ? bottom - 8 : top - 6;
  c.fillStyle = ridge;
  c.fillRect(ridgeL - 5, ridgeY, ridgeR - ridgeL + 10, 9);
  c.fillStyle = shift(ridge, 34);
  c.fillRect(ridgeL - 5, ridgeY, ridgeR - ridgeL + 10, 2);
  c.fillStyle = shift(ridge, -20);
  c.fillRect(ridgeL - 5, ridgeY + 7, ridgeR - ridgeL + 10, 2);
}

/** 木格窗：内凹窗洞 + 暖光 + 木棂 + 窗楣窗台 */
function drawPeriodWindow(c: Ctx, x: number, y: number, w: number, h: number) {
  // 窗洞内凹阴影
  c.fillStyle = 'rgba(32,24,18,.55)';
  c.fillRect(x - 2, y - 2, w + 4, h + 4);

  // 玻璃（偏冷）
  c.fillStyle = '#5f7480';
  c.fillRect(x, y, w, h);
  // 室内透出的暖光落在下半部
  c.fillStyle = 'rgba(216,172,104,.32)';
  c.fillRect(x, y + h * 0.46, w, h * 0.54);
  // 玻璃反光（斜条）
  c.fillStyle = 'rgba(255,255,255,.20)';
  c.beginPath();
  c.moveTo(x + 2, y + h - 2); c.lineTo(x + w * 0.50, y + 1);
  c.lineTo(x + w * 0.72, y + 1); c.lineTo(x + w * 0.24, y + h - 2);
  c.closePath(); c.fill();

  // 木棂：一竖两横
  c.fillStyle = '#6b4a2e';
  c.fillRect(x + w / 2 - 1, y, 2, h);
  c.fillRect(x, y + h * 0.44, w, 2);

  // 窗框
  c.strokeStyle = '#553a22'; c.lineWidth = 2;
  c.strokeRect(x - 1, y - 1, w + 2, h + 2);

  // 窗楣（木过梁）
  c.fillStyle = '#7a5535';
  c.fillRect(x - 3, y - 6, w + 6, 4);
  c.fillStyle = 'rgba(255,255,255,.14)';
  c.fillRect(x - 3, y - 6, w + 6, 1);

  // 窗台 + 台面投影
  c.fillStyle = '#8a6a48';
  c.fillRect(x - 3, y + h + 1, w + 6, 3);
  c.fillStyle = 'rgba(0,0,0,.26)';
  c.fillRect(x - 3, y + h + 4, w + 6, 2);
}

/** 内凹木门：门槛石、门套、门板、门簪 */
function drawPeriodDoor(
  c: Ctx, x: number, y: number, dw: number, dh: number,
  opening: 'up' | 'down' | 'left' | 'right'
) {
  // 门洞（内凹）
  c.fillStyle = 'rgba(26,20,15,.62)';
  c.fillRect(x - 2, y - 2, dw + 4, dh + 4);

  // 门套（木框）
  c.fillStyle = '#4a3018';
  c.fillRect(x, y, dw, dh);

  // 门板：竖向木板 + 板缝
  const innerX = x + 3;
  const innerW = dw - 6;
  c.fillStyle = '#8a5f38';
  c.fillRect(innerX, y + 3, innerW, dh - 3);
  c.fillStyle = 'rgba(0,0,0,.16)';
  for (let i = 1; i < 4; i++) {
    c.fillRect(innerX + (innerW * i) / 4, y + 3, 1, dh - 3);
  }
  // 上部高光（受光）
  c.fillStyle = 'rgba(255,232,190,.16)';
  c.fillRect(innerX, y + 3, innerW, 2);

  // 门簪（横向加固木条）
  c.fillStyle = '#6b4a2e';
  c.fillRect(innerX, y + dh * 0.22, innerW, 3);
  c.fillRect(innerX, y + dh * 0.74, innerW, 3);

  // 门环
  c.fillStyle = '#c9a44e';
  const hx = x + dw / 2;
  const hy = y + dh * 0.52;
  c.beginPath(); c.arc(hx, hy, 2.6, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#7a5a20';
  c.beginPath(); c.arc(hx, hy, 1.2, 0, Math.PI * 2); c.fill();

  // 门槛石 + 门前石阶（按朝向伸出）
  const stepY = opening === 'down' ? y + dh : opening === 'up' ? y - 5 : y + dh - 2;
  c.fillStyle = '#a89880';
  if (opening === 'left' || opening === 'right') {
    const sx = opening === 'left' ? x - 6 : x + dw;
    c.fillRect(sx, y + 3, 6, dh - 6);
    c.fillStyle = 'rgba(255,240,210,.22)';
    c.fillRect(sx, y + 3, 6, 1);
  } else {
    c.fillRect(x - 4, stepY, dw + 8, 5);
    c.fillStyle = 'rgba(255,240,210,.22)';
    c.fillRect(x - 4, stepY, dw + 8, 1);
  }
}

/** 招牌：木牌 + 铁艺挑架（挂在檐下） */
function drawShopSign(c: Ctx, x: number, w: number, y: number, text: string, bg: string) {
  const sw = Math.min(52, text.length * 13 + 14);
  const sx = x + w / 2 - sw / 2;

  // 挑架
  c.strokeStyle = '#3a2a1c'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(x + w / 2 - 6, y - 8); c.lineTo(x + w / 2 - 6, y - 1); c.stroke();
  c.beginPath(); c.moveTo(x + w / 2 + 6, y - 8); c.lineTo(x + w / 2 + 6, y - 1); c.stroke();

  // 牌面
  c.fillStyle = '#4a3018';
  c.fillRect(sx - 2, y - 2, sw + 4, 18);
  c.fillStyle = bg;
  c.fillRect(sx, y, sw, 14);
  c.fillStyle = 'rgba(255,255,255,.20)';
  c.fillRect(sx, y, sw, 1);
  // 木纹
  c.fillStyle = 'rgba(120,90,50,.16)';
  c.fillRect(sx, y + 5, sw, 1);
  c.fillRect(sx, y + 10, sw, 1);

  // 字
  c.fillStyle = '#4a2e18';
  c.font = 'bold 10px "PingFang SC",sans-serif';
  c.textAlign = 'center';
  c.fillText(text, x + w / 2, y + 10.5);
  c.textAlign = 'left';
}

/** 一栋上世纪风格的房子 */
function drawPeriodBuilding(c: Ctx, b: TownBuilding, x: number, y: number, w: number, h: number) {
  const style = TOWN_BUILD_STYLE[b.kind] ?? TOWN_BUILD_STYLE.house;
  const mat = TOWN_MATERIAL[style.wall];
  // 民宅统一成青瓦（保留一点原本色相的变化，年代感更准）
  const tile = b.kind === 'house' ? mixHex(shift(b.roof, -30), '#6f757c', 0.66) : style.roof;
  const ridge = b.kind === 'house' ? mixHex(shift(b.roof, -66), '#464b51', 0.72) : style.ridge;

  // 所有建筑统一朝南：瓦顶在上、墙面和门在下，玩家从下方走过来进门。
  // （曾经给北向门的民宅做过「墙在上、瓦顶在下」的翻转，看起来像房子倒过来了，已废弃。）

  // 地面投影
  c.fillStyle = 'rgba(48,36,24,.20)';
  c.beginPath(); c.ellipse(x + w / 2, y + h - 3, w * 0.55, 11, 0, 0, Math.PI * 2); c.fill();

  // 版面：墙区与瓦顶区（大房子降低屋顶占比，避免头重脚轻）
  const sideW = 8;
  const wallL = x + sideW;
  const wallR = x + w - sideW;
  const big = w >= TILE * 6;
  const roofRatio = big ? 0.36 : 0.52;
  const wallTop = y + Math.round(h * roofRatio);
  const wallBottom = y + h - 16;
  const wallH = Math.max(16, wallBottom - wallTop);

  // 侧墙（表现进深）
  c.fillStyle = shift(mat.dark, -20);
  c.fillRect(x + 1, wallTop, sideW, wallH + 12);
  c.fillRect(x + w - sideW - 1, wallTop, sideW, wallH + 12);

  // 主墙
  c.fillStyle = mat.base;
  c.fillRect(wallL, wallTop, wallR - wallL, wallH + 12);

  // 风化：檐下阴影 + 墙脚返潮 + 竖向水痕
  const vg = c.createLinearGradient(0, wallTop, 0, wallTop + wallH + 12);
  vg.addColorStop(0, 'rgba(86,66,46,.26)');
  vg.addColorStop(0.20, 'rgba(86,66,46,.05)');
  vg.addColorStop(0.66, 'rgba(86,66,46,0)');
  vg.addColorStop(1, 'rgba(66,52,38,.22)');
  c.fillStyle = vg;
  c.fillRect(wallL, wallTop, wallR - wallL, wallH + 12);

  for (let i = 0; i < 5; i++) {
    const sx = wallL + 10 + hash(b.x * 9 + i, b.y * 5) * (wallR - wallL - 20);
    const sh = 12 + hash(b.y + i, b.x * 7) * (wallH * 0.55);
    c.fillStyle = 'rgba(80,64,46,.07)';
    c.fillRect(Math.round(sx), wallTop + 6, 2, Math.round(sh));
  }

  // 砖缝（只有砖墙才有）
  if (style.wall === 'brick') {
    c.fillStyle = 'rgba(58,48,40,.13)';
    for (let yy = wallTop + 9; yy < wallTop + wallH + 10; yy += 9) {
      c.fillRect(wallL, Math.round(yy), wallR - wallL, 1);
      const off = (Math.round((yy - wallTop) / 9) % 2) * 11;
      for (let xx = wallL + off; xx < wallR; xx += 22) c.fillRect(Math.round(xx), Math.round(yy), 1, 9);
    }
  }

  // 台基（石砌）：贴在墙脚下方
  const plinthY = wallTop + wallH + 12;
  c.fillStyle = TOWN_MATERIAL.stone.dark;
  c.fillRect(x + 2, plinthY, w - 4, 12);
  c.fillStyle = TOWN_MATERIAL.stone.base;
  c.fillRect(x + 2, plinthY, w - 4, 10);
  c.fillStyle = TOWN_MATERIAL.stone.hi;
  c.fillRect(x + 2, plinthY, w - 4, 1);
  c.fillStyle = 'rgba(50,44,36,.30)';
  for (let xx = x + 13; xx < x + w - 6; xx += 17) c.fillRect(Math.round(xx), plinthY + 1, 1, 9);
  c.fillRect(x + 2, plinthY + 9, w - 4, 1);

  // 大房子加一道腰线（把空墙面分层，不至于一大片空白）
  if (big) {
    const bandY = plinthY - 8;
    c.fillStyle = 'rgba(122,104,80,.22)';
    c.fillRect(wallL, bandY, wallR - wallL, 3);
    c.fillStyle = 'rgba(255,250,235,.12)';
    c.fillRect(wallL, bandY + 3, wallR - wallL, 1);
  }

  // 墙角隅石（白灰墙上压深色条，做出"转角是石头砌的"）
  c.fillStyle = 'rgba(90,78,62,.30)';
  c.fillRect(wallL, wallTop, 4, wallH + 12);
  c.fillRect(wallR - 4, wallTop, 4, wallH + 12);
  c.fillStyle = 'rgba(255,250,235,.16)';
  c.fillRect(wallL, wallTop, 1, wallH + 12);
  c.fillRect(wallR - 1, wallTop, 1, wallH + 12);

  // ── 瓦顶（坡顶：脊窄檐宽）── 顶部留 8px 给正脊
  const roofL = x - 7;
  const roofR = x + w + 7;
  drawTileRoof(c, roofL, roofR, y + 10, wallTop, false, tile, ridge);
  c.fillStyle = 'rgba(40,30,20,.30)';
  c.fillRect(roofL + 3, wallTop, roofR - roofL - 6, 7);

  // ── 大房子的砖砌烟囱（从坡面穿出，顶部高出正脊）──
  if (big) {
    const chX = x + Math.round(w * 0.74);
    const chW = 16;
    const chTop = y + 1;               // 收在建筑格内，不越界到上一格
    const chBot = y + Math.round((wallTop - y) * 0.45);  // 落到坡面中部
    c.fillStyle = '#5a3f32';
    c.fillRect(chX - 1, chTop - 1, chW + 2, chBot - chTop + 2);
    c.fillStyle = '#7d5a48';
    c.fillRect(chX, chTop, chW, chBot - chTop);
    c.fillStyle = '#9a7260';
    c.fillRect(chX, chTop, chW, 3);
    c.fillStyle = 'rgba(0,0,0,.22)';
    for (let yy = chTop + 10; yy < chBot - 2; yy += 8) c.fillRect(chX + 2, yy, chW - 4, 1);
    // 烟囱口
    c.fillStyle = '#3a2a22';
    c.fillRect(chX + 3, chTop - 4, chW - 6, 5);
    // 落在瓦面上的影子
    c.fillStyle = 'rgba(30,22,16,.28)';
    c.fillRect(chX + chW, chBot - 3, 6, 3);
  }

  // ── 正脊两端起翘（鸱吻）：从脊端起，向上外挑 ──
  {
    const capY = y + 10 - 6;   // 与 drawTileRoof 的正脊同高
    const capL = roofL + Math.min(Math.round((roofR - roofL) * 0.14), 30);
    const capR = roofR - Math.min(Math.round((roofR - roofL) * 0.14), 30);
    c.fillStyle = shift(ridge, -14);
    c.beginPath();
    c.moveTo(capL, capY + 9); c.lineTo(capL - 10, capY - 9); c.lineTo(capL + 4, capY - 2);
    c.closePath(); c.fill();
    c.beginPath();
    c.moveTo(capR, capY + 9); c.lineTo(capR + 10, capY - 9); c.lineTo(capR - 4, capY - 2);
    c.closePath(); c.fill();
  }

  // ── 墙上元素统一排版：雨棚 → 招牌 → 窗 → 门，互不重叠 ──
  const hasSign = !!TOWN_SIGN[b.kind];
  const awningH = b.kind === 'store' ? 8 : 0;
  const topPad = 4 + awningH + (hasSign ? 22 : 0);
  const winY = wallTop + topPad + 2;
  // 大房子（≥6 格宽）门要更高大，否则比例失调
  const doorDH = big
    ? Math.min(52, Math.max(30, wallH - topPad - 6))
    : Math.min(34, Math.max(20, wallH - topPad - 10));
  const doorTop = wallTop + wallH - doorDH + 10;
  const winH = Math.min(big ? 28 : 22, doorTop - winY - 6);

  // ── 窗 ── 大房子墙上空，排两排窗
  if (winH >= 12) {
    const cols = Math.max(2, Math.floor((w - 34) / 44));
    const winW = big ? 30 : 25;
    const gap = (wallR - wallL - cols * winW) / (cols + 1);
    const rows = big && wallH >= 120 ? 2 : 1;
    for (let r = 0; r < rows; r++) {
      const ry = winY + r * (winH + 14);
      for (let i = 0; i < cols; i++) {
        const wx = Math.round(wallL + gap + i * (winW + gap));
        // 门所在的列留空（仅下排中间）
        if (r === rows - 1 && i === Math.floor(cols / 2)) continue;
        if (ry + winH > doorTop - 4) continue;
        drawPeriodWindow(c, wx, ry, winW, winH);
      }
    }
  }

  // ── 门：正面下方居中 ──
  const dw = big ? 40 : 26;
  const dx = Math.round(x + w / 2 - dw / 2);
  drawPeriodDoor(c, dx, Math.round(doorTop), dw, doorDH, 'down');

  // ── 大房子的门两侧挂灯 / 门楣石牌 ──
  if (big) {
    for (const side of [-1, 1]) {
      const lx = dx + (side < 0 ? -14 : dw + 10);
      c.fillStyle = '#3a2a1c';
      c.fillRect(lx + 4, doorTop + 4, 2, 8);
      c.fillStyle = '#c9563f';
      c.fillRect(lx, doorTop + 11, 10, 12);
      c.fillStyle = '#f0c66a';
      c.fillRect(lx + 2, doorTop + 14, 6, 6);
      c.fillStyle = '#8a3a2e';
      c.fillRect(lx - 1, doorTop + 11, 12, 2);
      c.fillRect(lx - 1, doorTop + 21, 12, 2);
    }
  }

  // ── 招牌 ──
  const sign = TOWN_SIGN[b.kind];
  if (sign) {
    drawShopSign(c, x, w, wallTop + 4 + awningH, sign.text, sign.color);
  }

  // ── 各店特征 ──
  drawShopExtras(c, b, x, y, w, wallTop, plinthY, style);
}

/** 各店铺的性格化细节 */
function drawShopExtras(
  c: Ctx, b: TownBuilding, x: number, y: number, w: number,
  wallTop: number, plinthY: number, style: TownBuildStyle
) {
  if (b.kind === 'smith') {
    // 砖砌烟囱（烟在动态层画）
    const chX = x + w - 26;
    c.fillStyle = '#6b5548';
    c.fillRect(chX, y - 10, 12, 22);
    c.fillStyle = '#846a58';
    c.fillRect(chX, y - 10, 12, 3);
    c.fillStyle = 'rgba(0,0,0,.22)';
    c.fillRect(chX + 2, y - 5, 8, 1);
    c.fillRect(chX + 2, y - 1, 8, 1);
    // 门口堆的煤 / 铁料
    c.fillStyle = '#3a3632';
    c.beginPath(); c.ellipse(x + 16, plinthY + 2, 9, 4, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#4e4a45';
    c.beginPath(); c.arc(x + 13, plinthY - 1, 3, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(x + 19, plinthY, 2.6, 0, Math.PI * 2); c.fill();
  } else if (b.kind === 'tavern') {
    // 布幌子（挂在侧边）+ 灯笼
    const bx = x + w - 14;
    c.fillStyle = '#3a2a1c';
    c.fillRect(bx, wallTop + 6, 2, 10);
    c.fillStyle = style.cloth ?? '#a8433a';
    c.fillRect(bx - 5, wallTop + 15, 12, 26);
    c.fillStyle = 'rgba(255,255,255,.18)';
    c.fillRect(bx - 5, wallTop + 15, 12, 2);
    c.fillStyle = 'rgba(0,0,0,.16)';
    c.fillRect(bx - 5, wallTop + 26, 12, 1);
    // 幌子上的字（竖排，简化成一个色块）
    c.fillStyle = 'rgba(250,240,215,.85)';
    c.fillRect(bx - 2, wallTop + 20, 6, 6);
    c.fillStyle = style.cloth ?? '#a8433a';
    c.fillRect(bx - 1, wallTop + 22, 4, 2);
    // 灯笼
    c.fillStyle = '#c9563f';
    c.beginPath(); c.ellipse(x + 15, wallTop + 16, 5, 6.5, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255,220,140,.55)';
    c.beginPath(); c.ellipse(x + 15, wallTop + 15, 2.6, 3.6, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#8a3a2e';
    c.fillRect(x + 13, wallTop + 9, 5, 2);
    c.fillRect(x + 13, wallTop + 22, 5, 2);
  } else if (b.kind === 'clinic') {
    // 白底红十字牌
    c.fillStyle = '#f2f6f6';
    c.fillRect(x + w / 2 - 9, wallTop + 2, 18, 18);
    c.strokeStyle = '#8a9aa4'; c.lineWidth = 1;
    c.strokeRect(x + w / 2 - 9, wallTop + 2, 18, 18);
    c.fillStyle = '#c0392b';
    c.fillRect(x + w / 2 - 5, wallTop + 8, 10, 3);
    c.fillRect(x + w / 2 - 1.5, wallTop + 4, 3, 11);
    // 门口两盆药草
    for (const px of [x + 12, x + w - 16]) {
      c.fillStyle = '#8a5a3a';
      c.fillRect(px, plinthY - 6, 8, 6);
      c.fillStyle = '#4a8a4a';
      c.beginPath(); c.arc(px + 4, plinthY - 8, 4.5, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#5fa05a';
      c.beginPath(); c.arc(px + 3, plinthY - 9, 2, 0, Math.PI * 2); c.fill();
    }
  } else if (b.kind === 'school') {
    // 檐下挂的铜钟 + 墙面黑板
    const bx = x + w / 2;
    c.fillStyle = '#3a2a1c';
    c.fillRect(bx - 1, wallTop + 4, 2, 5);
    c.fillStyle = '#b08a3a';
    c.beginPath();
    c.moveTo(bx - 6, wallTop + 16);
    c.quadraticCurveTo(bx - 6, wallTop + 7, bx, wallTop + 7);
    c.quadraticCurveTo(bx + 6, wallTop + 7, bx + 6, wallTop + 16);
    c.closePath(); c.fill();
    c.fillStyle = '#d8b45a';
    c.beginPath(); c.arc(bx, wallTop + 14, 2, 0, Math.PI * 2); c.fill();
  } else if (b.kind === 'store') {
    // 雨棚（条纹布）：挂在檐下、招牌之上
    const ay = wallTop + 2;
    const n = Math.max(4, Math.round((w - 10) / 11));
    const cw = (w - 10) / n;
    for (let i = 0; i < n; i++) {
      c.fillStyle = i % 2 === 0 ? '#e8e0cc' : (style.cloth ?? '#3f6b8a');
      c.fillRect(x + 5 + i * cw, ay, cw + 0.5, 7);
    }
    c.fillStyle = 'rgba(0,0,0,.20)';
    c.fillRect(x + 5, ay + 7, w - 10, 3);
    // 货箱
    c.fillStyle = '#8a6a48';
    c.fillRect(x + w - 24, plinthY - 10, 14, 10);
    c.fillStyle = '#a8845c';
    c.fillRect(x + w - 24, plinthY - 10, 14, 2);
    c.fillStyle = 'rgba(0,0,0,.18)';
    c.fillRect(x + w - 24, plinthY - 5, 14, 1);
  } else if (b.kind === 'house') {
    // 民居：窗台花盆 / 晾衣绳
    if (w >= TILE * 3) {
      c.fillStyle = '#8a5a3a';
      c.fillRect(x + 12, plinthY - 7, 9, 7);
      c.fillStyle = '#5a9a48';
      c.beginPath(); c.arc(x + 15, plinthY - 9, 3.6, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#e86a9a';
      c.beginPath(); c.arc(x + 18, plinthY - 11, 2, 0, Math.PI * 2); c.fill();
    }
  }
}

function drawTownBuildings(c: Ctx) {
  for (const b of TOWN_BUILDINGS) {
    const x = b.x * TILE, y = b.y * TILE, w = b.w * TILE, h = b.h * TILE;
    if (b.kind === 'tower') { drawTower(c, x, y, w, h); continue; }
    drawPeriodBuilding(c, b, x, y, w, h);
  }
  drawFountain(c);
  drawWell(c);
}

/** 小镇水井：石台 + 井口 + 辘轳架（绳与桶在动态层，会晃） */
/** 小镇水井：新地图镇子已无水井字符，保留空实现（旧 70×22 坐标已失效） */
function drawWell(c: Ctx) { void c; }


/** 钟楼：细高的塔身 + 表盘 */
function drawTower(c: Ctx, x: number, y: number, w: number, h: number) {
  c.fillStyle = 'rgba(60,40,20,.2)';
  c.beginPath(); c.ellipse(x + w / 2, y + h - 2, w * 0.55, 9, 0, 0, Math.PI * 2); c.fill();

  // 塔身
  c.fillStyle = '#b0a89a';
  c.fillRect(x + 4, y + 18, w - 8, h - 20);
  c.fillStyle = '#c8c0b0';
  c.fillRect(x + 6, y + 20, w - 12, h - 24);
  // 石缝
  c.fillStyle = 'rgba(0,0,0,.1)';
  for (let i = 0; i < 4; i++) c.fillRect(x + 6, y + 30 + i * 16, w - 12, 2);

  // 尖顶
  c.fillStyle = '#6b6b6b';
  c.beginPath();
  c.moveTo(x + 1, y + 20);
  c.lineTo(x + w / 2, y - 14);
  c.lineTo(x + w - 1, y + 20);
  c.closePath(); c.fill();
  c.fillStyle = '#8a8a8a';
  c.beginPath();
  c.moveTo(x + w / 2, y - 14);
  c.lineTo(x + w - 1, y + 20);
  c.lineTo(x + w * 0.62, y + 20);
  c.closePath(); c.fill();

  // 表盘
  const cx = x + w / 2;
  const cy = y + 40;
  c.fillStyle = '#f7f2e4';
  c.beginPath(); c.arc(cx, cy, 11, 0, Math.PI * 2); c.fill();
  c.strokeStyle = '#5a4a38'; c.lineWidth = 2;
  c.beginPath(); c.arc(cx, cy, 11, 0, Math.PI * 2); c.stroke();
  c.strokeStyle = '#3d2b1f'; c.lineWidth = 1.5;
  c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx, cy - 7); c.stroke();
  c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + 5, cy + 3); c.stroke();

  // 门
  c.fillStyle = '#4a3a2e';
  c.fillRect(cx - 9, y + h - 26, 18, 22);
}

/** 广场喷泉（静态部分：池沿、水面、中央石柱；涟漪与水花在动态层） */
function drawFountain(c: Ctx) {
  // 按地图 Q 字符找喷泉范围（旧 TOWN_FOUNTAIN 是 70×22 坐标，已失效）
  if (getScene() !== 'town') return;
  const cells: Array<[number, number]> = [];
  for (let y = 0; y < sceneSize('town').h; y++) {
    for (let x = 0; x < sceneSize('town').w; x++) {
      if (charAt('town', x, y) === 'Q') cells.push([x, y]);
    }
  }
  if (!cells.length) return;
  const minX = Math.min(...cells.map((cc) => cc[0]));
  const maxX = Math.max(...cells.map((cc) => cc[0]));
  const minY = Math.min(...cells.map((cc) => cc[1]));
  const maxY = Math.max(...cells.map((cc) => cc[1]));
  const x = minX * TILE, y = minY * TILE;
  const w = (maxX - minX + 1) * TILE, h = (maxY - minY + 1) * TILE;
  const OUT = '#42301f';
  const cx = Math.round(x + w / 2), cy = Math.round(y + h / 2);
  const R = Math.round(Math.min(w, h) * 0.46);   // 正圆，不被压扁

  // 投影
  c.fillStyle = 'rgba(48,36,24,.20)';
  c.fillRect(cx - R, cy + R - 4, R * 2, 6);

  // 石砌池沿：4 层同心矩形近似圆（像素风，硬边）
  const ring = (r: number, col: string) => {
    const steps = 8;
    for (let k = 0; k < steps; k++) {
      const a0 = (Math.PI * 2 * k) / steps;
      const a1 = (Math.PI * 2 * (k + 1)) / steps;
      const x0 = Math.round(cx + Math.cos(a0) * r), y0 = Math.round(cy + Math.sin(a0) * r);
      const x1 = Math.round(cx + Math.cos(a1) * r), y1 = Math.round(cy + Math.sin(a1) * r);
      c.fillStyle = col;
      c.fillRect(Math.min(x0, x1) - 1, Math.min(y0, y1) - 1, Math.abs(x1 - x0) + 3, Math.abs(y1 - y0) + 3);
    }
  };
  ring(R + 1, OUT);              // 外轮廓
  ring(R, '#a8a39a');            // 池沿石
  ring(R - 3, '#c2bdb2');        // 池沿顶层
  // 水面（实心）
  c.fillStyle = '#5fb8d8';
  c.beginPath(); c.arc(cx, cy, R - 7, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#8ad4ec';
  c.beginPath(); c.arc(cx - 3, cy - 3, R - 12, 0, Math.PI * 2); c.fill();
  // 水花高光
  c.fillStyle = '#d8f2fa';
  c.fillRect(cx - 12, cy - 8, 6, 3);
  c.fillRect(cx + 4, cy + 2, 5, 2);

  // 中央立柱 + 顶盘
  c.fillStyle = OUT;
  c.fillRect(cx - 6, cy - 16, 13, 20);
  c.fillStyle = '#b5b0a6';
  c.fillRect(cx - 5, cy - 15, 11, 18);
  c.fillStyle = '#c9c4ba';
  c.fillRect(cx - 5, cy - 15, 3, 18);
  // 顶盘（上宽下窄）
  c.fillStyle = OUT;
  c.fillRect(cx - 11, cy - 21, 23, 5);
  c.fillStyle = '#d2cdc2';
  c.fillRect(cx - 10, cy - 20, 21, 3);
  // 水流（从上往下 3 道细线）
  c.fillStyle = '#9fe0f4';
  c.fillRect(cx - 8, cy - 17, 2, 10);
  c.fillRect(cx - 1, cy - 17, 2, 12);
  c.fillRect(cx + 6, cy - 17, 2, 10);
}

/* ---------------- 小镇里"会动"的东西 ---------------- */

/**
 * 烟、灯笼、井水、喷泉水花。
 * 这些必须在**动态层**逐帧画——底图只在换季/换场景时重绘一次。
 */
function drawTownAnimated(c: Ctx, nowMs: number) {
  // B3 修正：动态层位置也来自 ASCII 地图（F=铁匠 I=酒馆），不再用旧坐标
  const townBuildings = mapBuildings('town');
  // ── 铁匠铺烟囱的烟：4 团错开上升、摆动、扩散、变淡 ──
  for (const b of townBuildings) {
    if (b.ch !== 'F') continue;
    const x = b.x * TILE, y = b.y * TILE, w = b.w * TILE;
    const chX = x + w - 26;
    for (let i = 0; i < 4; i++) {
      const t = ((nowMs / 2600) + i * 0.25) % 1;
      const sway = Math.sin(t * Math.PI * 2.2 + i * 1.7) * (2 + t * 10);
      const sx = chX + 6 + sway;
      const sy = y - 14 - t * 48;
      const rr = 3 + t * 7;
      const a = 0.42 * (1 - t) * (1 - t);
      c.fillStyle = `rgba(198,198,192,${a})`;
      c.beginPath(); c.arc(sx, sy, rr, 0, Math.PI * 2); c.fill();
    }
  }

  // ── 酒馆灶房的炊烟：比铁匠铺更淡更慢（做饭的烟，不是炉火） ──
  // 烟囱位置与静态层 case 'I' 的 chX 一致：x + w*0.70，顶在 roofTop-14
  for (const b of townBuildings) {
    if (b.ch !== 'I') continue;
    const x = b.x * TILE, y = b.y * TILE, w = b.w * TILE, h = b.h * TILE;
    const form = TOWN_FORMS.I;
    const roofTop = y + 4;
    const roofBot = y + Math.round(h * form.roofRatio);
    const chX = x + Math.round(w * 0.70);
    const chTop = Math.max(y + 1, roofTop - 14);
    for (let i = 0; i < 4; i++) {
      const t = ((nowMs / 3400) + i * 0.25) % 1;
      const sway = Math.sin(t * Math.PI * 1.8 + i * 2.1) * (2 + t * 9);
      const sx = chX + 7 + sway;
      const sy = chTop - 6 - t * 44;
      const rr = 2.5 + t * 6.5;
      const a = 0.26 * (1 - t) * (1 - t);
      c.fillStyle = `rgba(210,208,202,${a})`;
      c.beginPath(); c.arc(sx, sy, rr, 0, Math.PI * 2); c.fill();
    }
    void roofBot;
  }

  // ── 酒馆灯笼的光晕：双频正弦模拟"跳动" ──
  // 光晕必须跟着**灯体**走：灯体在静态层 drawBuildingFeature 的 case 'I' 里，
  // 位置是门口两侧、doorY-18 附近。旧实现用 0.52 的屋顶比例（实际 0.34），
  // 算出来的光晕浮在墙中间，和灯体对不上。
  for (const b of townBuildings) {
    if (b.ch !== 'I') continue;
    const scene = 'town';
    const door = mapDoors(scene).find(
      (d) => d.x >= b.x && d.x < b.x + b.w && d.y >= b.y && d.y < b.y + b.h
    );
    const x = b.x * TILE, y = b.y * TILE, w = b.w * TILE, h = b.h * TILE;
    const form = TOWN_FORMS.I;
    const roofH = Math.round(h * form.roofRatio);
    const wallTop = y + roofH;
    const wallBot = y + h - 10;
    const wallH = wallBot - wallTop;
    const sideW = Math.max(5, Math.round(TILE * 0.2));
    const doorW = Math.min(Math.round(w * 0.16), 42);
    const doorH = Math.min(Math.round(wallH * 0.56), 46);
    const doorX = door ? x + (door.x - b.x) * TILE + Math.round((TILE - doorW) / 2)
                       : x + Math.round(w / 2 - doorW / 2);
    const doorY = wallBot - doorH - 2;

    const flick = 0.5 + 0.5 * Math.sin(nowMs / 163) * Math.sin(nowMs / 71 + 1.3);
    // 灯笼挂在雨篷下沿：canY = doorY-12 → 灯心 ly = canY+4+7+3
    const canY = doorY - 12;
    for (const side of [-1, 1]) {
      const lx = doorX + (side < 0 ? -12 : doorW + 7) + 5;   // 灯体中心
      const ly = canY + 4 + 7 + 3;
      const g = c.createRadialGradient(lx, ly, 1, lx, ly, 26);
      g.addColorStop(0, `rgba(255,198,104,${0.26 + flick * 0.24})`);
      g.addColorStop(0.55, `rgba(255,180,90,${0.09 + flick * 0.09})`);
      g.addColorStop(1, 'rgba(255,180,90,0)');
      c.fillStyle = g;
      c.beginPath(); c.arc(lx, ly, 26, 0, Math.PI * 2); c.fill();
      // 灯芯
      c.fillStyle = `rgba(255,240,190,${0.40 + flick * 0.45})`;
      c.beginPath(); c.ellipse(lx, ly, 2.2, 3.2, 0, 0, Math.PI * 2); c.fill();
    }
    void sideW;
  }

  // ── 水井：水面微光 + 绳与桶轻轻摆 ──（新地图镇子已无水井，跳过）
  if (false) {
    const wl = TOWN_WELL;
    const x = wl.x * TILE, y = wl.y * TILE;
    const cx = x + wl.w * TILE / 2;
    const cy = y + wl.h * TILE / 2;

    // 井水的反光（井口里一圈）
    const glint = (Math.sin(nowMs / 900) + 1) / 2;
    c.strokeStyle = `rgba(150,200,232,${0.20 + glint * 0.32})`;
    c.lineWidth = 1.4;
    c.beginPath();
    c.ellipse(cx, cy + 4, 12 + glint * 4, 5.5 + glint * 2, 0, 0, Math.PI * 2);
    c.stroke();

    // 吊桶与绳（绳随桶摆）
    const sway = Math.sin(nowMs / 1500) * 2.4;
    const bx = cx + sway;
    const byTop = y - 20;
    const byBottom = cy - 8;
    c.strokeStyle = '#c9b896'; c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(cx, byTop);
    c.quadraticCurveTo((cx + bx) / 2, (byTop + byBottom) / 2 + 2, bx, byBottom);
    c.stroke();
    // 桶
    c.fillStyle = '#7a5434';
    c.fillRect(bx - 7, byBottom, 14, 12);
    c.fillStyle = '#9a7248';
    c.fillRect(bx - 7, byBottom, 14, 2);
    c.fillStyle = '#5a3c22';
    c.fillRect(bx - 7, byBottom + 5, 14, 1);
    c.fillStyle = 'rgba(0,0,0,.18)';
    c.fillRect(bx - 7, byBottom + 10, 14, 2);
  }

  // ── 广场喷泉：涟漪 + 水柱 + 溅落的水珠 ──
  {
    const f = TOWN_FOUNTAIN;
    const x = f.x * TILE, y = f.y * TILE, w = f.w * TILE, h = f.h * TILE;
    const cx = x + w / 2;
    const wy = y + h * 0.58;
    const t = Math.sin(nowMs / 600) * 0.5 + 0.5;

    // 三道涟漪（向外扩、渐淡）
    for (let i = 0; i < 3; i++) {
      const phase = ((nowMs / 2200) + i / 3) % 1;
      const rr = 9 + phase * 22;
      c.strokeStyle = `rgba(255,255,255,${0.30 * (1 - phase)})`;
      c.lineWidth = 1.4;
      c.beginPath(); c.ellipse(cx, wy, rr, rr * 0.68, 0, 0, Math.PI * 2); c.stroke();
    }

    // 水柱（高度随时间微变）
    const pulse = 0.72 + 0.28 * Math.sin(nowMs / 430);
    const colTop = y + h * 0.10;
    c.fillStyle = 'rgba(184,232,246,.68)';
    c.fillRect(cx - 2, colTop, 4, h * 0.22 * pulse);
    // 柱顶的水团
    c.fillStyle = `rgba(210,242,252,${0.62 + t * 0.2})`;
    c.beginPath(); c.arc(cx, colTop, 3.2 + pulse, 0, Math.PI * 2); c.fill();

    // 溅落的水珠：向外抛、落下
    for (let i = 0; i < 6; i++) {
      const ph = ((nowMs / 1100) + i / 6) % 1;
      const ang = (i / 6) * Math.PI * 2 + nowMs / 2600;
      const dx = Math.cos(ang) * (5 + ph * 17);
      const dy = -Math.sin(ph * Math.PI) * 11 + ph * 20;
      c.fillStyle = `rgba(214,242,252,${0.55 * (1 - ph)})`;
      c.beginPath();
      c.arc(cx + dx, colTop + dy, 1.5, 0, Math.PI * 2);
      c.fill();
    }
  }
}

/* ---------------- 动物 ---------------- */

function drawAnimal(c: Ctx, a: Animal, nowMs: number, pos?: { x: number; y: number }) {
  const px = pos ? pos.x : a.x;
  const py = pos ? pos.y : a.y;
  const bob = a.moving && !pos ? Math.sin(nowMs / 120 + px) * 1.2 : 0;
  const x = px, y = py + bob;
  const faceLeft = a.dir === 'left';
  // 幼崽整体缩小
  const scale = a.adult ? 1 : 0.62;

  softShadow(c, x, py + 2, (a.kind === 'cow' ? 15 : 9) * scale, 3.6 * scale, 0.28);

  c.save();
  c.translate(x, y);
  if (faceLeft) c.scale(-1, 1);
  if (scale !== 1) c.scale(scale, scale);

  const white = MAT.white;

  if (a.kind === 'chicken') {
    // 尾（先画，压在身体后）
    c.fillStyle = shift(white.base, -40);
    c.beginPath(); c.moveTo(-7, -11); c.lineTo(-14, -16); c.lineTo(-6, -14); c.closePath(); c.fill();
    c.fillStyle = shift(white.base, -14);
    c.beginPath(); c.moveTo(-8, -10); c.lineTo(-13, -15); c.lineTo(-7, -13); c.closePath(); c.fill();

    // 身体：描边 + 本体 + 受光
    c.fillStyle = white.line;
    c.beginPath(); c.ellipse(0, -8, 10, 8, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = white.base;
    c.beginPath(); c.ellipse(0, -8, 9, 7, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = white.hi;
    c.beginPath(); c.ellipse(-2, -11, 5.5, 4, -0.3, 0, Math.PI * 2); c.fill();

    // 头
    c.fillStyle = white.line;
    c.beginPath(); c.arc(7, -14, 6, 0, Math.PI * 2); c.fill();
    c.fillStyle = white.base;
    c.beginPath(); c.arc(7, -14, 5, 0, Math.PI * 2); c.fill();
    c.fillStyle = white.hi;
    c.beginPath(); c.arc(5.5, -16, 2.4, 0, Math.PI * 2); c.fill();

    // 冠
    c.fillStyle = '#b8352c';
    c.fillRect(4, -21, 4, 5);
    c.fillStyle = '#d94f43';
    c.fillRect(5, -20, 3, 4); c.fillRect(8, -21, 3, 5);
    c.fillStyle = '#ec7a6a';
    c.fillRect(5, -20, 3, 1); c.fillRect(8, -21, 3, 1);

    // 喙
    c.fillStyle = '#b87a24';
    c.beginPath(); c.moveTo(11, -15); c.lineTo(17, -13); c.lineTo(11, -11); c.closePath(); c.fill();
    c.fillStyle = '#e8a13c';
    c.beginPath(); c.moveTo(11, -14); c.lineTo(16, -13); c.lineTo(11, -12); c.closePath(); c.fill();

    // 眼（带高光）
    c.fillStyle = '#3d2b1f'; c.fillRect(8, -16, 3, 3);
    c.fillStyle = 'rgba(255,255,255,.85)'; c.fillRect(8, -16, 1, 1);

    // 腿
    c.strokeStyle = '#b87a24'; c.lineWidth = 2.4;
    const step = a.moving ? Math.sin(nowMs / 100) * 2 : 0;
    c.beginPath(); c.moveTo(-2, -2); c.lineTo(-2 + step, 2); c.moveTo(3, -2); c.lineTo(3 - step, 2); c.stroke();
    c.strokeStyle = '#e8a13c'; c.lineWidth = 1.4;
    c.beginPath(); c.moveTo(-2, -2); c.lineTo(-2 + step, 2); c.moveTo(3, -2); c.lineTo(3 - step, 2); c.stroke();
  } else if (a.kind === 'sheep') {
    // 羊：蓬松的云朵状羊毛（毛越长越蓬）
    const fluffy = Math.min(1, (a.wool ?? 0) / 100);
    const r = 9 + fluffy * 5;
    const puffs: Array<[number, number, number]> = [
      [-8, -10, r], [2, -13, r * 1.05], [10, -9, r * 0.9], [-2, -6, r * 0.95], [6, -5, r * 0.85]
    ];
    // 描边层
    c.fillStyle = '#b8ac98';
    for (const [dx, dy, rr] of puffs) {
      c.beginPath(); c.arc(dx, dy, rr + 1.2, 0, Math.PI * 2); c.fill();
    }
    // 本体
    c.fillStyle = '#f7f4ec';
    for (const [dx, dy, rr] of puffs) {
      c.beginPath(); c.arc(dx, dy, rr, 0, Math.PI * 2); c.fill();
    }
    // 左上受光
    c.fillStyle = '#fffdf7';
    c.beginPath(); c.arc(-6, -14, r * 0.55, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(3, -16, r * 0.45, 0, Math.PI * 2); c.fill();
    // 头
    c.fillStyle = '#c4b49c';
    c.beginPath(); c.ellipse(15, -14, 7, 6, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#e8ded0';
    c.beginPath(); c.ellipse(15, -14, 6, 5, 0, 0, Math.PI * 2); c.fill();
    // 耳朵
    c.fillStyle = '#d9cbb8';
    c.beginPath(); c.ellipse(11, -19, 3, 2, -0.5, 0, Math.PI * 2); c.fill();
    // 眼
    c.fillStyle = '#3d2b1f'; c.fillRect(16, -16, 2, 2);
    // 腿
    c.fillStyle = '#cfc2b0';
    const sstep = a.moving ? Math.sin(nowMs / 160) * 2 : 0;
    c.fillRect(-8, -4 + sstep * 0.3, 3, 6);
    c.fillRect(-2, -4 - sstep * 0.3, 3, 6);
    c.fillRect(5, -4 + sstep * 0.3, 3, 6);
    c.fillRect(10, -4 - sstep * 0.3, 3, 6);
  } else {
    // 牛：描边 + 本体 + 受光
    c.fillStyle = '#b0a894';
    c.beginPath(); c.ellipse(0, -12, 17, 11, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#f7f2e8';
    c.beginPath(); c.ellipse(0, -12, 16, 10, 0, 0, Math.PI * 2); c.fill();
    // 背部受光
    c.fillStyle = '#fffdf7';
    c.beginPath(); c.ellipse(-3, -16, 10, 4.5, -0.15, 0, Math.PI * 2); c.fill();
    // 斑
    c.fillStyle = '#4a3a30';
    c.beginPath(); c.ellipse(-6, -14, 5, 4, 0.4, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.ellipse(5, -9, 4, 3, -0.3, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#65524a';
    c.beginPath(); c.ellipse(-6, -15, 2.4, 1.8, 0.4, 0, Math.PI * 2); c.fill();
    // 头
    c.fillStyle = '#b0a894';
    c.beginPath(); c.ellipse(15, -16, 8, 7, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#f7f2e8';
    c.beginPath(); c.ellipse(15, -16, 7, 6, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fffdf7';
    c.beginPath(); c.ellipse(13, -19, 3.4, 2.2, -0.3, 0, Math.PI * 2); c.fill();
    // 鼻子
    c.fillStyle = '#c99880';
    c.beginPath(); c.ellipse(18, -13, 4.4, 3.4, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#a87860';
    c.fillRect(16, -14, 1, 1); c.fillRect(20, -14, 1, 1);
    // 角 / 耳
    c.fillStyle = '#a8946a';
    c.fillRect(11, -24, 4, 5); c.fillRect(17, -24, 4, 5);
    c.fillStyle = '#d0bc90';
    c.fillRect(12, -23, 2, 3); c.fillRect(18, -23, 2, 3);
    // 眼（带高光）
    c.fillStyle = '#3d2b1f'; c.fillRect(13, -19, 3, 3);
    c.fillStyle = 'rgba(255,255,255,.85)'; c.fillRect(13, -19, 1, 1);
    // 腿
    c.fillStyle = '#c9bda6';
    const step = a.moving ? Math.sin(nowMs / 140) * 2 : 0;
    c.fillRect(-11, -4 + step * 0.3, 5, 7);
    c.fillRect(-3, -4 - step * 0.3, 5, 7);
    c.fillRect(4, -4 + step * 0.3, 5, 7);
    c.fillRect(10, -4 - step * 0.3, 4, 6);
    // 乳房
    c.fillStyle = '#e8b8a0';
    c.beginPath(); c.ellipse(-2, -3, 4, 3, 0, 0, Math.PI * 2); c.fill();
  }
  c.restore();

  // 状态提示
  const def = ANIMAL_DEFS[a.kind];
  const tall = a.kind === 'cow' ? 34 : a.kind === 'sheep' ? 36 : 26;
  if (a.pregnantDays > 0) {
    // 怀孕：飘一颗心
    c.fillStyle = '#e06080';
    c.font = `${13 + Math.sin(nowMs / 400) * 1.5}px serif`;
    c.fillText('♥', x - 5, y - tall + 4);
  } else if (!a.adult) {
    // 幼崽：标个小小的「幼」
    c.fillStyle = 'rgba(80,120,180,.9)';
    c.font = 'bold 10px "PingFang SC",sans-serif';
    c.fillText('幼', x - 5, y - tall * 0.6);
  } else if (isProductReady(a)) {
    c.font = '13px serif';
    c.fillText(def.productIcon, x - 6, y - tall + Math.sin(nowMs / 300) * 2);
  } else if (!a.fedToday) {
    c.fillStyle = 'rgba(200,80,60,.9)';
    c.font = 'bold 12px sans-serif';
    c.fillText('!', x - 2, y - (tall - 2));
  }
}

/* ---------------- 主绘制 ---------------- */

export function render(state: GameState, dt: number, nowMs: number) {
  if (!ctx) return;

  // 相机：室内固定居中（B5），室外跟随玩家并限制在场景边界内
  const { w: sw, h: sh } = sceneSize();
  const camIndoor = isIndoor(getScene());
  const targetCamX = camIndoor ? (sw * TILE - VIEW_W) / 2 : state.player.x - VIEW_W / 2;
  const targetCamY = camIndoor ? (sh * TILE - VIEW_H) / 2 : state.player.y - VIEW_H / 2;
  const maxX = Math.max(0, sw * TILE - VIEW_W);
  const maxY = Math.max(0, sh * TILE - VIEW_H);
  camX += (Math.max(0, Math.min(maxX, targetCamX)) - camX) * Math.min(1, dt * 9);
  camY += (Math.max(0, Math.min(maxY, targetCamY)) - camY) * Math.min(1, dt * 9);
  const ox = Math.round(-camX);
  const oy = Math.round(-camY);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = pal.grass;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  // 静态底图
  ctx.drawImage(base, Math.round(camX), Math.round(camY), VIEW_W, VIEW_H, 0, 0, VIEW_W, VIEW_H);

  ctx.save();
  ctx.translate(ox, oy);

  const sceneId = state.scene;
  const indoor = isIndoor(sceneId);

  // 耕地与作物（只在农场；未解锁的地块不画）
  if (sceneId === 'farm') {
    for (let i = 0; i < state.plots.length; i++) {
      if (!areaUnlocked(plotAreaOf(i), state.farmUnlocked)) continue;
      const { tx, ty } = plotTileOf(i);
      drawPlot(ctx, state.plots[i], tx * TILE, ty * TILE, nowMs);
    }
    drawWaterShimmer(ctx, nowMs);
  }
  // 镇子里会动的东西（烟、灯笼、喷泉）：必须在动态层，否则永远静止。
  // 以前这段误挂在 farm 分支下，镇子里反而看不到烟和灯火。
  if (sceneId === 'town') drawTownAnimated(ctx, nowMs);

  // 需要按 y 排序的实体
  interface Entity { y: number; draw: () => void }
  const ents: Entity[] = [];

  if (!indoor) {
    // 资源节点按场景隔离：农场节点（树桩/果树/岩石）只在农场画，
    // 矿点（key 以 m 开头）只在矿洞画。之前不分场景，树会跟到镇子/山林里。
    if (sceneId === 'farm' || sceneId === 'mine') {
      for (const node of state.nodes) {
        if (node.hp <= 0 && node.regrowDay <= 0) continue;
        if (node.key.startsWith('m') !== (sceneId === 'mine')) continue;
        ents.push({
          y: node.ty * TILE + TILE,
          draw: () => drawNode(ctx, node, nowMs)
        });
      }
    }

    // 出货箱/订购箱/加工设施都属于农场，只在 farm 场景绘制（草场/镇子/山林不该出现）
    if (sceneId === 'farm') {
      for (const o of OBJECTS) {
        // 井/信箱的静态像素图已由 drawTile 按地图字符画好，这里只补交互物其实体绘制
        if (o.kind === 'well' || o.kind === 'mailbox') continue;
        ents.push({
          y: o.ty * TILE + TILE,
          draw: () => drawObject(ctx, o.kind, o.tx * TILE, o.ty * TILE, nowMs)
        });
      }

      // B13：可放置设施（2×2）
      for (const f of state.facilities ?? []) {
        ents.push({
          y: (f.ty + 2) * TILE,
          draw: () => drawFacility(ctx, f.kind, f.tx * TILE, f.ty * TILE)
        });
      }
    }

    // D5：草场——动物按放牧位排布（只做在场状态，不寻路）
    if (sceneId === 'pasture') {
      const graze = state.animals.filter((a) => a.adult);
      graze.forEach((a, i) => {
        const pos = grazingPos(a.kind, i);
        ents.push({ y: pos.y + 2, draw: () => drawAnimal(ctx, a, nowMs, pos) });
      });
    } else if (sceneId === 'farm') {
      // 动物坐标是农场像素坐标，只在农场画；镇子/山林里画出来会变成"随机位置的鸡"
      for (const a of state.animals) {
        ents.push({ y: a.y + 2, draw: () => drawAnimal(ctx, a, nowMs) });
      }
    }

    // 村民坐标是镇子像素坐标，只在镇子画
    if (sceneId === 'town') {
      for (const v of state.villagers ?? []) {
        if (v.active === false) continue;
        ents.push({ y: v.y + 2, draw: () => drawVillager(ctx, v, nowMs) });
      }
    }
  } else {
    // 室内：只显示住在这个棚里的动物，位置按序号排布
    const dwellers = state.animals.filter((a) => sceneOfAnimal(a.kind) === sceneId);
    dwellers.forEach((a, i) => {
      const pos = indoorAnimalPos(sceneId as 'coop' | 'barn', i);
      ents.push({ y: pos.y + 2, draw: () => drawAnimal(ctx, a, nowMs, pos) });
    });
  }

  ents.push({
    y: state.player.y + 2,
    draw: () => drawFarmer(ctx, state.player.x, state.player.y, state.player.dir, state.player.walkT, state.player.moving, nowMs)
  });

  ents.sort((a, b) => a.y - b.y);
  for (const e of ents) e.draw();

  // 交互提示
  drawPrompt(ctx, state, nowMs);

  // 粒子 / 飘字
  updateAndDrawParticles(ctx, dt);
  updateAndDrawFloats(ctx, dt);

  ctx.restore();

  // 季节色罩 → 昼夜 → 降水（室内只有昼夜，没有雨雪）
  if (!indoor) drawSeasonTint(ctx);
  drawDayNight(ctx, state);
  if (!indoor) {
    if (state.weather === 'rain') drawRain(ctx, nowMs);
    else if (state.weather === 'snow') drawSnow(ctx, nowMs);
  } else {
    // 窗户的天光画在昼夜之后——夜里它就是房间里唯一的亮处
    ctx.save();
    ctx.translate(-camX, -camY);
    drawIndoorWindowLight(ctx, sceneId, state.time, state.weather);
    ctx.restore();
  }

  // 小地图（屏幕坐标，最后画，盖在所有效果之上）
  if (!indoor) drawMinimap(ctx, state);
}

/* ---------------- 小地图 ---------------- */

/** 小地图：整张地图的 2px 缩略图 + 玩家位置 + 当前视口框。像素风硬边。 */
function drawMinimap(c: Ctx, state: GameState): void {
  const CELL = 2;                       // 每格 2px
  const { w: mapW, h: mapH } = sceneSize();
  const mw = mapW * CELL;
  const mh = mapH * CELL;
  const pad = 4;
  const bw = mw + pad * 2;              // 148
  const bh = mh + pad * 2 + 10;         // 58（底部留标签）
  const bx = VIEW_W - bw - 10;          // 右上角留 10px
  const by = 10;

  // 外框：硬边深色 + 浅色描边
  c.fillStyle = '#2b2418';
  c.fillRect(bx, by, bw, bh);
  c.fillStyle = '#6b5a3c';
  c.fillRect(bx, by, bw, 1);
  c.fillRect(bx, by + bh - 1, bw, 1);
  c.fillRect(bx, by, 1, bh);
  c.fillRect(bx + bw - 1, by, 1, bh);

  const mx = bx + pad, my = by + pad;

  // 地形色：按 tile 分类，全部实心色块（不用半透明）
  const tileColor = (t: number): string => {
    switch (t) {
      case T.WATER: return '#4a93b8';
      case T.SAND: return '#e8d29c';
      case T.ROCK: return '#9a8e78';
      case T.SOIL: return '#8a6a44';
      case T.PATH: return '#c9b48d';
      case T.TREE:
      case T.HEDGE: return '#3f6b36';
      case T.FLOWER: return '#a8dd85';
      case T.WALL:
      case T.ROOF:
      case T.DOOR: return '#8a6b52';
      default: return pal.grassDark;
    }
  };
  for (let ty = 0; ty < mapH; ty++) {
    for (let tx = 0; tx < mapW; tx++) {
      c.fillStyle = tileColor(tileAt(tx, ty));
      c.fillRect(mx + tx * CELL, my + ty * CELL, CELL, CELL);
    }
  }

  // 当前视口框：由 camX/camY 换算（两者是地图像素坐标）
  const vx = mx + Math.floor(camX / TILE) * CELL;
  const vy = my + Math.floor(camY / TILE) * CELL;
  const vw = Math.ceil(VIEW_W / TILE) * CELL;
  const vh = Math.ceil(VIEW_H / TILE) * CELL;
  c.fillStyle = '#ffffff';
  c.fillRect(vx, vy, vw, 1);
  c.fillRect(vx, vy + vh - 1, vw, 1);
  c.fillRect(vx, vy, 1, vh);
  c.fillRect(vx + vw - 1, vy, 1, vh);

  // 玩家：3x3 亮点（黄芯 + 深描边），位置按像素坐标换算
  const px = mx + Math.floor(state.player.x / TILE) * CELL;
  const py = my + Math.floor(state.player.y / TILE) * CELL;
  c.fillStyle = '#2b2418';
  c.fillRect(px - 1, py - 1, 5, 5);
  c.fillStyle = '#ffe45c';
  c.fillRect(px, py, 3, 3);
  c.fillStyle = '#fffbe0';
  c.fillRect(px, py, 1, 1);

  // 底部标签：区域名（农场 / 小镇）
  c.fillStyle = '#e8dcc0';
  // 用小方块暗示文字（真正文字在 DOM HUD 里已有），这里画一个方位标识：
  // 左端一个绿点代表农场，右端一个蓝点代表小镇
  c.fillStyle = '#6ba84d';
  c.fillRect(mx, my + mh + 3, 3, 3);
  c.fillStyle = '#4a93b8';
  c.fillRect(mx + mw - 3, my + mh + 3, 3, 3);
}

/* ---------------- 耕地 ---------------- */

function drawPlot(c: Ctx, plot: Plot, x: number, y: number, nowMs: number) {
  const cx = x + TILE / 2;

  if (plot.tilled) {
    const sh = plot.watered ? MAT.soilWet : MAT.soil;
    const ix = Math.round(x), iy = Math.round(y);
    // 外沿（略深，形成田埂）
    c.fillStyle = sh.line;
    c.fillRect(ix + 1, iy + 1, TILE - 2, TILE - 2);
    // 土面
    c.fillStyle = sh.base;
    c.fillRect(ix + 3, iy + 3, TILE - 6, TILE - 6);
    // 细碎土粒：让耕地也有"土"的质感，而不是一块纯色板
    for (let k = 0; k < 14; k++) {
      const r1 = hash(ix * 5 + k * 11, iy * 7 + k * 13);
      const r2 = hash(iy * 11 + k * 17, ix * 13 + k * 19);
      c.fillStyle = r1 > 0.5 ? sh.hi : sh.dark;
      c.fillRect(ix + 4 + Math.floor(r1 * (TILE - 10)), iy + 4 + Math.floor(r2 * (TILE - 10)), 2, 2);
    }
    // 垄沟：4 条（间距 8px），暗槽 2px + 上沿 1px 高光，沟更深才看得出是"翻过的地"
    for (let i = 0; i < 4; i++) {
      const gy = iy + 9 + i * 8;
      c.fillStyle = sh.dark;
      c.fillRect(ix + 5, gy, TILE - 10, 2);
      c.fillStyle = sh.hi;
      c.fillRect(ix + 5, gy - 1, TILE - 10, 1);
    }
    if (plot.watered) {
      // 湿润：整体压暗一档 + 冷色反光（湿土比干土明显更深）
      c.fillStyle = 'rgba(30,45,70,.16)';
      c.fillRect(ix + 3, iy + 3, TILE - 6, TILE - 6);
      c.fillStyle = 'rgba(140,210,240,.10)';
      c.fillRect(ix + 3, iy + 3, TILE - 6, TILE - 6);
    }
  } else {
    // 未开垦的荒地：细碎土粒 + 小石子 + 稀疏枯草
    // 关键：**不画大色块**——大块浅色矩形看起来像贴了便签纸，不是土。
    // 土靠"密而碎的 2~4px 颗粒"读出来。
    const ix = Math.round(x), iy = Math.round(y);
    const D = {
      base: '#8f7550',   // 干土褐（比水泥灰更黄更暖）
      grain: '#a3875c',  // 亮颗粒
      grain2: '#7a6240', // 暗颗粒
      stone: '#a9a094',  // 小石子
      stoneLo: '#857d72',
      crack: '#6b5738',
      edge: '#5c4a30'
    };
    // 底土
    c.fillStyle = D.base;
    c.fillRect(ix + 1, iy + 1, TILE - 2, TILE - 2);
    // 碎土粒：每格 ~26 颗 2~3px 的硬边颗粒，两种明暗交替（确定性哈希）
    for (let k = 0; k < 26; k++) {
      const r1 = hash(ix * 3 + k * 7, iy * 5 + k * 11);
      const r2 = hash(iy * 7 + k * 13, ix * 11 + k * 17);
      const r3 = hash(ix + k * 23, iy + k * 29);
      const gx = ix + 2 + Math.floor(r1 * (TILE - 5));
      const gy = iy + 2 + Math.floor(r2 * (TILE - 5));
      const sz = r3 > 0.72 ? 3 : 2;
      c.fillStyle = r3 > 0.5 ? D.grain : D.grain2;
      c.fillRect(gx, gy, sz, sz);
    }
    // 小石子：0~2 颗，带受光顶边
    for (let k = 0; k < 2; k++) {
      const r = hash(ix * 13 + k * 31, iy * 17 + k * 37);
      if (r < 0.55) continue;
      const sx3 = ix + 4 + Math.floor(r * (TILE - 12));
      const sy3 = iy + 4 + Math.floor(hash(iy + k * 41, ix + k * 43) * (TILE - 12));
      const w3 = 3 + (k % 2);
      c.fillStyle = D.stoneLo;
      c.fillRect(sx3, sy3 + 1, w3, 2);
      c.fillStyle = D.stone;
      c.fillRect(sx3, sy3, w3, 2);
      c.fillStyle = '#c4bcb0';
      c.fillRect(sx3, sy3, w3, 1);
    }
    // 干裂纹：一两条细短折线（单像素）
    for (let k = 0; k < 2; k++) {
      const r = hash(ix * 19 + k * 47, iy * 23 + k * 53);
      if (r < 0.5) continue;
      const sx2 = ix + 5 + Math.floor(r * (TILE - 16));
      const sy2 = iy + 8 + Math.floor(hash(iy + k * 59, ix + k * 61) * (TILE - 16));
      const len = 4 + Math.floor(r * 4);
      c.fillStyle = D.crack;
      for (let i = 0; i < len; i++) c.fillRect(sx2 + i, sy2 + (i % 3 === 0 ? 1 : 0), 1, 1);
    }
    // 稀疏枯草：0~1 根，颜色偏干黄
    const gr = hash(ix * 71, iy * 73);
    if (gr > 0.7) {
      const gx2 = ix + 8 + Math.floor(gr * (TILE - 18));
      const gy2 = iy + 12 + Math.floor(hash(iy * 79, ix * 83) * (TILE - 20));
      c.fillStyle = '#8a8a52';
      c.fillRect(gx2, gy2, 1, 4);
      c.fillStyle = '#a09b62';
      c.fillRect(gx2, gy2, 1, 1);
      c.fillRect(gx2 - 1, gy2 + 1, 1, 1);
      c.fillRect(gx2 + 1, gy2 + 2, 1, 1);
    }
    // 田埂外框
    c.fillStyle = D.edge;
    c.fillRect(ix, iy, TILE, 1);
    c.fillRect(ix, iy + TILE - 1, TILE, 1);
    c.fillRect(ix, iy, 1, TILE);
    c.fillRect(ix + TILE - 1, iy, 1, TILE);
  }

  if (plot.crop) {
    drawCrop(c, cx, y + TILE - 6, plot, plot.crop, nowMs);
  }
}

/* ---------------- 作物（像素风） ----------------
 * 硬规则：只用整数坐标 fillRect，禁止 arc / ellipse / stroke / 浮点坐标。
 * 每个阶段都要有 base/hi/lo 三档明暗与 1px 细节（叶脉、高光点）。
 */

/** 圆果：逐行填出一颗硬边圆（半径 r，整数像素），带暗边与左上高光 */
function pxFruit(c: Ctx, cx: number, cy: number, r: number, color: string): void {
  const dark = shift(color, -52);
  // 1) 先铺 1px 暗底：每行把圆**左右各扩 1px**（dy=±r 时只扩 0，避免上下冒出孤立块）
  for (let dy = -r; dy <= r; dy++) {
    const hw = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
    if (hw <= 0) continue;
    c.fillStyle = dark;
    c.fillRect(cx - hw - 1, cy + dy, hw * 2 + 3, 1);
  }
  // 顶/底两行单独补 1px 宽的点，形成收口
  for (const dy of [-r, r]) {
    const hw = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
    if (hw > 0) continue;
    c.fillStyle = dark;
    c.fillRect(cx, cy + dy, 1, 1);
  }
  // 2) 再盖上主体（比暗底小 1px，于是只剩外圈 1px 是暗色）
  for (let dy = -r; dy <= r; dy++) {
    const hw = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
    c.fillStyle = color;
    c.fillRect(cx - hw, cy + dy, hw * 2 + 1, 1);
  }
  // 左上高光（实心小色块，不用半透明椭圆）
  c.fillStyle = shift(color, 40);
  c.fillRect(cx - Math.floor(r * 0.55), cy - Math.floor(r * 0.65), Math.max(2, Math.floor(r * 0.5)), 2);
  // 最亮点 1px
  c.fillStyle = '#fffdf0';
  c.fillRect(cx - Math.floor(r * 0.5), cy - Math.floor(r * 0.6), 1, 1);
}

/** 叶片：一片斜向的硬边叶子（朝 dir 侧），叶脉一条 1px 亮线 */
function pxLeaf(c: Ctx, x: number, y: number, len: number, dir: -1 | 1, color: string): void {
  const w = Math.max(3, Math.round(len * 0.55));
  const dark = shift(color, -34);
  const hi = shift(color, 34);
  for (let i = 0; i < len; i++) {
    const t = i / Math.max(1, len - 1);
    // 泪滴形：根部窄 → 1/3 处最宽 → 尖端收成 1px
    const half = Math.max(0, Math.round(w * Math.pow(t, 0.6) * (1 - t * 0.8)));
    const px = x + dir * i;
    if (half === 0) {
      c.fillStyle = color;
      c.fillRect(px, y, 1, 1);
      continue;
    }
    // 本体（暗色打底，整体比描边方案更实）
    c.fillStyle = dark;
    c.fillRect(px, y - half, 1, half * 2 + 1);
    // 内部亮面：偏上，留出下方暗边
    c.fillStyle = color;
    c.fillRect(px, y - half + 1, 1, Math.max(1, half * 2 - 1));
    // 顶部 1px 受光
    if (i % 3 === 0) {
      c.fillStyle = hi;
      c.fillRect(px, y - half + 1, 1, 1);
    }
  }
  // 叶脉：一条 1px 亮线从根部指向叶尖
  c.fillStyle = hi;
  for (let i = 1; i < len - 1; i++) {
    c.fillRect(x + dir * i, y, 1, 1);
  }
}

/** 茎：2px 宽的硬边竖线（可带轻微弯折，但端点都在整数像素上） */
function pxStem(c: Ctx, x: number, yBottom: number, h: number, lean: number, color: string): void {
  const steps = Math.max(1, h);
  const dark = shift(color, -44);
  const hi = shift(color, 30);
  for (let i = 0; i < steps; i++) {
    const off = Math.round((lean * i) / steps);
    // 左侧暗边 1px + 主体 3px + 右缘暗边 1px，总共 5px，不再像牙签
    c.fillStyle = dark;
    c.fillRect(x + off - 2, yBottom - i, 5, 1);
    c.fillStyle = color;
    c.fillRect(x + off - 1, yBottom - i, 3, 1);
    // 受光侧（左 1px）
    c.fillStyle = hi;
    c.fillRect(x + off - 1, yBottom - i, 1, 1);
    // 节：每 5px 一道横向暗纹
    if (i % 5 === 0) {
      c.fillStyle = dark;
      c.fillRect(x + off - 1, yBottom - i, 3, 1);
    }
  }
}

function drawCrop(c: Ctx, cx: number, baseY: number, plot: Plot, cropId: CropId, nowMs: number): void {
  const def = CROPS[cropId];
  const g = Math.min(1, plot.stage / def.days);
  const ready = plot.stage >= def.days;
  // 摆动量取整，避免亚像素
  const sway = Math.round(Math.sin(nowMs / 700 + cx) * (ready ? 1 : 0.5));
  const bx = Math.round(cx);
  const by = Math.round(baseY);

  // ── 刚播下：土堆 + 两片小子叶 ──
  if (plot.stage === 0) {
    c.fillStyle = '#5a3f27';
    c.fillRect(bx - 8, by - 5, 16, 4);
    c.fillStyle = '#6e4f31';
    c.fillRect(bx - 6, by - 6, 12, 3);
    c.fillStyle = '#7d5c3a';
    c.fillRect(bx - 4, by - 7, 8, 2);
    // 小芽
    c.fillStyle = shift(def.leaf, -44);
    c.fillRect(bx - 1, by - 13, 3, 7);
    c.fillStyle = def.leaf;
    c.fillRect(bx - 1, by - 13, 2, 6);
    // 两片子叶
    c.fillStyle = shift(def.leaf, 20);
    c.fillRect(bx - 5, by - 15, 4, 3);
    c.fillRect(bx + 1, by - 15, 4, 3);
    c.fillStyle = shift(def.leaf, -20);
    c.fillRect(bx - 5, by - 13, 4, 1);
    c.fillRect(bx + 1, by - 13, 4, 1);
    return;
  }

  // ── 生长中 / 成熟：高度按进度 ──
  const stemH = Math.round(8 + 26 * g);
  pxStem(c, bx + sway, by, stemH, sway * 2, def.leaf);

  // 叶片：左右各一（生长中更多、更小）
  const leafLen = Math.round(4 + 6 * g);
  const leafY = by - Math.round(stemH * 0.62);
  pxLeaf(c, bx + sway - 1, leafY, leafLen, -1, def.leaf);
  pxLeaf(c, bx + sway + 2, leafY - 3, leafLen, 1, shift(def.leaf, 10));

  if (!ready) return;

  // ── 成熟：按 crop.shape 画果实（全部整数坐标） ──
  const fy = by - Math.round(stemH * 0.5);
  switch (def.shape) {
    case 'root': {
      // 根菜（萝卜/土豆/洋葱/胡萝卜）：果实露在土面，圆胖 + 顶部叶丛
      pxFruit(c, bx, by - 5, 9, def.fruit);
      c.fillStyle = shift(def.fruit, -60);
      c.fillRect(bx - 9, by - 6, 1, 3);   // 左侧压暗
      // 顶叶
      c.fillStyle = '#4a7a3a';
      c.fillRect(bx - 1, by - 16, 2, 4);
      c.fillStyle = '#5f9a4a';
      c.fillRect(bx - 5, by - 18, 4, 3);
      c.fillRect(bx + 2, by - 18, 4, 3);
      // 土面切口
      c.fillStyle = '#4e3a22';
      c.fillRect(bx - 6, by - 1, 12, 2);
      break;
    }
    case 'round': {
      // 圆果（卷心菜/番茄）：一颗主果 + 一颗侧果
      pxFruit(c, bx - 4, fy, 8, def.fruit);
      pxFruit(c, bx + 7, fy + 5, 5, shift(def.fruit, 16));
      break;
    }
    case 'long': {
      // 长果（玉米/辣椒/茄子/小麦）：竖直硬边圆柱 + 纵向高光
      const h = 20, w = 7;
      const top = fy - 8;
      c.fillStyle = shift(def.fruit, -46);
      c.fillRect(bx + 1, top - 1, w + 2, h + 2);
      c.fillStyle = def.fruit;
      c.fillRect(bx + 2, top, w, h);
      // 纵向高光
      c.fillStyle = shift(def.fruit, 38);
      c.fillRect(bx + 3, top + 1, 2, h - 2);
      // 横纹（玉米粒感）
      c.fillStyle = shift(def.fruit, -26);
      for (let i = 0; i < 5; i++) c.fillRect(bx + 2, top + 3 + i * 4, w, 1);
      // 顶部须
      c.fillStyle = '#c9d96a';
      c.fillRect(bx + 4, top - 5, 1, 5);
      c.fillRect(bx + 6, top - 4, 1, 4);
      break;
    }
    case 'berry': {
      // 浆果（草莓）：三四颗小圆果聚在下部
      pxFruit(c, bx - 5, fy + 4, 5, def.fruit);
      pxFruit(c, bx + 4, fy + 2, 5, shift(def.fruit, 12));
      pxFruit(c, bx - 1, fy + 8, 4, shift(def.fruit, -12));
      // 籽：白色 1px 点
      c.fillStyle = '#fff6d8';
      c.fillRect(bx - 7, fy + 1, 1, 1);
      c.fillRect(bx - 3, fy + 5, 1, 1);
      c.fillRect(bx + 3, fy + 0, 1, 1);
      c.fillRect(bx + 5, fy + 4, 1, 1);
      break;
    }
    case 'gourd': {
      // 瓜类（南瓜/甜瓜）：大硬边圆 + 纵向瓜棱 + 瓜蒂
      pxFruit(c, bx, by - 9, 13, def.fruit);
      // 瓜棱（两条暗竖线）
      c.fillStyle = shift(def.fruit, -26);
      c.fillRect(bx - 5, by - 20, 2, 20);
      c.fillRect(bx + 4, by - 20, 2, 20);
      // 瓜蒂
      c.fillStyle = '#4a6a32';
      c.fillRect(bx - 2, by - 24, 4, 5);
      c.fillStyle = '#5f8a44';
      c.fillRect(bx - 1, by - 24, 2, 3);
      break;
    }
    case 'leafy': {
      // 叶菜（菠菜/西兰花）：一丛向外张开的硬边叶片
      for (const [dx, dy, len, dir] of [[-2, 0, 12, -1], [2, -2, 13, 1], [-1, -6, 10, -1], [3, -7, 9, 1]] as Array<[number, number, number, -1 | 1]>) {
        pxLeaf(c, bx + dx, by + dy - 8, len, dir, dy < -4 ? shift(def.fruit, 16) : def.fruit);
      }
      // 中心小结球（西兰花）
      c.fillStyle = shift(def.fruit, 28);
      c.fillRect(bx - 3, by - 20, 6, 4);
      break;
    }
    case 'flower': {
      // 花卉（郁金香/百合/雏菊）：直立茎 + 两片叶 + 顶部硬边花冠
      const topY = by - 30;
      // 花冠：花瓣用 1px 逐行堆出的十字/星形
      const petal = def.fruit;
      c.fillStyle = shift(petal, -42);
      c.fillRect(bx - 6, topY - 2, 13, 9);          // 外轮廓（略大）
      c.fillStyle = petal;
      c.fillRect(bx - 5, topY - 1, 11, 7);
      // 上下各突出两瓣
      c.fillStyle = shift(petal, -42);
      c.fillRect(bx - 2, topY - 5, 5, 4);
      c.fillRect(bx - 8, topY + 1, 4, 4);
      c.fillRect(bx + 5, topY + 1, 4, 4);
      c.fillStyle = petal;
      c.fillRect(bx - 1, topY - 4, 3, 3);
      c.fillRect(bx - 7, topY + 2, 3, 2);
      c.fillRect(bx + 5, topY + 2, 3, 2);
      // 花瓣高光
      c.fillStyle = shift(petal, 34);
      c.fillRect(bx - 4, topY - 1, 3, 1);
      // 花心
      c.fillStyle = '#e8b23a';
      c.fillRect(bx - 1, topY + 1, 3, 3);
      c.fillStyle = '#f5d06a';
      c.fillRect(bx - 1, topY + 1, 1, 1);
      break;
    }
  }

  // 成熟标记：地块右上角一颗黄色小星星（硬边十字，不用 arc）
  // 固定在格子右上角，不跟着各形状的果实高度飘（否则 root/gourd 会浮在半空）
  const tw = Math.sin(nowMs / 380 + cx);
  if (tw > 0.2) {
    const sx2 = bx + 13, sy2 = by - 26;
    c.fillStyle = '#ffe45c';
    c.fillRect(sx2 - 1, sy2, 3, 1);
    c.fillRect(sx2, sy2 - 1, 1, 3);
    c.fillStyle = '#fffbe0';
    c.fillRect(sx2, sy2, 1, 1);
  }
}

/* ---------------- 水波 ---------------- */

/** 农场池塘的水面波光（动态层；底图里画会永远静止） */
function drawWaterShimmer(c: Ctx, nowMs: number): void {
  const t = nowMs / 1000;
  c.fillStyle = 'rgba(255,255,255,.22)';
  for (let i = 0; i < 14; i++) {
    const px = 19 * TILE + ((i * 97) % (7 * TILE));
    const py = 13 * TILE + ((i * 61) % (7 * TILE));
    const off = Math.sin(t * 1.6 + i) * 8;
    c.fillRect(px + off, py, 12, 2);
  }
}

/* ---------------- 物体 ---------------- */

/** B13：2×2 加工设施（整数坐标、硬边、暖褐轮廓、base/hi/lo 三档） */
function drawFacility(c: Ctx, kind: string, x: number, y: number): void {
  const S = TILE * 2;
  const OUT = '#42301f';
  // 投影
  c.fillStyle = 'rgba(60,40,20,.22)';
  c.fillRect(x + 4, y + S - 8, S - 8, 6);
  // 外轮廓（一遍硬边）
  c.fillStyle = OUT;
  c.fillRect(x + 2, y + 10, S - 4, S - 14);
  c.fillRect(x + 6, y + 6, S - 12, S - 6);
  // 主体
  const base = kind === 'furnace' ? '#7a5040' : kind === 'spinningWheel' ? '#9a7448' : kind === 'cheeseVat' ? '#c8b48a' : '#a8783f';
  const hi = kind === 'furnace' ? '#a8765a' : '#d6b078';
  const lo = kind === 'cheeseVat' ? '#8a7856' : '#6b4a2a';
  c.fillStyle = base;
  c.fillRect(x + 4, y + 12, S - 8, S - 18);
  c.fillRect(x + 8, y + 8, S - 16, S - 14);
  // 顶面亮色
  c.fillStyle = hi;
  c.fillRect(x + 8, y + 12, S - 16, 6);
  // 侧面暗部
  c.fillStyle = lo;
  c.fillRect(x + 4, y + S - 16, S - 8, 8);
  // 1px 纹理：铆钉/木纹
  c.fillStyle = OUT;
  for (let i = 0; i < 4; i++) {
    c.fillRect(x + 10 + i * 14, y + 22, 2, 2);
    c.fillRect(x + 10 + i * 14, y + S - 22, 2, 2);
  }
  // 标识色块（工作台锯 / 锅奶白 / 纺车轮 / 炉火）
  c.fillStyle = kind === 'furnace' ? '#e07a30' : kind === 'cheeseVat' ? '#fff2c0' : kind === 'spinningWheel' ? '#e8d8b0' : '#e8c86a';
  c.fillRect(x + S / 2 - 6, y + S / 2 - 6, 12, 12);
}

function drawObject(c: Ctx, kind: ObjectKind, x: number, y: number, nowMs: number) {
  c.fillStyle = 'rgba(60,40,20,.22)';
  c.beginPath();
  c.ellipse(x + TILE / 2, y + TILE - 6, 20, 6, 0, 0, Math.PI * 2);
  c.fill();

  if (kind === 'bin') {
    // 出货箱：木箱 + 铁包角 + 斜面投料口 + 木板纹理（浅色木质，与围栏/家具区分）
    const OUT = '#42301f';
    const WOOD = '#c08b52', WOOD_HI = '#d9a668', WOOD_LO = '#9a6a3a';
    // 固定在地面的投影
    c.fillStyle = 'rgba(48,36,24,.24)';
    c.fillRect(x + 4, y + TILE - 5, TILE - 8, 4);

    // 箱体轮廓（整块 1px 暖褐硬边）
    c.fillStyle = OUT;
    c.fillRect(x + 5, y + 14, TILE - 10, 30);
    // 箱体木面
    c.fillStyle = WOOD;
    c.fillRect(x + 6, y + 15, TILE - 12, 28);
    // 木板竖纹（4 块板 + 板缝）
    c.fillStyle = WOOD_LO;
    for (let i = 1; i < 4; i++) c.fillRect(x + 6 + i * 7, y + 15, 1, 28);
    // 左亮右暗（体积感）
    c.fillStyle = 'rgba(255,235,190,.20)';
    c.fillRect(x + 6, y + 15, 4, 28);
    c.fillStyle = 'rgba(60,36,20,.18)';
    c.fillRect(x + TILE - 12, y + 15, 6, 28);

    // 投料口：向内凹的斜面（上沿亮、内里暗），一眼能看出"往里放东西"
    c.fillStyle = OUT;
    c.fillRect(x + 11, y + 19, TILE - 22, 13);
    c.fillStyle = '#5a3c22';                     // 内腔（暗）
    c.fillRect(x + 12, y + 20, TILE - 24, 12);
    c.fillStyle = '#3a2616';                     // 内腔深处
    c.fillRect(x + 13, y + 23, TILE - 26, 8);
    c.fillStyle = WOOD_HI;                       // 口沿（受光）
    c.fillRect(x + 11, y + 18, TILE - 22, 2);

    // 箱盖（略微外挑，形成屋檐感）
    c.fillStyle = OUT;
    c.fillRect(x + 3, y + 10, TILE - 6, 7);
    c.fillStyle = WOOD_HI;
    c.fillRect(x + 4, y + 11, TILE - 8, 5);
    c.fillStyle = '#e8bb82';
    c.fillRect(x + 4, y + 11, TILE - 8, 1);

    // 铁箍（细横条，只在箱体上下沿，不压住投料口）
    c.fillStyle = '#6e6a62';
    c.fillRect(x + 6, y + 15, TILE - 12, 2);      // 上沿铁箍
    c.fillRect(x + 6, y + 38, TILE - 12, 3);      // 下沿铁箍
    // 四角小护角（只 3×3，不抢眼）
    c.fillStyle = '#7a766e';
    for (const [cx2, cy2] of [[6, 15], [TILE - 9, 15], [6, TILE - 12], [TILE - 9, TILE - 12]]) {
      c.fillRect(x + cx2, y + cy2, 3, 3);
    }

    // 铆钉
    c.fillStyle = OUT;
    c.fillRect(x + 8, y + 16, 1, 1);
    c.fillRect(x + TILE - 9, y + 16, 1, 1);
    c.fillRect(x + 8, y + TILE - 12, 1, 1);
    c.fillRect(x + TILE - 9, y + TILE - 12, 1, 1);

    // 箱内闪烁（表示可交货）
    const tw = (Math.sin(nowMs / 500) + 1) / 2;
    if (tw > 0.35) {
      c.fillStyle = `rgba(255,240,180,${(tw - 0.35) * 0.75})`;
      c.fillRect(x + 14, y + 24, TILE - 28, 6);
    }
  } else if (kind === 'order') {
    // 订购箱（信箱）
    c.fillStyle = '#6b4a2b';
    c.fillRect(x + 21, y + 26, 6, 18);
    c.fillStyle = '#4a8fbe';
    c.fillRect(x + 8, y + 10, TILE - 16, 18);
    c.fillStyle = '#3a749c';
    c.fillRect(x + 8, y + 10, TILE - 16, 4);
    c.fillStyle = '#f7e9c4';
    c.fillRect(x + 14, y + 17, 18, 3);
    // 小旗
    const wave = Math.sin(nowMs / 400) * 2;
    c.fillStyle = '#d9534f';
    c.fillRect(x + TILE - 12, y + 2, 3, 14);
    c.fillRect(x + TILE - 9 + wave, y + 3, 9, 6);
  } else if (kind === 'board') {
    // 委托板：木牌 + 贴着的几张小纸条
    // 两根立柱
    c.fillStyle = '#5a3c22';
    c.fillRect(x + 10, y + 16, 5, TILE - 20);
    c.fillRect(x + TILE - 15, y + 16, 5, TILE - 20);
    // 板面
    c.fillStyle = '#6b4a2e';
    c.fillRect(x + 5, y + 8, TILE - 10, 26);
    c.fillStyle = '#a97c4f';
    c.fillRect(x + 7, y + 10, TILE - 14, 22);
    c.fillStyle = '#c1966a';
    c.fillRect(x + 7, y + 10, TILE - 14, 2);
    // 纸条
    c.fillStyle = '#f7f0dc';
    c.fillRect(x + 11, y + 13, 10, 7);
    c.fillRect(x + 24, y + 13, 9, 7);
    c.fillRect(x + 11, y + 22, 13, 6);
    c.fillStyle = '#c9bda0';
    c.fillRect(x + 12, y + 15, 8, 1);
    c.fillRect(x + 12, y + 17, 6, 1);
    c.fillRect(x + 25, y + 15, 7, 1);
    c.fillRect(x + 12, y + 24, 11, 1);
    // 顶部小钉
    c.fillStyle = '#8a8a8a';
    c.fillRect(x + 11, y + 11, 2, 2);
    c.fillRect(x + 24, y + 11, 2, 2);
  } else if (kind === 'gate') {
    // 放牧区闸门（草场围栏唯一的缺口，x=7,y=9）
    // 关：一道横向木栅门，两侧有门柱；开：两扇门扇转到左右，中间留出通道
    const OUT = '#42301f';
    const WOOD = '#9a6a3a', WOOD_HI = '#c08b52', WOOD_LO = '#6b4a2e';
    const open = pastureGateOpen;
    // 两根固定门柱（无论开关都在）
    for (const px of [x + 3, x + TILE - 9]) {
      c.fillStyle = OUT;
      c.fillRect(px - 1, y + 8, 8, TILE - 10);
      c.fillStyle = WOOD;
      c.fillRect(px, y + 9, 6, TILE - 12);
      c.fillStyle = WOOD_HI;
      c.fillRect(px, y + 9, 2, TILE - 12);
      // 柱顶帽
      c.fillStyle = OUT;
      c.fillRect(px - 2, y + 6, 10, 4);
      c.fillStyle = '#a9743f';
      c.fillRect(px - 1, y + 7, 8, 2);
    }
    if (!open) {
      // 关闭：两扇门扇合在中间，两道横梁 + 斜撑
      c.fillStyle = OUT;
      c.fillRect(x + 7, y + 16, TILE - 14, 20);
      c.fillStyle = WOOD;
      c.fillRect(x + 8, y + 17, TILE - 16, 18);
      // 横梁
      c.fillStyle = WOOD_LO;
      c.fillRect(x + 9, y + 20, TILE - 18, 3);
      c.fillRect(x + 9, y + 29, TILE - 18, 3);
      c.fillStyle = WOOD_HI;
      c.fillRect(x + 9, y + 20, TILE - 18, 1);
      c.fillRect(x + 9, y + 29, TILE - 18, 1);
      // 中缝
      c.fillStyle = OUT;
      c.fillRect(x + Math.round(TILE / 2) - 1, y + 17, 2, 18);
      // 插销
      c.fillStyle = '#8a8a8a';
      c.fillRect(x + Math.round(TILE / 2) - 4, y + 24, 8, 3);
    } else {
      // 打开：两扇门扇各自转到门柱旁（窄条），中间空出
      for (const side of [0, 1]) {
        const bx = side === 0 ? x + 9 : x + TILE - 15;
        c.fillStyle = OUT;
        c.fillRect(bx - 1, y + 14, 7, 22);
        c.fillStyle = WOOD;
        c.fillRect(bx, y + 15, 5, 20);
        c.fillStyle = WOOD_HI;
        c.fillRect(bx, y + 15, 1, 20);
        c.fillStyle = WOOD_LO;
        c.fillRect(bx, y + 19, 5, 2);
        c.fillRect(bx, y + 28, 5, 2);
      }
    }
  } else {
    // 杂货店门口：货摊 + 遮阳棚
    c.fillStyle = '#a9743f';
    c.fillRect(x + 6, y + 26, TILE - 12, 16);
    c.fillStyle = '#8b5c30';
    c.fillRect(x + 6, y + 26, TILE - 12, 4);
    c.fillStyle = '#f2d45c'; c.fillRect(x + 10, y + 20, 7, 7);
    c.fillStyle = '#e34b3d'; c.fillRect(x + 20, y + 20, 7, 7);
    c.fillStyle = '#6fae4e'; c.fillRect(x + 30, y + 20, 7, 7);
    const wave = Math.sin(nowMs / 400) * 1.5;
    c.fillStyle = '#4a8fbe';
    c.fillRect(x + 2, y + 4 + wave * 0.3, TILE - 4, 7);
    c.fillStyle = '#3a749c';
    c.fillRect(x + 2, y + 9 + wave * 0.3, TILE - 4, 3);
  }
}


/* ============================================================
   人物画法（A 方案：牧场物语比例，约 3 头身）
   ------------------------------------------------------------
   为了摆脱"方块感"，这一版不再用 fillRect，而是：

     · 躯干 = 削肩收腰的八边形（肩 ±11 → 腰 ±9）
     · 手臂 = 上粗下细的梯形（7 → 5），肩头切角
     · 手   = 切角小圆块（不是方块）
     · 腿   = 上粗下细的梯形（9 → 7）
     · 鞋   = 切角鞋身 + 前伸的鞋头 + 鞋底分色
     · 头   = 上宽下窄的梯形，下颌两角再切一刀
     · 帽檐 = 切角椭圆感（八边形），不再是长方形

   描边用「两遍绘制」：先把所有形状用轮廓色 fill+stroke(lineWidth 2) 画一遍，
   再按各部件颜色填一遍。这样**只有一条外轮廓线**，内部干净，
   也不会像逐部件描边那样糊成一团黑线。

   坐标约定：脚底在 (0,0)，向上为负。
   ============================================================ */

export interface CharLook {
  shirt: string;
  shirtLine: string;
  shirtHi: string;
  pants: string;
  pantsHi: string;
  hair: string;
  hairHi: string;
  hat?: { base: string; hi: string; line: string; ribbon: string; ribbonHi: string };
  overall?: string;
  overallHi?: string;
  apron?: string;
}

const OUTLINE = '#42301f';

type Poly = Array<[number, number]>;

/** 切角矩形 */
function boxPoly(x: number, y: number, w: number, h: number, cut: number): Poly {
  const c = cut;
  return [
    [x + c, y], [x + w - c, y], [x + w, y + c], [x + w, y + h - c],
    [x + w - c, y + h], [x + c, y + h], [x, y + h - c], [x, y + c]
  ];
}


function taperPoly(
  yTop: number, wTop: number, yBot: number, wBot: number,
  cx = 0, cut = 1
): Poly {
  const t = wTop / 2, b = wBot / 2;
  return [
    [cx - t + cut, yTop], [cx + t - cut, yTop],
    [cx + t, yTop + cut * 1.5], [cx + b, yBot - cut * 1.5],
    [cx + b - cut, yBot], [cx - b + cut, yBot],
    [cx - b, yBot - cut * 1.5], [cx - t, yTop + cut * 1.5]
  ];
}

function shiftPoly(pts: Poly, dx: number, dy: number): Poly {
  return pts.map(([x, y]) => [x + dx, y + dy] as [number, number]);
}

function fillPoly(c: Ctx, pts: Poly): void {
  // 用原生 fill()。所有顶点都是整数、且多边形是切角矩形/梯形（2 的幂次切角），
  // 在整数坐标下 Canvas 的斜边只产生极轻的边界混合，不会出现扫描线缝隙。
  // （自写扫描线填充曾导致凹多边形漏行、出现横向条纹，已弃用。）
  c.beginPath();
  c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
  c.closePath();
  c.fill();
}

/** 切角矩形 */
/** 上宽下窄的梯形（左右各自独立收窄） */
function drawCharacter(
  c: Ctx, px: number, py: number, dir: Dir,
  swingPhase: number, moving: boolean, clock: number, look: CharLook
) {
  // 3/4 斜视角：四个朝向都能同时看到正面与一侧，左右互为镜像。
  // 参数 turn: -1=面朝左前, 0=正/背, 1=面朝右前；back: 背面。
  const turn = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;
  const back = dir === 'up';
  const t = Math.abs(turn);              // 侧转程度 0 或 1（3/4 不做纯侧）
  const swing = moving ? Math.sin(swingPhase) : 0;
  const bob = moving ? -Math.abs(Math.cos(swingPhase)) * 1.2 : Math.sin(clock / 950) * 0.4;
  const blink = (clock % 3800) < 120;

  const skin = MAT.skin.base;
  const skinHi = MAT.skin.hi;
  const skinLo = shift(MAT.skin.base, -38);
  const boot = CHAR.boot.base;

  softShadow(c, px, py + 1, 11, 4, 0.3);
  c.save();
  c.translate(Math.round(px), Math.round(py + bob));

  const legDY = swing * 1.2;
  const armSwing = swing * 2;
  const shapes: Array<{ pts: Poly; color: string }> = [];

  /* --- 裆部：填满两腿之间，连成一条裤子 --- */
  shapes.push({ pts: boxPoly(-4, -13, 8, 8, 2), color: shift(look.pants, -18) });

  /* --- 腿：3/4 视角下远侧腿略靠后、略窄，近侧腿在前 --- */
  // 远侧腿（背向 turn 的一侧）往后收 1px、窄 1px
  const farLegCX = turn === 0 ? -5.5 : -5.5 * (1 - 0.12 * t);
  const nearLegCX = turn === 0 ? 5.5 : 5.5 * (1 - 0.12 * t);
  const legOffset = turn === 0 ? 0 : 1; // 3/4 时两腿前后错开
  shapes.push({
    pts: shiftPoly(taperPoly(-13, turn < 0 ? 8 : 9, -5, turn < 0 ? 6 : 7, farLegCX), 0, legDY + (turn > 0 ? legOffset : 0)),
    color: shift(look.pants, turn === 0 ? 0 : -10)
  });
  shapes.push({
    pts: shiftPoly(taperPoly(-13, turn > 0 ? 8 : 9, -5, turn > 0 ? 6 : 7, nearLegCX), 0, -legDY + (turn < 0 ? legOffset : 0)),
    color: look.pants
  });
  /* 靴子：前伸鞋头，远侧略暗 */
  shapes.push({ pts: boxPoly(-10, -5 + legDY + (turn > 0 ? legOffset : 0), 9, 5, 2), color: turn === 0 ? boot : shift(boot, -12) });
  shapes.push({ pts: boxPoly(1, -5 - legDY + (turn < 0 ? legOffset : 0), 9, 5, 2), color: boot });

  /* --- 手臂：3/4 视角下远侧手臂略靠后、被身体挡一点 --- */
  const mirrorX = (pts: Poly): Poly => pts.map(([x, y]) => [-x, y] as [number, number]);
  const armR = (dy: number): Poly => [
    [6, -30 + dy], [10, -29 + dy], [13, -20 + dy], [12, -16 + dy], [8, -16 + dy], [7, -22 + dy]
  ];
  const handR = (dy: number): Poly => boxPoly(9, -18 + dy, 4, 4, 2);
  // turn=1：右臂是近侧（在前），左臂远侧（暗一点、后一点）
  shapes.push({ pts: mirrorX(armR(armSwing + (turn === 1 ? 0 : 1))), color: turn === 0 ? look.shirt : shift(look.shirt, -14) });
  shapes.push({ pts: armR(-armSwing + (turn === -1 ? 0 : 1)), color: look.shirt });
  shapes.push({ pts: mirrorX(handR(armSwing + (turn === 1 ? 0 : 1))), color: turn === 0 ? skin : skinLo });
  shapes.push({ pts: handR(-armSwing + (turn === -1 ? 0 : 1)), color: skin });

  /* --- 躯干：3/4 视角略窄、两侧不对称（远侧肩收 1px） --- */
  const torso: Poly = t
    ? [
        [turn < 0 ? -10 : -11, -31], [turn > 0 ? 11 : 10, -31],
        [11, -29], [10, -14], [turn > 0 ? 9 : 8, -13],
        [-8, -13], [turn < 0 ? -9 : -8, -14], [-11, -29]
      ]
    : taperPoly(-31, 23, -13, 18, 0, 2);
  shapes.push({ pts: torso, color: look.shirt });
  if (look.overall) {
    shapes.push({ pts: t ? taperPoly(-22, 18, -13, 17, 0, 2) : taperPoly(-22, 20, -13, 18, 0, 2), color: look.overall });
  } else if (look.apron) {
    shapes.push({ pts: taperPoly(-20, 16, -13, 15, 0, 1), color: look.apron });
  }

  /* 脖子 */
  shapes.push({ pts: boxPoly(-3, -34, 6, 4, 1), color: skinLo });

  /* --- 头：3/4 视角的脸，比正面窄一点；背面是后脑勺 --- */
  const headY = -48;
  const headPts: Poly = back
    ? boxPoly(-11, headY, 22, 16, 5)
    : t
      ? [ // 3/4 脸：下颚略偏向转向侧，一侧脸颊稍宽
          [-9, headY + 3], [9, headY + 3], [9, headY + 11],
          [turn > 0 ? 7 : 5, headY + 16], [turn > 0 ? 3 : 1, headY + 16],
          [turn > 0 ? -6 : -7, headY + 15], [-10, headY + 10]
        ]
      : boxPoly(-11, headY, 22, 16, 5);
  shapes.push({ pts: headPts, color: skin });

  /* 头发：背面整块后脑勺；正面/3/4 是刘海 + 两侧鬓角 */
  if (back) {
    shapes.push({ pts: shiftPoly(headPts, 0, -0.5), color: look.hair });
  } else {
    shapes.push({ pts: boxPoly(-11, headY - 1, 22, 6, 2), color: look.hair });
    // 鬓角：转向侧被刘海遮多一点，远侧留一缕
    shapes.push({ pts: [[-11, headY + 4], [-8, headY + 4], [-8, headY + 12], [-10, headY + 11]], color: look.hair });
    shapes.push({ pts: [[8, headY + 4], [11, headY + 4], [10, headY + 11], [8, headY + 12]], color: look.hair });
  }

  /* 草帽：梯形帽冠 + 稍窄帽檐 */
  if (look.hat) {
    shapes.push({ pts: taperPoly(-57, 13, -49, 19, 0, 2), color: look.hat.base });
    shapes.push({ pts: boxPoly(-14, -50, 28, 3, 2), color: look.hat.base });
  }

  /* ---------- ① 整体剪影轮廓：所有形状并集外扩 1px ---------- */
  const silW = 40, silH = 66;
  const sx0 = -20, sy0 = -60;
  const sil = document.createElement('canvas');
  sil.width = silW; sil.height = silH;
  const sc = sil.getContext('2d')!;
  sc.translate(-sx0, -sy0);
  sc.fillStyle = OUTLINE;
  for (const s of shapes) fillPoly(sc, s.pts);
  for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]]) {
    c.drawImage(sil, sx0 + dx, sy0 + dy);
  }

  /* ---------- ② 填色 ---------- */
  for (const s of shapes) {
    c.fillStyle = s.color;
    fillPoly(c, s.pts);
  }

  /* ---------- ③ 光影细节 ---------- */
  // 裤脚贯通
  c.fillStyle = shift(look.pants, -30);
  c.fillRect(-9, -8, 18, 2);
  c.fillStyle = look.pantsHi;
  c.fillRect(-8 + (turn === 0 ? 0 : (turn > 0 ? 1 : 0)), -13 + legDY, 2, 5);
  c.fillRect(4 - (turn === 0 ? 0 : (turn < 0 ? 1 : 0)), -13 - legDY, 2, 5);
  // 鞋底 + 鞋头高光
  c.fillStyle = shift(boot, -30);
  c.fillRect(-10, -1 + legDY + (turn > 0 ? legOffset : 0), 9, 1);
  c.fillRect(1, -1 - legDY + (turn < 0 ? legOffset : 0), 9, 1);
  c.fillStyle = shift(boot, 30);
  c.fillRect(-9, -4 + legDY + (turn > 0 ? legOffset : 0), 6, 1);
  c.fillRect(2, -4 - legDY + (turn < 0 ? legOffset : 0), 6, 1);
  // 袖口 + 手受光
  c.fillStyle = shift(look.shirt, -34);
  c.fillRect(-13, -18 + armSwing + (turn === 1 ? 0 : 1), 6, 2);
  c.fillRect(8, -18 - armSwing + (turn === -1 ? 0 : 1), 6, 2);
  c.fillStyle = skinHi;
  c.fillRect(-11, -18 + armSwing + (turn === 1 ? 0 : 1), 3, 1);
  c.fillRect(9, -18 - armSwing + (turn === -1 ? 0 : 1), 3, 1);
  // 躯干受光 + 领口（3/4 时受光偏转向侧）
  c.fillStyle = look.shirtHi;
  c.fillRect(turn > 0 ? -6 : -8, -30, 15, 2);
  c.fillStyle = shift(look.shirt, 40);
  c.fillRect(-4, -31, 8, 2);
  // 背带裤：3/4 时远侧带子略窄
  if (look.overall) {
    c.fillStyle = look.overallHi ?? shift(look.overall, 24);
    c.fillRect(-9, -21, 18, 2);
    c.fillStyle = look.overall;
    c.fillRect(-8, -30, t ? 2 : 3, 9);
    c.fillRect(5, -30, t ? 3 : 3, 9);
    c.fillStyle = '#d8c060';
    c.fillRect(-8, -22, t ? 2 : 3, 2);
    c.fillRect(5, -22, 3, 2);
    c.fillStyle = shift(look.overall, -22);
    c.fillRect(-5, -18, 10, 4);
  } else if (look.apron) {
    c.fillStyle = shift(look.apron, 20);
    c.fillRect(-6, -19, 12, 2);
  }

  /* ---------- ④ 五官：3/4 保留两只眼，位置随转向偏移 ---------- */
  if (back) {
    c.fillStyle = look.hairHi;
    c.fillRect(-7, headY + 1, 14, 2);
  } else {
    const eyeY = headY + 7;
    // 3/4：两眼整体往转向侧偏 1px，远侧眼略靠近中线
    const shiftEye = turn * 1.5;
    const farEyeX = -6 - t + shiftEye;
    const nearEyeX = 3 + shiftEye;
    if (blink) {
      c.fillStyle = shift(skin, -60);
      c.fillRect(farEyeX, eyeY + 2, 3, 1);
      c.fillRect(nearEyeX, eyeY + 2, 3, 1);
    } else {
      for (const ex of [farEyeX, nearEyeX]) {
        c.fillStyle = '#fdfaf4';
        c.fillRect(Math.round(ex), eyeY, 3, 4);
        c.fillStyle = '#3a2a1c';
        c.fillRect(Math.round(ex), eyeY + 1, 3, 3);
        c.fillStyle = '#ffffff';
        c.fillRect(Math.round(ex) + 0.5, eyeY + 1, 1, 1);
      }
    }
    // 眉毛
    c.fillStyle = shift(look.hair, -10);
    c.fillRect(Math.round(farEyeX), eyeY - 2, 3, 1);
    c.fillRect(Math.round(nearEyeX), eyeY - 2, 3, 1);
    // 鼻尖：3/4 时在中线偏转向侧 1px，并入脸轮廓
    if (t) {
      c.fillStyle = skinLo;
      c.fillRect(turn > 0 ? 1 : -2, eyeY + 3, 2, 2);
    }
    // 腮红：转向侧那半边更明显
    c.fillStyle = '#d98f7a';
    c.fillRect(-9, eyeY + 4, 2, 2);
    c.fillRect(7, eyeY + 4, t ? 1 : 2, 2);
    // 嘴
    c.fillStyle = shift(skin, -56);
    c.fillRect(-1, eyeY + 5, 2, 1);
    // 刘海
    c.fillStyle = look.hairHi;
    c.fillRect(-10, headY + 3, 20, 2);
    c.fillStyle = look.hair;
    c.fillRect(-5, headY + 5, 4, 2);
    c.fillRect(2, headY + 5, 3, 2);
    // 脸颊受光
    c.fillStyle = skinHi;
    c.fillRect(-8, headY + 2, 16, 1);
  }

  /* ---------- ⑤ 草帽细节 ---------- */
  if (look.hat) {
    const h = look.hat;
    c.fillStyle = h.hi;
    c.fillRect(-11, -53, 22, 1);
    c.fillStyle = h.line;
    c.fillRect(-13, -48, 26, 1);
    c.fillStyle = h.ribbon;
    c.fillRect(-9, -52, 19, 3);
    c.fillStyle = h.ribbonHi;
    c.fillRect(-9, -52, 19, 1);
  }

  c.restore();
}

function drawFarmer(c: Ctx, px: number, py: number, dir: Dir, walkT: number, moving: boolean, nowMs: number) {
  drawCharacter(c, px, py, dir, walkT * 11, moving, nowMs, {
    shirt: CHAR.farmerShirt.base,
    shirtLine: CHAR.farmerShirt.line,
    shirtHi: CHAR.farmerShirt.hi,
    pants: CHAR.farmerOverall.base,
    pantsHi: CHAR.farmerOverall.hi,
    hair: '#7a5230',
    hairHi: '#8f6438',
    overall: CHAR.farmerOverall.base,
    overallHi: CHAR.farmerOverall.hi,
    hat: {
      base: CHAR.hat.base,
      hi: CHAR.hat.hi,
      line: CHAR.hat.line,
      ribbon: '#c4553f',
      ribbonHi: '#d9755c'
    }
  });
}

/* ---------------- 村民 ---------------- */

function drawVillager(c: Ctx, v: Villager, nowMs: number) {
  const def = VILLAGER_DEFS[v.id];
  const shirt = def?.shirt ?? '#8a8a8a';
  // 每个人走路相位错开，避免整齐划一
  const phase = (v.moving ? nowMs / 105 : 0) + v.x * 0.05;
  drawCharacter(c, v.x, v.y, v.dir, phase, v.moving, nowMs + v.x * 40, {
    shirt,
    shirtLine: shift(shirt, -52),
    shirtHi: shift(shirt, 26),
    pants: '#6b5a4c',
    pantsHi: '#8a7768',
    hair: '#4a3a2e',
    hairHi: '#6b5544',
    // 老板娘系围裙
    apron: v.id === 'tavern' ? '#d8cbb0' : undefined
  });

  // 头顶名牌（靠近时才显示，避免杂乱）
  if (def) {
    c.font = 'bold 11px "PingFang SC",sans-serif';
    c.textAlign = 'center';
    const w = c.measureText(def.name).width + 12;
    // 描边底 + 填充
    c.fillStyle = 'rgba(45,32,22,.55)';
    c.fillRect(v.x - w / 2 - 1, v.y - 54, w + 2, 16);
    c.fillStyle = 'rgba(245,235,215,.94)';
    c.fillRect(v.x - w / 2, v.y - 53, w, 14);
    c.fillStyle = '#4a3320';
    c.fillText(def.name, v.x, v.y - 46);

    // 正在做的事：让「他有自己的生活」看得见
    if (v.doing) {
      c.font = '10px "PingFang SC",sans-serif';
      const dw = c.measureText(v.doing).width + 10;
      c.fillStyle = 'rgba(45,32,22,.42)';
      c.fillRect(v.x - dw / 2 - 1, v.y - 64, dw + 2, 13);
      c.fillStyle = 'rgba(230,220,200,.9)';
      c.fillRect(v.x - dw / 2, v.y - 63, dw, 11);
      c.fillStyle = '#5a4530';
      c.fillText(v.doing, v.x, v.y - 57);
    }
    c.textAlign = 'left';
  }
}

/* ---------------- 资源节点 ---------------- */

/* ============================================================
   四种木材节点的绘制：灌木 / 小树 / 大树 / 老树桩
   ------------------------------------------------------------
   写实一点的做法，关键是两条：

   1. 叶子不用椭圆。用 9 边多边形 + 半径抖动，边缘是碎的；
      再叠十几团并集，轮廓就不会是"一个球"。
   2. 明暗靠**整团掩膜上移**：先用最深色画一遍，再上移 2px 用中间色画，
      再上移 4px 缩小用亮色画。这样受光面自然落在左上方，
      比逐团加高光干净得多。
   ============================================================ */

/** 多边形填充 */
function poly(c: Ctx, pts: Array<[number, number]>) {
  c.beginPath();
  c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
  c.closePath();
  c.fill();
}

/* ============================================================
   树木绘制：严格像素风
   - 树冠用整数行色块拼出碎叶边缘 + 三层明暗，不用 arc/blob
   - 阴影用硬边色块，不用 rgba 半透明
   - 树干/根/树皮用硬边多边形 + 1px 纹，不用 stroke
   ============================================================ */

/** 1px 硬边像素椭圆（逐行 fillRect，整数坐标；用于阴影/断面） */
function pxEllipse(c: Ctx, cx: number, cy: number, rx: number, ry: number, color: string): void {
  c.fillStyle = color;
  const y0 = Math.ceil(cy - ry), y1 = Math.floor(cy + ry);
  for (let y = y0; y <= y1; y++) {
    const dy = (y + 0.5 - cy) / ry;
    if (Math.abs(dy) > 1) continue;
    const half = Math.round(rx * Math.sqrt(1 - dy * dy));
    if (half <= 0) continue;
    c.fillRect(Math.round(cx - half), y, half * 2, 1);
  }
}

/**
 * 像素树冠：一行行的整数色块，宽度按椭圆收放，左右边缘用 hash 抖动出碎叶。
 * 分三层：outline 底 → mid 主体 → light 顶部高光，最后点几片亮叶/暗叶。
 * 全部整数坐标，硬边，无抗锯齿圆。
 */
/**
 * 像素树冠：用 2x2/1x1 的像素方块簇堆出蓬松树冠，不是逐行横条。
 * 每格是否填色由 hash 决定：中心密、边缘疏，形成碎叶轮廓；
 * 三层明暗按到中心的距离分配，避免规则横纹。全部整数坐标、硬边。
 */
function pixelCanopy(
  c: Ctx, cx: number, cy: number, R: number, seed: number,
  outline: string, dark: string, mid: string, light: string
): void {
  const step = 2; // 2px 像素块（大写实的像素感）
  const yRows = Math.ceil((R * 1.7) / step);
  const xCols = Math.ceil((R * 2) / step);
  const ox = Math.round(cx - xCols * step / 2);
  const oy = Math.round(cy - yRows * step / 2);

  // 先画一圈深色底（稍大的椭圆块），保证边缘不断裂
  c.fillStyle = outline;
  for (let iy = 0; iy < yRows; iy++) {
    for (let ix = 0; ix < xCols; ix++) {
      const nx = (ix + 0.5 - xCols / 2) / (xCols / 2);
      const ny = (iy + 0.5 - yRows / 2) / (yRows / 2);
      const d = nx * nx + ny * ny * 0.85;
      if (d > 1.0) continue;
      c.fillRect(ox + ix * step, oy + iy * step, step, step);
    }
  }

  // 再画主体与高光：每个块按 hash 决定颜色，中心浅、边缘深，局部随机打散
  for (let iy = 0; iy < yRows; iy++) {
    for (let ix = 0; ix < xCols; ix++) {
      const nx = (ix + 0.5 - xCols / 2) / (xCols / 2);
      const ny = (iy + 0.5 - yRows / 2) / (yRows / 2);
      const d = nx * nx + ny * ny * 0.85;
      if (d > 0.92) continue;
      const h = hash(seed + ix * 13, iy * 7);
      // 边缘块按 hash 挖空，形成碎叶缺口
      if (d > 0.62 && h < (d - 0.62) * 1.4) continue;
      // 上方 + 中心偏左受光；其余按 hash 在 dark/mid 间散布
      let color: string;
      if (ny < -0.25 && h > 0.35) color = light;
      else if (h > 0.62) color = mid;
      else color = dark;
      c.fillStyle = color;
      c.fillRect(ox + ix * step, oy + iy * step, step, step);
      // 顶部再点 1px 亮叶尖
      if (ny < -0.45 && h > 0.82) {
        c.fillStyle = light;
        c.fillRect(ox + ix * step, oy + iy * step - 1, 1, 1);
      }
    }
  }
}

/** 砍痕：硬边色块，不用 rgba */
function chopMarks(c: Ctx, cx: number, top: number, base: number, halfW: number, dmg: number) {
  if (dmg <= 0.02) return;
  const n = dmg > 0.66 ? 3 : dmg > 0.33 ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const y = Math.round(base - 7 - i * 8);
    if (y < top + 2) break;
    const w = Math.round(halfW * 1.6);
    c.fillStyle = '#c8a274';
    poly(c, [
      [Math.round(cx - w), y], [Math.round(cx + w), y + 1],
      [Math.round(cx + w * 0.7), y + 4], [Math.round(cx - w * 0.8), y + 3]
    ]);
    c.fillStyle = '#8a6438';
    c.fillRect(Math.round(cx - w * 0.8), y + 3, Math.round(w * 1.5), 1);
  }
}

/** 树干：硬边梯形 + 左右明暗 + 1px 树皮横纹 + 根部外扩 */
function trunk(
  c: Ctx, cx: number, top: number, base: number,
  wTop: number, wBase: number, flare = true
) {
  const q = (n: number) => Math.round(n);
  c.fillStyle = pal.trunkLine;
  poly(c, [[q(cx - wTop - 1), q(top)], [q(cx + wTop + 1), q(top)], [q(cx + wBase + 1), q(base)], [q(cx - wBase - 1), q(base)]]);
  c.fillStyle = pal.trunk;
  poly(c, [[q(cx - wTop), q(top)], [q(cx + wTop), q(top)], [q(cx + wBase), q(base)], [q(cx - wBase), q(base)]]);
  c.fillStyle = shift(pal.trunk, 26);
  poly(c, [[q(cx - wTop), q(top)], [q(cx - wTop * 0.1), q(top)], [q(cx - wBase * 0.3), q(base)], [q(cx - wBase), q(base)]]);
  c.fillStyle = shift(pal.trunk, -28);
  poly(c, [[q(cx + wTop * 0.5), q(top)], [q(cx + wTop), q(top)], [q(cx + wBase), q(base)], [q(cx + wBase * 0.55), q(base)]]);
  // 树皮横纹：1px 实心深色，不用 rgba
  c.fillStyle = shift(pal.trunk, -46);
  const rowsN = Math.max(2, Math.floor((base - top) / 8));
  for (let i = 1; i <= rowsN; i++) {
    const y = top + ((base - top) * i) / (rowsN + 1);
    const wy = wTop + ((wBase - wTop) * (y - top)) / Math.max(1, base - top);
    c.fillRect(q(cx - wy * 0.7), q(y), Math.max(2, q(wy * 1.1)), 1);
  }
  if (flare) {
    c.fillStyle = pal.trunk;
    poly(c, [[q(cx - wBase + 1), q(base - 7)], [q(cx - wBase - 5), q(base)], [q(cx - wBase - 1), q(base)], [q(cx - wBase + 3), q(base - 6)]]);
    poly(c, [[q(cx + wBase - 1), q(base - 7)], [q(cx + wBase + 5), q(base)], [q(cx + wBase + 1), q(base)], [q(cx + wBase - 3), q(base - 6)]]);
    c.fillStyle = shift(pal.trunk, -50);
    c.fillRect(q(cx - wBase - 4), q(base - 1), q(wBase * 2 + 8), 2);
  }
}

function groundShadow(c: Ctx, cx: number, baseY: number, rx: number): void {
  pxEllipse(c, cx, baseY + 2, rx, 4, shift(pal.grassDark, -10));
}

/* ---------------- 灌木 ---------------- */
function drawShrub(c: Ctx, cx: number, baseY: number, dmg: number, nowMs: number, tx: number, ty: number) {
  const sway = Math.round(Math.sin(nowMs / 1200 + tx) * 1);
  const s = 1 - dmg * 0.3;
  const seed = tx * 31 + ty * 7;
  groundShadow(c, cx, baseY, 12 * s);

  // 贴地矮冠：三层像素叶簇，压得更低更宽
  pixelCanopy(c, cx + sway, baseY - 8 * s, 11 * s, seed,
    pal.foliageLine, pal.foliage[0], pal.foliage[1], pal.foliage[2]);

  // 两根探出的硬边细枝（1px 阶梯，不用 stroke）
  c.fillStyle = shift(pal.trunk, -6);
  for (let i = 0; i < 8; i++) {
    const x = Math.round(cx - 4 - i * 0.7 + sway);
    const y = Math.round(baseY - 2 - i * 1.3);
    c.fillRect(x, y, 1, 1);
  }
  for (let i = 0; i < 7; i++) {
    const x = Math.round(cx + 5 + i * 0.7 + sway);
    const y = Math.round(baseY - 2 - i * 1.2);
    c.fillRect(x, y, 1, 1);
  }

  // 浆果：2x2 实心像素点，不用 arc
  if (dmg < 0.5) {
    c.fillStyle = '#b8495f';
    c.fillRect(Math.round(cx - 6 + sway), Math.round(baseY - 9 * s), 2, 2);
    c.fillRect(Math.round(cx + 5 + sway), Math.round(baseY - 7 * s), 2, 2);
    c.fillStyle = '#f0b8b8';
    c.fillRect(Math.round(cx - 6 + sway), Math.round(baseY - 9 * s), 1, 1);
  }
}

/* ---------------- 小树 ---------------- */
function drawSapling(c: Ctx, cx: number, baseY: number, dmg: number, nowMs: number, tx: number, ty: number) {
  const sway = Math.round(Math.sin(nowMs / 1000 + tx) * 1);
  const top = baseY - 19;
  const seed = tx * 17 + ty * 13;
  groundShadow(c, cx, baseY, 10);

  trunk(c, cx + Math.round(sway * 0.3), top, baseY, 2, 3, false);

  const R = 10.5 * (1 - dmg * 0.22);
  pixelCanopy(c, cx + sway, baseY - 26, R, seed,
    pal.foliageLine, pal.foliage[0], pal.foliage[1], pal.foliage[2]);

  chopMarks(c, cx, top, baseY, 3.2, dmg);
}

/* ---------------- 大树 ---------------- */
function drawBigTree(c: Ctx, cx: number, baseY: number, dmg: number, nowMs: number, tx: number, ty: number) {
  const sway = Math.round(Math.sin(nowMs / 1200 + tx) * 1);
  const top = baseY - 32;
  const seed = tx * 23 + ty * 11;
  groundShadow(c, cx, baseY, 20);

  trunk(c, cx + Math.round(sway * 0.2), top, baseY, 4, 7);

  // 两根斜枝：1px 阶梯线，破掉棒棒糖轮廓，不用 stroke
  c.fillStyle = pal.trunk;
  for (let i = 0; i < 12; i++) {
    c.fillRect(Math.round(cx - i * 1.1 + sway), Math.round(top + 6 - i), 2, 1);
    c.fillRect(Math.round(cx + i * 1.2 + sway), Math.round(top + 2 - i), 2, 1);
  }

  // 三团像素树冠：主冠大、侧冠小偏下，形成不对称
  const R = 17 * (1 - dmg * 0.26);
  pixelCanopy(c, cx - 11 + sway, baseY - 44, R * 0.78, seed + 5,
    pal.foliageLine, pal.foliage[0], pal.foliage[1], pal.foliage[2]);
  pixelCanopy(c, cx + 12 + sway, baseY - 47, R * 0.7, seed + 9,
    pal.foliageLine, pal.foliage[0], pal.foliage[1], pal.foliage[2]);
  pixelCanopy(c, cx + sway, baseY - 54, R, seed,
    pal.foliageLine, pal.foliage[0], pal.foliage[1], pal.foliage[2]);

  chopMarks(c, cx, top, baseY, 7.5, dmg);
}

/* ---------------- 老树桩 ---------------- */
function drawStump(c: Ctx, cx: number, baseY: number, dmg: number, tx: number, ty: number) {
  const w = 10.5;
  const top = baseY - 14;
  const seed = tx * 29 + ty * 5;
  groundShadow(c, cx, baseY, 13);

  // 桩身梯形 + 左右明暗（硬边，整数）
  const q = (n: number) => Math.round(n);
  c.fillStyle = pal.trunkLine;
  poly(c, [[q(cx - w), q(top)], [q(cx + w), q(top)], [q(cx + w + 3), q(baseY)], [q(cx - w - 3), q(baseY)]]);
  c.fillStyle = pal.trunk;
  poly(c, [[q(cx - w + 1), q(top + 1)], [q(cx + w - 1), q(top + 1)], [q(cx + w + 2), q(baseY - 1)], [q(cx - w - 2), q(baseY - 1)]]);
  c.fillStyle = shift(pal.trunk, 26);
  poly(c, [[q(cx - w + 1), q(top + 1)], [q(cx - w * 0.35), q(top + 1)], [q(cx - w * 0.45), q(baseY - 1)], [q(cx - w - 2), q(baseY - 1)]]);
  c.fillStyle = shift(pal.trunk, -30);
  poly(c, [[q(cx + w * 0.45), q(top + 1)], [q(cx + w - 1), q(top + 1)], [q(cx + w + 2), q(baseY - 1)], [q(cx + w * 0.55), q(baseY - 1)]]);

  // 树皮纵纹：1px 实心深色断口，不用 rgba
  c.fillStyle = shift(pal.trunk, -46);
  for (let i = 0; i < 5; i++) {
    const px = cx - w + 2 + hash(seed + i, i * 3) * (w * 2 - 4);
    const h = 4 + hash(seed + i * 5, i) * 8;
    c.fillRect(q(px), q(top + 3 + hash(seed, i) * 4), 1, q(h));
  }

  // 根部外扩
  c.fillStyle = pal.trunk;
  poly(c, [[q(cx - w - 2), q(baseY - 5)], [q(cx - w - 7), q(baseY)], [q(cx - w - 1), q(baseY)], [q(cx - w + 2), q(baseY - 4)]]);
  poly(c, [[q(cx + w + 2), q(baseY - 5)], [q(cx + w + 7), q(baseY)], [q(cx + w + 1), q(baseY)], [q(cx + w - 2), q(baseY - 4)]]);

  // 断面：像素椭圆 + 方形年轮 + 朽洞，不用 arc/ellipse/stroke
  pxEllipse(c, cx, top + 1, w - 1, 4, '#b08256');
  c.fillStyle = '#8a6038';
  c.fillRect(q(cx - 5), q(top), 10, 1);
  c.fillRect(q(cx - 5), q(top + 2), 10, 1);
  c.fillRect(q(cx - 3), q(top - 1), 6, 1);
  c.fillStyle = '#3e2c18';
  c.fillRect(q(cx + 1), q(top), 3, 2);

  // 青苔：硬边色块
  c.fillStyle = '#5c8844';
  poly(c, [[q(cx - w - 1), q(baseY - 6)], [q(cx - w + 5), q(baseY - 7)], [q(cx - w + 6), q(baseY - 1)], [q(cx - w - 2), q(baseY - 1)]]);
  c.fillStyle = '#76a456';
  c.fillRect(q(cx - w + 1), q(baseY - 6), 3, 2);

  // 裂痕：1px 阶梯线，不用 stroke
  if (dmg > 0.3) {
    c.fillStyle = '#3e2c18';
    for (let i = 0; i < 10; i++) c.fillRect(q(cx - 5 + i * 0.3), q(top + 2 + i * 0.9), 1, 1);
  }
  if (dmg > 0.66) {
    c.fillStyle = '#3e2c18';
    for (let i = 0; i < 10; i++) c.fillRect(q(cx + 6 - i * 0.3), q(top + 2 + i * 0.9), 1, 1);
  }
}

/** 四类木材节点的统一入口 */
function drawWoodNode(c: Ctx, node: ResNode, cx: number, baseY: number, nowMs: number) {
  const dmg = node.maxHp > 0 ? 1 - node.hp / node.maxHp : 1;

  // 砍倒后：灌木消失、树桩消失，小树/大树留茬
  if (node.hp <= 0) {
    if (node.kind === 'shrub' || node.kind === 'stump') return;
    const big = node.kind === 'tree';
    const w = big ? 8.5 : 5;
    c.fillStyle = 'rgba(56,38,20,.16)';
    c.beginPath(); c.ellipse(cx, baseY + 2, w + 5, 3.6, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = pal.trunkLine;
    poly(c, [
      [cx - w, baseY - (big ? 11 : 7)], [cx + w, baseY - (big ? 11 : 7)],
      [cx + w + 2, baseY], [cx - w - 2, baseY]
    ]);
    c.fillStyle = pal.trunk;
    poly(c, [
      [cx - w + 1, baseY - (big ? 10 : 6)], [cx + w - 1, baseY - (big ? 10 : 6)],
      [cx + w + 1, baseY - 1], [cx - w - 1, baseY - 1]
    ]);
    c.fillStyle = '#b08256';
    c.beginPath();
    c.ellipse(cx, baseY - (big ? 10 : 6), w - 0.5, (big ? 4 : 3), 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#8a6038'; c.lineWidth = 1;
    c.beginPath();
    c.ellipse(cx, baseY - (big ? 10 : 6), (w - 1) * 0.55, (big ? 2.2 : 1.6), 0, 0, Math.PI * 2);
    c.stroke();
    return;
  }

  if (node.kind === 'shrub') drawShrub(c, cx, baseY, dmg, nowMs, node.tx, node.ty);
  else if (node.kind === 'sapling') drawSapling(c, cx, baseY, dmg, nowMs, node.tx, node.ty);
  else if (node.kind === 'stump') drawStump(c, cx, baseY, dmg, node.tx, node.ty);
  else drawBigTree(c, cx, baseY, dmg, nowMs, node.tx, node.ty);
}

function drawNode(c: Ctx, node: ResNode, nowMs: number) {
  const x = node.tx * TILE;
  const y = node.ty * TILE;
  const cx = x + TILE / 2;
  const baseY = y + TILE - 6;

  c.fillStyle = 'rgba(60,40,20,.2)';
  c.beginPath();
  c.ellipse(cx, baseY + 4, 20, 6, 0, 0, Math.PI * 2);
  c.fill();

  if (isWoodKind(node.kind)) {
    drawWoodNode(c, node, cx, baseY, nowMs);
  } else if (node.kind === 'rock') {
    const dmg = node.hp <= 0 ? 1 : 1 - node.hp / node.maxHp;
    if (node.hp <= 0) {
      c.fillStyle = '#a9a29a';
      c.fillRect(cx - 10, baseY - 6, 8, 6);
      c.fillRect(cx + 2, baseY - 4, 7, 4);
      return;
    }
    c.fillStyle = '#b3aca4';
    c.beginPath();
    c.moveTo(cx - 15, baseY);
    c.lineTo(cx - 12, baseY - 16);
    c.lineTo(cx - 3, baseY - 22);
    c.lineTo(cx + 9, baseY - 18);
    c.lineTo(cx + 15, baseY - 4);
    c.lineTo(cx + 11, baseY);
    c.closePath();
    c.fill();
    c.fillStyle = '#cdc7c0';
    c.beginPath();
    c.moveTo(cx - 12, baseY - 16);
    c.lineTo(cx - 3, baseY - 22);
    c.lineTo(cx + 2, baseY - 14);
    c.lineTo(cx - 7, baseY - 10);
    c.closePath();
    c.fill();
    c.strokeStyle = '#8d8680';
    c.lineWidth = 2;
    if (dmg > 0.3) {
      c.beginPath();
      c.moveTo(cx - 4, baseY - 18);
      c.lineTo(cx + 1, baseY - 9);
      c.stroke();
    }
    if (dmg > 0.6) {
      c.beginPath();
      c.moveTo(cx + 6, baseY - 14);
      c.lineTo(cx - 1, baseY - 3);
      c.stroke();
    }
  } else if (node.kind === 'oreCopper' || node.kind === 'oreIron' || node.kind === 'oreGem') {
    const oreStyle = {
      oreCopper: { rock: '#6b5a48', vein: '#c07a3e', glow: '#e8a05c' },
      oreIron: { rock: '#4f4a46', vein: '#8a9aa8', glow: '#b8c8d8' },
      oreGem: { rock: '#463f52', vein: '#9a6ad0', glow: '#d0a0ff' }
    }[node.kind];
    const dmg = node.hp <= 0 ? 1 : 1 - node.hp / node.maxHp;

    if (node.hp <= 0) {
      c.fillStyle = oreStyle.rock;
      c.fillRect(cx - 9, baseY - 5, 7, 5);
      c.fillRect(cx + 3, baseY - 3, 6, 3);
      return;
    }

    // 岩体
    c.fillStyle = oreStyle.rock;
    c.beginPath();
    c.moveTo(cx - 16, baseY);
    c.lineTo(cx - 13, baseY - 18);
    c.lineTo(cx - 4, baseY - 24);
    c.lineTo(cx + 8, baseY - 20);
    c.lineTo(cx + 16, baseY - 5);
    c.lineTo(cx + 12, baseY);
    c.closePath();
    c.fill();
    // 顶部受光
    c.fillStyle = shift(oreStyle.rock, 24);
    c.beginPath();
    c.moveTo(cx - 13, baseY - 18);
    c.lineTo(cx - 4, baseY - 24);
    c.lineTo(cx + 3, baseY - 16);
    c.lineTo(cx - 6, baseY - 11);
    c.closePath();
    c.fill();

    // 矿脉：发光的结晶
    const pulse = 0.7 + Math.sin(nowMs / 420 + node.tx) * 0.3;
    c.fillStyle = oreStyle.vein;
    for (const [dx, dy, r] of [[-6, -14, 3.4], [3, -9, 2.8], [-1, -17, 2.2], [7, -16, 2.4]]) {
      c.beginPath();
      c.arc(cx + dx, baseY + dy, r, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 0.5 * pulse;
    c.fillStyle = oreStyle.glow;
    for (const [dx, dy, r] of [[-6, -14, 2.0], [3, -9, 1.6]]) {
      c.beginPath();
      c.arc(cx + dx, baseY + dy, r, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;

    // 敲击裂纹
    if (dmg > 0.3) {
      c.strokeStyle = '#2a2420';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(cx - 5, baseY - 18);
      c.lineTo(cx + 2, baseY - 8);
      c.stroke();
    }
    if (dmg > 0.6) {
      c.beginPath();
      c.moveTo(cx + 7, baseY - 15);
      c.lineTo(cx - 2, baseY - 3);
      c.stroke();
    }
  } else {
    // 杂草
    const sway = Math.sin(nowMs / 600 + node.tx * 2) * 2;
    c.strokeStyle = '#7fa84f';
    c.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      const off = -10 + i * 5;
      c.beginPath();
      c.moveTo(cx + off, baseY);
      c.quadraticCurveTo(cx + off + sway, baseY - 10, cx + off + sway * 1.6, baseY - 18 - (i % 2) * 4);
      c.stroke();
    }
    c.fillStyle = '#93b858';
    for (let i = 0; i < 3; i++) {
      c.fillRect(cx - 8 + i * 7, baseY - 16 - (i % 2) * 3, 3, 4);
    }
  }
}

/* ---------------- 交互提示 ---------------- */

function drawPrompt(c: Ctx, state: GameState, nowMs: number) {
  if (state.player.moving) return;

  let label = '';
  let warn = false;
  let cx = 0;
  let cy = 0;

  // 优先：面朝的村民
  const nearV = villagerNear(state, state.player.x, state.player.y, state.player.dir);
  if (nearV) {
    const def = VILLAGER_DEFS[nearV.id];
    label = `和 ${def?.name ?? '村民'} 聊聊`;
    cx = nearV.x;
    cy = nearV.y - 46 + Math.sin(nowMs / 420) * 2;
  } else {
  // 其次：面朝的动物
  const near = animalNearInScene(state, state.player.x, state.player.y, state.player.dir);
  if (near) {
    const def = ANIMAL_DEFS[near.kind];
    label = `照顾 ${def.name}`;
    cx = near.x;
    cy = near.y - (near.kind === 'cow' ? 40 : 30) + Math.sin(nowMs / 420) * 2;
  } else {
    const { tx, ty } = facingTile(state.player);
    const info = resolveTarget(state, tx, ty);
    if (!info) return;
    label = info.label;
    if (info.needsSeed) {
      const ref = state.hotbar[state.equipSlot];
      if (!ref || ref.type !== 'seed') { label = '需要种子'; warn = true; }
    } else if (info.tool) {
      const held = heldTool(state);
      if (held !== info.tool) {
        if (hotbarHasTool(state, info.tool)) {
          label = `${info.label} ⇄${TOOLS[info.tool].icon}`;
        } else {
          label = `缺 ${TOOLS[info.tool].name}`;
          warn = true;
        }
      }
    }
    cx = tx * TILE + TILE / 2;
    cy = ty * TILE - 6 + Math.sin(nowMs / 420) * 2;
  }
  }

  c.font = 'bold 12px "PingFang SC","Microsoft YaHei",sans-serif';
  const w = c.measureText(label).width + 34;
  c.fillStyle = warn ? 'rgba(120,40,32,.9)' : 'rgba(45,32,22,.86)';
  roundRect(c, cx - w / 2, cy - 20, w, 19, 9);
  c.fill();

  c.fillStyle = '#ffe9a8';
  c.fillRect(cx - w / 2 + 6, cy - 15, 20, 10);
  c.fillStyle = '#3d2b1f';
  c.font = 'bold 9px "PingFang SC",sans-serif';
  c.fillText('空格', cx - w / 2 + 7, cy - 7);

  c.fillStyle = '#fff4d8';
  c.font = 'bold 12px "PingFang SC","Microsoft YaHei",sans-serif';
  c.fillText(label, cx - w / 2 + 30, cy - 7);
}

function roundRect(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/* ---------------- 粒子与飘字 ---------------- */

function updateAndDrawParticles(c: Ctx, dt: number) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    p.vy += p.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    c.globalAlpha = Math.max(0, p.life / p.max);
    c.fillStyle = p.color;
    c.fillRect(p.x, p.y, p.size, p.size);
  }
  c.globalAlpha = 1;
}

function updateAndDrawFloats(c: Ctx, dt: number) {
  for (let i = floats.length - 1; i >= 0; i--) {
    const f = floats[i];
    f.life -= dt;
    if (f.life <= 0) { floats.splice(i, 1); continue; }
    f.y -= 28 * dt;
    c.globalAlpha = Math.min(1, f.life / (f.max * 0.5));
    c.font = `bold ${f.size}px "PingFang SC","Microsoft YaHei",sans-serif`;
    c.textAlign = 'center';
    c.fillStyle = 'rgba(0,0,0,.45)';
    c.fillText(f.text, f.x + 1, f.y + 1);
    c.fillStyle = f.color;
    c.fillText(f.text, f.x, f.y);
    c.textAlign = 'left';
  }
  c.globalAlpha = 1;
}

/* ---------------- 昼夜 / 雨 ---------------- */

function drawDayNight(c: Ctx, state: GameState) {
  const t = state.time;
  let alpha = 0;
  let tint = '20,28,64';
  if (t >= 18 * 60 && t < 21 * 60) {
    alpha = ((t - 18 * 60) / (3 * 60)) * 0.28;
    tint = '90,50,30';
  } else if (t >= 21 * 60) {
    alpha = 0.28 + Math.min(0.22, ((t - 21 * 60) / (4 * 60)) * 0.22);
    tint = '20,28,64';
  }
  if (alpha > 0.001) {
    c.fillStyle = `rgba(${tint},${alpha})`;
    c.fillRect(0, 0, VIEW_W, VIEW_H);
  }
}

function drawRain(c: Ctx, nowMs: number) {
  c.fillStyle = 'rgba(60,90,130,.13)';
  c.fillRect(0, 0, VIEW_W, VIEW_H);
  c.strokeStyle = 'rgba(190,220,245,.55)';
  c.lineWidth = 1.5;
  const t = nowMs / 1000;
  for (let i = 0; i < 90; i++) {
    const seed = i * 7919;
    const x = ((seed % 1000) / 1000) * (VIEW_W + 200) - 100 + t * 30;
    const y = (((seed * 3) % 1000) / 1000) * VIEW_H + t * 620;
    const px = ((x % (VIEW_W + 200)) + VIEW_W + 200) % (VIEW_W + 200) - 100;
    const py = y % (VIEW_H + 60);
    c.beginPath();
    c.moveTo(px, py);
    c.lineTo(px - 4, py + 14);
    c.stroke();
  }
}

/** 季节环境色罩：很淡，只为烘托氛围 */
function drawSeasonTint(c: Ctx) {
  if (pal.tintAlpha <= 0) return;
  c.fillStyle = `rgba(${pal.tint},${pal.tintAlpha})`;
  c.fillRect(0, 0, VIEW_W, VIEW_H);
}

/** 飘雪：缓慢下落 + 左右摆动的小雪点 */
function drawSnow(c: Ctx, nowMs: number) {
  c.fillStyle = 'rgba(180,200,230,.10)';
  c.fillRect(0, 0, VIEW_W, VIEW_H);
  const t = nowMs / 1000;
  c.fillStyle = 'rgba(255,255,255,.85)';
  for (let i = 0; i < 70; i++) {
    const seed = i * 6271;
    const speed = 40 + (seed % 50);
    const x = ((seed % 1000) / 1000) * VIEW_W + Math.sin(t * 1.2 + i) * 18;
    const y = (((seed * 7) % 1000) / 1000) * VIEW_H + t * speed;
    const px = ((x % VIEW_W) + VIEW_W) % VIEW_W;
    const py = y % (VIEW_H + 20);
    const size = 1.5 + (i % 3);
    c.beginPath();
    c.arc(px, py, size, 0, Math.PI * 2);
    c.fill();
  }
}

export function worldToScreen(x: number, y: number): { x: number; y: number } {
  return { x: x - camX, y: y - camY };
}

/** 当前相机位置（点击移动要做屏幕→世界坐标换算） */
export function getCamera(): { x: number; y: number } {
  return { x: camX, y: camY };
}

/** 兼容调试入口 */
export function debugCamera(): { x: number; y: number } {
  return { x: camX, y: camY };
}

/** 调试：直接采样底图（世界坐标，绕过相机），用于验证静态建筑/围栏是否画出 */
export function debugSampleBase(wx: number, wy: number): [number, number, number] | null {
  if (!base) return null;
  const c = base.getContext('2d');
  if (!c || wx < 0 || wy < 0 || wx >= base.width || wy >= base.height) return null;
  const d = c.getImageData(Math.round(wx), Math.round(wy), 1, 1).data;
  return [d[0], d[1], d[2]];
}
