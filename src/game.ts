/* ============================================================
   game.ts — 主循环、交互、背包、工具、农作、经济、存档
   ============================================================ */

import { CFG, CROPS, CROP_ORDER, cropName, cropSeedName } from './config';
import { marketOpen } from './seasons';
import { mapResourceSpots } from './maps';
import { isWoodKind } from './types';
import { facilityAt } from './facilities';
import { spotAt } from './spots';
import { storage } from './platform';
import { Sound } from './audio';
import { TypingSession } from './typing';
import {
  pickChinese, chineseBandStats, chineseDistribution,
  CHINESE_CATS, CHINESE_CAT_LABEL, CHINESE_BANDS,
  getChineseSets, upsertChinese, removeChinese, toggleChinese, normalizeChineseSentences
} from './chinese';
import type { ChineseCat, ChineseTier, ChineseSet } from './chinese';
import { initRenderer, render, burst, floatText, debugCamera, debugSampleBase, applySeason, getCamera, rebuildSceneBase, setPastureGateOpen } from './render';
import * as UI from './ui';
import {
  seasonOfDay, rollWeather, weatherWaters, growthMultiplier, isInSeason, canPlantAt,
  seasonLabel, SEASON_ICON, festivalOfDay, festivalTomorrow, festivalEffects
} from './seasons';
import {
  buildScene, facingTile, plotTileOf, canStand, setNodeBlock, setSceneBlock, TILE, PLOT_COUNT, GREENHOUSE_PLOT_COUNT, GREENHOUSE_SLOTS,
  isOpenGround, MAP_W, MAP_H, plotIndexOf, inAnimalArea, inTownArea,
  areaUnlocked, plotAreaOf, isBlockedTile, VIEW_W, VIEW_H,
  ROOMS, FARM_DOORS, farmExitSpot, isIndoor, getScene, targetAt, isShopScene,
  MINE_ROOM, MINE_FLOORS, mineOrePlan, getMineFloor, setMineFloor, setMineDay, currentMineFloor,
  exitDirAt, exitTarget, fishSpotAt, tileAt, T, OBJECTS,
  NURSERY_CAPACITY, NURSERY_DAYS, canAddSeedling, seedlingDoneAt, readySeedlings, seedlingStageHeadStart
} from './world';
import type { IndoorScene } from './world';
import {
  DIFFICULTY_ORDER, difficultyOf, difficultyName, difficultyDesc, applyDifficulty, shiftBand
} from './difficulty';
import type { DifficultyId } from './difficulty';
import {
  markCorrect, markWrong, startDay as startLearnDay, stats as learnStats,
  reviewCandidates, learningBacklog
} from './learning';
import {
  aiSupported, aiReady, takeCachedLine, prefetchLines, getAiConfig, setAiConfig,
  clearAiCache
} from './llm';
import type { VillagerBrief } from './llm';
import {
  exportToFile, parseBundle, importFromText, readFileAsText
} from './savefile';
import {
  CRAFT_RECIPES, recipeById, absoluteMinutes, outName, inputText, remainingText
} from './craft';
import {
  COOK_RECIPES, cookRecipeById, isFood, foodStamina, cookInputText, cookOutName,
  inputValue, TIER_LABEL
} from './cook';
import { t, tr, getLang, setLang, applyStaticI18n } from './i18n';
import { VERSION } from './version';
import { findPath, nearestWalkable, simplifyPath } from './pathfind';
import { rollRequests } from './requests';
import { RELICS, relicById, newlyUnlocked } from './relics';
import { ROMANCE, nextEvent, canConfess, isRomanceable } from './romance';
import {
  resolveTarget, heldTool, hotbarSlotOfTool, heldSeedId, ActionInfo
} from './action';
import {
  TOOLS, NODE_DEFS, tierInfo, upgradeMaterial, multiTarget, hitCount,
  dropMultiplier, repeatCount, biteWindow, BITE_DELAY,
  toolMaxDurability, wearPerUse, repairCost, durabilityRatio, DURABILITY_WARN
} from './tools';
import {
  ANIMAL_DEFS, ANIMAL_ORDER, createAnimal, updateAnimals,
  animalById, happinessQuality, settleAnimalsOvernight, isProductReady, animalNearInScene,
  canBreed, breedPartner, animalStageText, PREGNANCY_DAYS, PER_KIND_LIMIT
} from './animals';
import {
  VILLAGER_DEFS, VILLAGER_ORDER, createVillager, updateVillagers, villagerNear,
  villagerById, hearts, addFriendship, shopDiscount, giftReaction, giftGain,
  pickChatPhrase, pickReaction, settleVillagersOvernight, isBirthdayToday, birthdayVillager, BIRTHDAY_GIFT_MULT
} from './villagers';
import * as Bag from './items';
import { getDef, pickFish, sellPrice, isSellable } from './items';
import type { FishDef } from './items';
import {
  makeWord, makeWords, bandForValue, getCustomSets, upsertCustom, removeCustom,
  toggleCustom, normalizeEntries, totalWords, isCet4Enabled, setCet4Enabled, cet4Count, CATEGORY_LABEL, BANDS, bandStats, distribution, difficulty,
  pickWord, formatEntry
} from './words';
import type { WordCategory, CustomSet } from './words';
import type {
  GameState, Plot, CropId, Word, ToolId, ResNode, ItemStack, HotbarRef, NodeKind,
  Animal, AnimalKind, Villager, Dir, SceneId, Facility, CraftingJob
} from './types';

/** B14：总地块 = 农场 90 + 温室 24 */
const TOTAL_PLOTS = PLOT_COUNT + GREENHOUSE_PLOT_COUNT;

/* ---------------- 运行时 ---------------- */

let state: GameState;
let running = false;
let lastTs = 0;
const keys = new Set<string>();

interface Pending {
  kind: ActionInfo['kind'] | 'fishCast' | 'fishReel' | 'feed' | 'collect' | 'milk' | 'pet' | 'shear' | 'breed' | 'chat' | 'romance';
  tool: ToolId | null;
  plots: number[];
  nodeKey: string | null;
  crop?: CropId;
  animalId?: string;
  /** 配种对象 */
  partnerId?: string;
  /** 恋爱动作的类型 */
  romanceMode?: 'event' | 'confess';
  villagerId?: string;
  /** B6：室内功能位动作 id */
  service?: string;
  stamina: number;
  time: number;
  label: string;
}

let pending: Pending | null = null;
let currentLabel = '走近田地，按空格开始劳作';
/** 标题页/游戏内选择的难度（newState 会重置，需单独记住） */
let chosenDifficulty: DifficultyId = 'normal';

/** 当前难度定义 */
function diff() {
  return difficultyOf(state.difficulty);
}

/** 把难度套进一次打字的容错与时限 */
function typingParams(baseTolerance: number, baseTimeMult: number) {
  return applyDifficulty(diff(), baseTolerance, baseTimeMult);
}

/**
 * 统一的打字启动入口：按当前模式决定用英文单词还是中文句子。
 * 英文模式原样传词；中文模式把词换成一句汉字（按场景类别与难度档挑选）。
 */
function startTyping(
  words: Word[], tolerance: number, timeMult: number, now: number,
  cat: ChineseCat = 'farm'
): void {
  if (state.typingMode === 'zh') {
    // 用难度映射句子长度：轻松=短句(1)，标准=中句(2)，困难=长句(3)
    const tier = (Math.min(3, Math.max(1, diff().bandShift + 2)) as ChineseTier);
    const seed = Math.floor(now / 1000) + state.day * 31;
    const s = pickChinese(cat, tier, seed);
    const zhWords: Word[] = [{ text: s.text, zh: s.hint, diff: s.text.length }];
    session.start(zhWords, tolerance, timeMult, now, 'zh');
    currentLabel = s.hint;
    focusImeIfNeeded();
    return;
  }
  session.start(words, tolerance, timeMult, now, 'en');
}

/** 按难度调整词长档位（BANDS 共 7 档） */
function bandFor(band: number): number {
  return shiftBand(diff(), band, 6);
}

/** 超时损失多少体力（按难度） */
function failLoss(p: Pending): number {
  return Math.max(1, Math.ceil(p.stamina * diff().failPenalty));
}

/* ---------------- 钓鱼状态 ---------------- */

interface FishingState {
  phase: 'idle' | 'wait' | 'bite' | 'reel';
  biteAt: number;
  biteEnd: number;
  window: number;
  fish: FishDef | null;
  tier: number;
  ctx?: import('./items').FishCtx;
  quality: number;
}

const fishing: FishingState = {
  phase: 'idle', biteAt: 0, biteEnd: 0, window: 0, fish: null, tier: 1, quality: 1
};

/* ---------------- 打字会话 ---------------- */

const session = new TypingSession({
  onKey: (ok) => {
    if (ok) {
      Sound.play('key');
    } else {
      Sound.play('error');
      UI.flashError();
      // 轻松难度打错不清连击，给新手正反馈
      if (diff().comboBreakOnError) state.combo = 0;
      // 记一笔错误，影响这个词的后续出现频率
      const w = session.currentWord;
      if (w) markWrong(w.text);
    }
  },
  onComplete: (r) => {
    blurIme();
    const p = pending;
    pending = null;
    if (!p) return;

    // 打对：只有跨天累计才算「学会」（照着抄不算）
    for (const w of session.words) {
      if (r.perfect) markCorrect(w.text, state.day);
    }

    // B6：室内功能位完成打字后的产出派发
    if (p.kind === 'service' && p.service) {
      applySpot(p.service, r.perfect);
      spend(p);
      UI.flashSuccess();
      return;
    }

    if (p.kind === 'fishCast') {
      if (r.perfect) state.combo++;
      else state.combo = 0;
      spend(p);
      UI.flashSuccess();
      beginWaiting();
      return;
    }

    if (p.kind === 'fishReel') {
      finishReel(r.perfect);
      UI.flashSuccess();
      return;
    }

    if (p.kind === 'feed' || p.kind === 'collect' || p.kind === 'milk' || p.kind === 'pet' || p.kind === 'shear' || p.kind === 'breed') {
      if (r.perfect) {
        state.combo++;
        state.stats.maxCombo = Math.max(state.stats.maxCombo, state.combo);
        checkComboHeal();
      } else {
        state.combo = 0;
      }
      applyAnimalAction(p, r.perfect);
      spend(p);
      UI.flashSuccess();
      const a = p.animalId ? animalById(state, p.animalId) : null;
      if (a && state.stamina > 0 && !UI.isModalOpen()) openAnimalPanel(a);
      return;
    }

    if (p.kind === 'romance') {
      const v = p.villagerId ? villagerById(state, p.villagerId) : null;
      if (v && p.romanceMode) finishRomance(v, p.romanceMode);
      spend(p);
      UI.flashSuccess();
      return;
    }

    if (p.kind === 'chat') {
      if (r.perfect) {
        state.combo++;
        state.stats.maxCombo = Math.max(state.stats.maxCombo, state.combo);
        checkComboHeal();
      } else {
        state.combo = 0;
      }
      applyChat(p, r.perfect);
      spend(p);
      UI.flashSuccess();
      const v = p.villagerId ? villagerById(state, p.villagerId) : null;
      if (v && state.stamina > 0 && !UI.isModalOpen()) openVillagerPanel(v);
      return;
    }

    if (r.perfect) {
      state.combo++;
      state.stats.maxCombo = Math.max(state.stats.maxCombo, state.combo);
      checkComboHeal();
    } else {
      state.combo = 0;
    }
    applyAction(p, r.perfect);
    spend(p);
    UI.flashSuccess();
  },
  onFail: () => {
    blurIme();
    const p = pending;
    pending = null;
    state.combo = 0;
    Sound.play('fail');

    if (p && (p.kind === 'fishCast' || p.kind === 'fishReel')) {
      if (p.kind === 'fishCast') state.stamina = Math.max(0, state.stamina - failLoss(p));
      escapeFish(p.kind === 'fishCast' ? '手忙脚乱，鱼线缠住了' : '鱼挣脱了');
      return;
    }

    if (p && (p.kind === 'feed' || p.kind === 'collect' || p.kind === 'milk' || p.kind === 'pet' || p.kind === 'shear' || p.kind === 'breed')) {
      state.stamina = Math.max(0, state.stamina - failLoss(p));
      UI.toast('超时了……动物歪着头看你', 'bad');
      if (state.stamina <= 0) { faint(); return; }
      const a = p.animalId ? animalById(state, p.animalId) : null;
      if (a && !UI.isModalOpen()) openAnimalPanel(a);
      return;
    }

    if (p && p.kind === 'romance') {
      state.stamina = Math.max(0, state.stamina - failLoss(p));
      UI.toast('话到嘴边又咽回去了…', 'bad');
      if (state.stamina <= 0) faint();
      return;
    }

    if (p && p.kind === 'chat') {
      state.stamina = Math.max(0, state.stamina - failLoss(p));
      UI.toast('没接上话……村民笑了笑没在意', 'bad');
      if (state.stamina <= 0) { faint(); return; }
      const v = p.villagerId ? villagerById(state, p.villagerId) : null;
      if (v && !UI.isModalOpen()) openVillagerPanel(v);
      return;
    }

    if (p) {
      state.stamina = Math.max(0, state.stamina - failLoss(p));
      UI.toast(
        diff().id === 'easy' ? '超时了……力气白费了一点' : '超时了！手忙脚乱，白费了一半力气',
        'bad'
      );
      if (state.stamina <= 0) faint();
    }
    currentLabel = '走近田地，按空格开始劳作';
    UI.resetTypingCache();
  }
});

/* ---------------- 状态构造 ---------------- */

function makeNodes(): ResNode[] {
  const nodes: ResNode[] = [];
  /** 按类别批量生成；hp 从 NODE_DEFS 取，避免两处各写一遍 */
  const addWood = (spots: Array<[number, number]>, kind: NodeKind): void => {
    const hp = NODE_DEFS[kind].hp;
    for (const [tx, ty] of spots) {
      nodes.push({ key: `${kind[0]}:${tx},${ty}`, kind, tx, ty, hp, maxHp: hp, regrowDay: 0 });
    }
  };
  // B3 修正：农场资源点从 ASCII 地图取，不再用旧 70×22 坐标（那会把树摆到路上/建筑里）
  const spots = mapResourceSpots('farm');
  addWood(spots.stump ?? [], 'stump');   // s 树桩
  addWood(spots.fruitTree ?? [], 'tree'); // A 果树 → 可砍的大树
  // 岩石：地图里没有独立岩石字符，用草地边缘的确定性哈希在空地上撒少量（避开路/田/建筑）
  for (let ty = 2; ty < 29; ty++) for (let tx = 2; tx < 39; tx++) {
    const t = tileAt(tx, ty);
    if (t !== T.GRASS) continue;
    if (hash2(tx, ty) > 0.985) {
      nodes.push({ key: `r:${tx},${ty}`, kind: 'rock', tx, ty, hp: 2, maxHp: 2, regrowDay: 0 });
    }
  }
  return nodes;
}

/** 确定性哈希（资源点撒布用，不用 Math.random） */
function hash2(x: number, y: number): number {
  let h = Math.imul(x * 374761393 + y * 668265263, 1274126177);
  h = (h ^ (h >>> 13)) >>> 0;
  return h / 4294967296;
}

function emptyHotbar(): (HotbarRef | null)[] {
  return [null, null, null, null, null, null, null, null];
}

/* ---------------- 矿洞 ---------------- */

/** 生成某一层的矿脉节点（key 带层级，便于和农场节点区分） */
function makeMineNodes(floor: number): ResNode[] {
  const out: ResNode[] = [];
  const plan = mineOrePlan(floor);
  const r = MINE_ROOM;

  // B11：矿点候选来自程序化生成器（贴岩壁、4 邻至少 1 地板），不手写矩形
  const gen = currentMineFloor();
  const spots: Array<[number, number]> = gen
    ? gen.oreSpots.filter((s) => !(Math.abs(s.tx - r.up.tx) <= 1 && Math.abs(s.ty - r.up.ty) <= 1))
      .map((s) => [s.tx, s.ty] as [number, number])
    : [];
  // 洗牌取前若干个
  for (let i = spots.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [spots[i], spots[j]] = [spots[j], spots[i]];
  }

  let idx = 0;
  for (const { kind, count } of plan) {
    const def = NODE_DEFS[kind];
    for (let i = 0; i < count && idx < spots.length; i++, idx++) {
      const [tx, ty] = spots[idx];
      out.push({
        key: `m${floor}:${kind}:${tx},${ty}`,
        kind, tx, ty,
        hp: def.hp, maxHp: def.hp, regrowDay: 0
      });
    }
  }
  return out;
}

/** 进矿洞（默认第 1 层） */
function enterMine(floor = 1): void {
  setMineFloor(floor);
  state.scene = 'mine';
  setMineDay(state.day);
  buildScene('mine');
  // B11：每层每天只结算一次——当天已下过这层则矿点为空（刷矿防护）
  state.mineLoot = state.mineLoot ?? {};
  const looted = state.mineLoot[floor] === state.day;
  state.nodes = state.nodes.filter((n) => !n.key.startsWith('m'));
  if (!looted) state.nodes.push(...makeMineNodes(floor));
  state.mineLoot[floor] = state.day;
  applySeason(seasonOfDay(state.day));
  rebuildSceneBase();
  UI.fadeScene();
  const sp = MINE_ROOM.spawn;
  state.player.x = sp.tx * TILE + TILE / 2;
  state.player.y = sp.ty * TILE + TILE / 2;
  state.player.dir = sp.dir;
  state.player.moving = false;
  Sound.play('click');
  UI.resetHotbarCache();
  save();
  UI.toast(floor === 1 ? '走进矿洞' : `下到第 ${floor} 层`, 'good');
}

/** B11：消耗一根绳索，从任意层回到地面 */
function useRope(): void {
  const idx = (state.bag ?? []).findIndex((s) => !!s && s.id === 'tool.rope');
  if (idx < 0) { UI.toast('背包里没有绳索（杂货店 300G）', 'bad'); return; }
  Bag.removeFromBag(state.bag, 'tool.rope', 1);
  UI.toast('绳索把你拉回了地面', 'good');
  exitMine();
}

/** 出矿洞回山林洞口（矿洞入口在山林南端 (13,16)(14,16)，农场没有入口） */
function exitMine(): void {
  // 2026-12-02 拓扑修正：矿洞在镇子→山林→矿洞这条线的末端，出洞应当回到山林
  enterWorldScene('forest', { tx: 13, ty: 15, dir: 'up' });
  state.nodes = state.nodes.filter((n) => !n.key.startsWith('m'));
  setMineFloor(0);
  save();
}

/** 补齐旧存档缺失的字段（例如新增工具、新统计项） */
function normalizeState(s: GameState): void {
  // 旧档没有打字模式 → 默认英文模式（原玩法）
  if (s.typingMode !== 'zh' && s.typingMode !== 'en') s.typingMode = 'en';
  if (!s.tools) s.tools = {} as GameState['tools'];
  for (const id of Object.keys(TOOLS) as ToolId[]) {
    if (!s.tools[id]) s.tools[id] = { id, owned: id === 'hoe' || id === 'can', tier: 1, durability: toolMaxDurability(1) };
    // 旧档没有耐久字段 → 按当前等级补满
    const t = s.tools[id];
    if (typeof t.durability !== 'number') t.durability = toolMaxDurability(t.tier);
  }
  if (!s.stats) s.stats = {} as GameState['stats'];
  if (typeof s.stats.fishCaught !== 'number') s.stats.fishCaught = 0;
  if (typeof s.stats.animalsTended !== 'number') s.stats.animalsTended = 0;
  if (typeof s.stats.productsCollected !== 'number') s.stats.productsCollected = 0;
  if (typeof s.stats.chats !== 'number') s.stats.chats = 0;
  if (typeof s.stats.gifts !== 'number') s.stats.gifts = 0;
  if (!Array.isArray(s.hotbar) || s.hotbar.length !== 8) s.hotbar = emptyHotbar();
  if (typeof s.bagSize !== 'number') s.bagSize = s.bag.length;
  if (typeof s.equipSlot !== 'number') s.equipSlot = 0;
  if (!Array.isArray(s.nodes)) s.nodes = makeNodes();
  if (!Array.isArray(s.animals)) s.animals = [];
  for (const a of s.animals) {
    if (typeof a.wool !== 'number') a.wool = a.kind === 'sheep' ? 100 : 0;
    if (typeof a.adult !== 'boolean') a.adult = true;
    if (typeof a.growDays !== 'number') a.growDays = 0;
    if (typeof a.pregnantDays !== 'number') a.pregnantDays = 0;
  }
  // 旧档可能只有 4 个村民；把后来新增的补齐
  if (!Array.isArray(s.villagers)) s.villagers = [];
  for (const id of VILLAGER_ORDER) {
    if (!s.villagers.some((v) => v.id === id)) s.villagers.push(createVillager(id));
  }

  // 旧存档的 plots 只有第一块地，补齐到全部
  if (!Array.isArray(s.plots)) s.plots = [];
  while (s.plots.length < TOTAL_PLOTS) {
    s.plots.push({ tilled: false, crop: null, stage: 0, watered: false, quality: 1 });
  }
  if (s.plots.length > TOTAL_PLOTS) s.plots.length = TOTAL_PLOTS;
  // B3：耕地不再需要购买，farmUnlocked 保留但恒为 3（全部可用）
  s.farmUnlocked = 3;
  // 用户要求"存档无需迁移"：只接受已知场景，其余（含旧坐标档）一律回农场入口
  const VALID_SCENES: SceneId[] = ['farm', 'town', 'forest', 'pasture', 'mill', 'house', 'coop', 'barn', 'mine', 'tavern', 'smith', 'clinic', 'school', 'store', 'church', 'elder', 'house2', 'house3', 'house4', 'greenhouse'];
  if (!VALID_SCENES.includes(s.scene)) s.scene = 'farm';
  if (s.difficulty !== 'easy' && s.difficulty !== 'hard') s.difficulty = 'normal';
  // 旧档没有加工台字段
  if (s.crafting === undefined) s.crafting = null;
  // B13：设施字段不存在时赠送一台工作台（用户要求存档无需迁移，旧 task 保留在 crafting）
  if (!Array.isArray(s.facilities)) {
    const starter: Facility = { id: 'f1', kind: 'workbench', tx: 15, ty: 22, job: s.crafting ?? null };
    s.facilities = [starter];
  }
  // B11：矿洞刷矿记录
  if (!Array.isArray(s.shaftUnlocked)) s.shaftUnlocked = [];
  if (typeof s.greenhouseBuild !== 'number') s.greenhouseBuild = 0;
  if (!Array.isArray(s.seedlings)) s.seedlings = [];
  if (!s.mineLoot || typeof s.mineLoot !== 'object') s.mineLoot = {};
  // 旧档没有委托
  if (!Array.isArray(s.requests)) s.requests = [];
  // 旧档没有遗物记录
  if (!Array.isArray(s.relics)) s.relics = [];
}

function newState(): GameState {
  const plots: Plot[] = [];
  for (let i = 0; i < TOTAL_PLOTS; i++) {
    plots.push({ tilled: false, crop: null, stage: 0, watered: false, quality: 1 });
  }

  const bag = Bag.emptyBag(16);
  for (const [id, n] of Object.entries(CFG.START_SEEDS)) {
    if (n) Bag.addToBag(bag, Bag.makeStack(Bag.seedItemId(id as CropId), n));
  }

  const hotbar = emptyHotbar();
  hotbar[0] = { type: 'tool', id: 'hoe' };
  hotbar[1] = { type: 'tool', id: 'can' };

  const tools = {} as GameState['tools'];
  for (const id of Object.keys(TOOLS) as ToolId[]) {
    tools[id] = { id, owned: id === 'hoe' || id === 'can', tier: 1, durability: toolMaxDurability(1) };
  }

  const s: GameState = {
    version: 2,
    day: 1,
    time: CFG.DAY_START,
    weather: 'sunny',
    stamina: CFG.STAMINA_MAX,
    coins: CFG.START_COINS,
    plots,
    combo: 0,
    player: { x: 5 * TILE + 24, y: 8 * TILE + 24, dir: 'down', moving: false, walkT: 0 },
    stats: { harvested: 0, sold: 0, earned: 0, actions: 0, maxCombo: 0, daysPlayed: 0, chopped: 0, mined: 0, fishCaught: 0, animalsTended: 0, productsCollected: 0, chats: 0, gifts: 0 },
    todayHarvest: 0,
    todayEarned: 0,
    bag,
    bagSize: 16,
    hotbar,
    equipSlot: 0,
    tools,
    nodes: makeNodes(),
    animals: [],
    villagers: VILLAGER_ORDER.map((id) => createVillager(id)),
    farmUnlocked: 3,   // B3：90 格全部初始可用
    scene: 'farm',
    difficulty: 'normal',
    crafting: null,
    // B13：开局赠送一台工作台，放在 (21,12)（已验合法）
    facilities: [{ id: 'f1', kind: 'workbench', tx: 15, ty: 22, job: null }],
    mineLoot: {},
    shaftUnlocked: [],
    greenhouseBuild: 0,
    seedlings: [],
    requests: [],
    relics: [],
    autoSwitch: true,
    todayCleared: 0,
    typingMode: 'en'
  };

  syncBlockers(s);
  spawnWeeds(s, 6);
  return s;
}

/* ---------------- 节点 ---------------- */

function syncBlockers(s: GameState): void {
  // 订购箱在新地图上没有对应字符，手动加一格阻挡
  for (const o of OBJECTS) if (o.kind === 'order') setNodeBlock(o.tx, o.ty, true);
  for (const n of s.nodes) {
    // 灌木矮，能从上面走过去；其它木头和岩石挡路
    const solid = n.kind === 'rock' || n.kind === 'sapling' || n.kind === 'tree' || n.kind === 'stump';
    if (solid) setNodeBlock(n.tx, n.ty, n.hp > 0);
  }
}

function spawnWeeds(s: GameState, count: number): void {
  // 杂草只长在农场；室内场景直接跳过
  if (getScene() !== 'farm') return;
  const existing = s.nodes.filter((n) => n.kind === 'weed' && n.hp > 0).length;
  const room = Math.max(0, 20 - existing);
  const want = Math.min(count, room);
  let placed = 0;
  let guard = 0;
  while (placed < want && guard < 400) {
    guard++;
    const tx = 1 + Math.floor(Math.random() * (MAP_W - 2));
    const ty = 1 + Math.floor(Math.random() * (MAP_H - 2));

    if (!isOpenGround(tx, ty)) continue;
    if (s.nodes.some((n) => n.tx === tx && n.ty === ty)) continue;
    // 不挡在门口与通道正中，也不长进畜栏 / 小镇
    if (ty === 7 || ty === 8) continue;
    if (inAnimalArea(tx, ty)) continue;
    if (inTownArea(tx)) continue;

    s.nodes.push({
      key: `w:${tx},${ty},${s.day}`,
      kind: 'weed', tx, ty, hp: 1, maxHp: 1, regrowDay: 0
    });
    placed++;
  }
}

function nodeByKey(key: string): ResNode | null {
  for (const n of state.nodes) if (n.key === key) return n;
  return null;
}

/* ---------------- 存档 ---------------- */

function save(): void {
  storage.set(CFG.SAVE_KEY, JSON.stringify(state));
}

function hasSave(): boolean {
  return storage.get(CFG.SAVE_KEY) != null;
}

function loadSave(): boolean {
  try {
    const raw = storage.get(CFG.SAVE_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw) as GameState & { tool?: number; seeds?: Record<string, number>; basket?: Array<{ crop: CropId; quality: number }> };

    if (data.version === 2 && Array.isArray(data.plots) && data.plots.length > 0) {
      state = data;
      normalizeState(state);
      restoreUnlockedAreas();
      syncBlockers(state);
      return true;
    }

    // v1 → v2 迁移
    if (Array.isArray(data.plots) && data.plots.length > 0) {
      state = migrateV1(data);
      normalizeState(state);
      restoreUnlockedAreas();
      save();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** 读档后把已解锁的耕地重新铺成泥土（地形是运行时生成的） */
function restoreUnlockedAreas(): void {
}

interface LegacySave {
  day?: number; time?: number; weather?: GameState['weather']; stamina?: number;
  coins?: number; plots?: Plot[]; player?: GameState['player']; stats?: Partial<GameState['stats']>;
  tool?: number; seeds?: Record<string, number>;
  basket?: Array<{ crop: CropId; quality: number }>;
}

function migrateV1(old: LegacySave): GameState {
  const s = newState();
  if (typeof old.day === 'number') s.day = old.day;
  if (typeof old.time === 'number') s.time = old.time;
  if (old.weather) s.weather = old.weather;
  if (typeof old.stamina === 'number') s.stamina = old.stamina;
  if (typeof old.coins === 'number') s.coins = old.coins;
  if (Array.isArray(old.plots)) s.plots = old.plots;
  if (old.player) s.player = { ...old.player };
  if (old.stats) s.stats = { ...s.stats, ...old.stats } as GameState['stats'];

  // 工具等级继承
  const tier = Math.max(1, Math.min(4, (old.tool ?? 0) + 1));
  s.tools.hoe.tier = tier;
  s.tools.can.tier = tier;

  // 种子与出货篮转入背包
  s.bag = Bag.emptyBag(s.bagSize);
  if (old.seeds) {
    for (const [id, n] of Object.entries(old.seeds)) {
      if (n > 0) Bag.addToBag(s.bag, Bag.makeStack(Bag.seedItemId(id as CropId), n));
    }
  }
  if (Array.isArray(old.basket)) {
    for (const b of old.basket) {
      Bag.addToBag(s.bag, Bag.makeStack(Bag.cropItemId(b.crop), 1, b.quality));
    }
  }
  return s;
}

/* ---------------- 数值 ---------------- */


function toolTier(tool: ToolId | null): number {
  return tool ? state.tools[tool].tier : 1;
}

function actionCost(info: ActionInfo, grids = 1): { stamina: number; time: number } {
  let base: { stamina: number; time: number };
  if (info.tool) {
    const def = TOOLS[info.tool];
    // B2：体力按实际格数线性累加，扩格不省体力；不提前取整（否则秘银 90×2×0.8 会被算成 180）
    base = { stamina: def.stamina * tierInfo(toolTier(info.tool)).stamina * grids, time: def.time };
  } else if (info.kind === 'plant') {
    base = { stamina: CFG.COST.plant.stamina, time: CFG.COST.plant.time };
  } else {
    base = { stamina: CFG.COST.harvest.stamina, time: CFG.COST.harvest.time };
  }
  const night = state.time >= CFG.NIGHT_FROM;
  const mult = (night ? 2 : 1) * festivalEffects(state.day).staminaMult;
  // B2：扩格时保留 1 位小数，让 90 格浇水总消耗 = 格数×单格×tier倍率
  // （铜180/银162/金153/秘银144），不因每次取整而偏低。
  const raw = base.stamina * mult;
  return { stamina: Math.max(1, Math.round(raw * 10) / 10), time: base.time };
}

function checkComboHeal(): void {
  if (CFG.COMBO_HEAL_AT.includes(state.combo)) {
    state.stamina = Math.min(CFG.STAMINA_MAX, state.stamina + CFG.COMBO_HEAL);
    UI.toast(`连击 ×${state.combo}！干劲上来了（体力 +${CFG.COMBO_HEAL}）`, 'good');
  }
}

/* ---------------- 动作应用 ---------------- */

function plotCenter(i: number): { x: number; y: number } {
  // B14：>=90 的是温室槽位
  const { tx, ty } = i < PLOT_COUNT ? plotTileOf(i) : { tx: 0, ty: 0 };
  if (i >= PLOT_COUNT) {
    const gi = i - PLOT_COUNT;
    const slots = GREENHOUSE_SLOTS[gi];
    if (slots) return { x: slots.tx * TILE + TILE / 2, y: slots.ty * TILE + TILE / 2 };
  }
  return { x: tx * TILE + TILE / 2, y: ty * TILE + TILE / 2 };
}

function applyAction(p: Pending, perfect: boolean): void {
  switch (p.kind) {
    case 'till': {
      for (const i of p.plots) {
        state.plots[i].tilled = true;
        const c = plotCenter(i);
        burst(c.x, c.y + 10, '#8b6a44', 10);
      }
      const first = plotCenter(p.plots[0]);
      floatText(first.x, first.y - 12, '开垦', '#ffe9a8');
      Sound.play('till');
      break;
    }
    case 'plant': {
      const i = p.plots[0];
      const cropId = p.crop;
      if (!cropId) return;
      const plot = state.plots[i];
      // 未做项补全：育苗——有该作物的成品苗则消耗它，跳过 1 个生长阶段（最短 1 天）
      const nowAbs = absoluteMinutes(state.day, state.time);
      const si = (state.seedlings ?? []).findIndex((sd) => sd.seed === Bag.seedItemId(cropId) && nowAbs >= sd.doneAt);
      const usedSeedling = si >= 0;
      plot.crop = cropId;
      const def0 = CROPS[cropId];
      plot.stage = usedSeedling ? seedlingStageHeadStart(def0.days) : 0;
      plot.growth = 0;
      plot.watered = false;
      plot.quality = 1;
      if (usedSeedling) {
        state.seedlings!.splice(si, 1);
        floatText(plotCenter(i).x, plotCenter(i).y - 14, '育苗 −1 天', '#d8f5c0');
      } else {
        Bag.removeFromBag(state.bag, Bag.seedItemId(cropId), 1);
      }
      const c = plotCenter(i);
      burst(c.x, c.y + 12, '#9ad06a', 8);
      floatText(c.x, c.y - 12, tr('种下 {n}', 'Planted {n}', { n: cropName(cropId) }), '#d8f5c0');
      Sound.play('plant');
      if (!isInSeason(CROPS[cropId], seasonOfDay(state.day))) {
        UI.toast(tr('{n}不是当季作物，会长得慢一倍', '{n} is out of season — it will grow at half speed', { n: cropName(cropId) }), 'bad');
      }
      break;
    }
    case 'water': {
      for (const i of p.plots) {
        const plot = state.plots[i];
        plot.watered = true;
        if (perfect && plot.quality < 5) plot.quality++;
        const c = plotCenter(i);
        burst(c.x, c.y, 'rgba(140,210,240,.9)', 8);
      }
      const c0 = plotCenter(p.plots[0]);
      floatText(c0.x, c0.y - 12, perfect ? '浇水 ★' : '浇水', '#cdeaff');
      Sound.play('water');
      break;
    }
    case 'harvest': {
      const i = p.plots[0];
      const plot = state.plots[i];
      const cropId = plot.crop;
      if (!cropId) return;
      const def = CROPS[cropId];
      const fest = festivalEffects(state.day);
      // B9：复收作物首收按品质，再生收固定 1 星、单价 ×0.6（由 sellPrice 的 quality=1 体现）
      const isRegrow = !!def.regrow && (plot.harvests ?? 0) > 0;
      const q = isRegrow ? 1 : Math.min(5, plot.quality + (perfect ? 1 : 0) + fest.qualityBonus);
      const harvestStack = Bag.makeStack(Bag.cropItemId(cropId), def.yield ?? 1, q);
      if (isRegrow) harvestStack.regrow = true;
      Bag.addToBag(state.bag, harvestStack);
      state.todayHarvest++;
      state.stats.harvested++;
      if (def.regrow && (plot.harvests ?? 0) < 4) {
        // 复收：不清 crop，只重置生长计时，累计收获次数（一季最多 4 次含首收）
        plot.harvests = (plot.harvests ?? 0) + 1;
        plot.stage = Math.max(0, def.days - def.regrow);
        plot.growth = 0;
        plot.watered = false;
      } else {
        plot.crop = null;
        plot.stage = 0;
        plot.growth = 0;
        plot.watered = false;
        plot.quality = 1;
        plot.harvests = 0;
      }
      const c = plotCenter(i);
      burst(c.x, c.y, def.fruit, 16, 1.2);
      burst(c.x, c.y, '#ffe9a8', 6, 1.4);
      floatText(c.x, c.y - 14, `${cropName(cropId)} ${'★'.repeat(q)}`, '#fff2b8', 15);
      Sound.play('harvest');
      break;
    }
    case 'chop':
    case 'mine':
    case 'cut': {
      const node = p.nodeKey ? nodeByKey(p.nodeKey) : null;
      if (!node) return;
      hitNode(node, p.tool as ToolId, perfect);
      break;
    }
    default:
      break;
  }
}

function hitNode(node: ResNode, tool: ToolId, perfect: boolean): void {
  const def = NODE_DEFS[node.kind as NodeKind];
  const tier = toolTier(tool);
  const c = { x: node.tx * TILE + TILE / 2, y: node.ty * TILE + TILE / 2 };

  node.hp -= hitCount(tool);

  if (node.hp > 0) {
    if (node.kind === 'tree') {
      burst(c.x, c.y - 20, '#8a6038', 10);
      Sound.play('till');
      floatText(c.x, c.y - 40, `${node.hp}/${node.maxHp}`, '#ffd9a0', 12);
    } else if (node.kind === 'rock') {
      burst(c.x, c.y - 8, '#b3aca4', 12);
      Sound.play('till');
      floatText(c.x, c.y - 30, `${node.hp}/${node.maxHp}`, '#e0dcd6', 12);
    } else {
      Sound.play('harvest');
    }
    return;
  }

  // 击破
  node.hp = 0;
  const mult = dropMultiplier(tool, tier);
  const n = Math.max(1, (def.dropMin + Math.floor(Math.random() * (def.dropMax - def.dropMin + 1))) * mult);
  const left = Bag.addToBag(state.bag, Bag.makeStack(def.drop, n));
  const got = n - left;

  if (got > 0) {
    const itemDef = getDef(def.drop);
    floatText(c.x, c.y - 16, `+${got} ${itemDef?.name ?? ''}`, '#ffe9a8', 14);
    burst(c.x, c.y, '#f0c86a', 12);
  }
  if (left > 0) UI.toast('背包满了，有些东西散落在地里消失了', 'bad');

  if (isWoodKind(node.kind)) {
    state.stats.chopped++;
    Sound.play('harvest');
  } else if (node.kind === 'rock') {
    state.stats.mined++;
  } else {
    state.todayCleared++;
    state.nodes = state.nodes.filter((x) => x.key !== node.key);
  }

  if (def.regrow > 0) {
    node.regrowDay = state.day + def.regrow;
  }
  syncBlockers(state);
  void perfect;
}

/* ---------------- 消耗 ---------------- */

function spend(p: Pending): void {
  state.stamina = Math.max(0, state.stamina - p.stamina);
  state.time += p.time;
  state.stats.actions++;
  // 用工具干的活才会磨损（徒手的播种/收获不算）；B2：按实际格数扣
  if (p.tool) wearTool(p.tool, Math.max(1, p.plots.length));
  currentLabel = '走近田地，按空格开始劳作';
  UI.resetTypingCache();
  if (state.time >= 26 * 60) {
    UI.toast('已经凌晨两点了，眼前一黑……', 'bad');
    if (state.stamina > 0) state.stamina = 0;
    faint();
    return;
  }
  if (state.stamina <= 0) faint();
}

/** 消耗耐久；grids=实际格数，归零时提示坏了 */
function wearTool(tool: ToolId, grids = 1): void {
  const t = state.tools[tool];
  if (!t) return;
  const before = t.durability;
  t.durability = Math.max(0, t.durability - wearPerUse(t.tier, grids));

  if (before > 0 && t.durability <= 0) {
    UI.toast(`${TOOLS[tool].name}坏了！得修一修才能继续用`, 'bad');
    Sound.play('fail');
  } else if (durabilityRatio(t.durability, t.tier) < DURABILITY_WARN && durabilityRatio(before, t.tier) >= DURABILITY_WARN) {
    UI.toast(`${TOOLS[tool].name}快磨坏了，记得修`, 'bad');
  }
}

/* ---------------- 钓鱼 ---------------- */

function canHoldFish(): boolean {
  return state.bag.some((s) => s === null || s.kind === 'fish');
}

function startFishing(spot?: import('./world').FishSpotDef): void {
  const cost = actionCost({ kind: 'fish', tool: 'rod', tx: 0, ty: 0, plotIndex: -1, nodeKey: null, needsSeed: false, label: '钓鱼' });
  if (state.stamina < cost.stamina) {
    UI.toast('体力不够了，回屋睡觉吧', 'bad');
    return;
  }
  if (!canHoldFish()) {
    UI.toast('背包满了，先去出货或者整理一下', 'bad');
    return;
  }

  const tier = state.tools.rod.tier;
  const t = tierInfo(tier);
  // B12：鱼群过滤上下文（季节/钓位/时段/天气）
  fishing.ctx = spot ? {
    season: seasonOfDay(state.day),
    spot: state.scene === 'mine' ? 'lake' : spot.id,
    hour: Math.floor(state.time / 60),
    weather: state.weather
  } : undefined;
  const castWord = makeWord('fish', bandFor(TOOLS.rod.band), '抛竿');

  pending = {
    kind: 'fishCast',
    tool: 'rod',
    plots: [],
    nodeKey: null,
    stamina: cost.stamina,
    time: cost.time,
    label: '抛竿'
  };

  currentLabel = `钓鱼 · ${['铜', '银', '金', '秘银'][tier - 1]}钓竿`;
  fishing.tier = tier;
  fishing.phase = 'idle';
  UI.resetTypingCache();
  UI.resetFishingCache();
  const dp = typingParams(t.tolerance, t.time);
  session.start([castWord], dp.tolerance, dp.timeMult, performance.now());
}

function beginWaiting(): void {
  const [lo, hi] = BITE_DELAY;
  fishing.phase = 'wait';
  fishing.biteAt = performance.now() + lo + Math.random() * (hi - lo);
  fishing.window = biteWindow(fishing.tier);
  currentLabel = `钓鱼 · ${['铜', '银', '金', '秘银'][fishing.tier - 1]}钓竿`;
  UI.resetFishingCache();
  UI.toast('盯着浮标……');
}

function tickFishing(now: number): void {
  if (fishing.phase === 'wait') {
    if (now >= fishing.biteAt) {
      fishing.phase = 'bite';
      fishing.biteEnd = now + fishing.window;
      fishing.fish = pickFish(fishing.tier, fishing.ctx);
      Sound.play('bite');
      UI.resetFishingCache();
    }
    return;
  }
  if (fishing.phase === 'bite' && now > fishing.biteEnd) {
    escapeFish('等太久，鱼吐钩跑了');
  }
}

function onReelPress(now: number): void {
  if (fishing.phase !== 'bite' || !fishing.fish) return;

  const left = Math.max(0, fishing.biteEnd - now);
  const ratio = left / fishing.window;
  fishing.quality = ratio > 0.85 ? 5 : ratio > 0.7 ? 4 : ratio > 0.5 ? 3 : ratio > 0.25 ? 2 : 1;

  const tier = fishing.tier;
  const t = tierInfo(tier);
  const fish = fishing.fish;

  fishing.phase = 'reel';
  pending = {
    kind: 'fishReel',
    tool: 'rod',
    plots: [],
    nodeKey: null,
    stamina: 0,
    time: 0,
    label: `收线 ${fish.zh}`
  };

  currentLabel = `收线 · ${fish.zh}`;
  UI.resetTypingCache();
  UI.resetFishingCache();
  // 收线词的难度跟着这条鱼的价值走：稀有的鱼要打更长的词
  const reelWord = makeWord('fish', bandForValue(fish.price), `收线 · ${fish.zh}`);
  const dp = typingParams(t.tolerance, t.time);
  session.start([reelWord], dp.tolerance, dp.timeMult, performance.now());
}

function finishReel(perfect: boolean): void {
  const fish = fishing.fish;
  if (!fish) {
    fishing.phase = 'idle';
    return;
  }
  const q = Math.min(5, fishing.quality + (perfect ? 1 : 0) + festivalEffects(state.day).qualityBonus);
  const leftover = Bag.addToBag(state.bag, Bag.makeStack(`fish.${fish.id}`, 1, q));

  if (leftover > 0) {
    UI.toast('背包满了，鱼滑回了水里', 'bad');
  } else {
    state.stats.fishCaught++;
    state.combo++;
    state.stats.maxCombo = Math.max(state.stats.maxCombo, state.combo);
    checkComboHeal();
    Sound.play(perfect ? 'perfect' : 'coin');
    floatText(state.player.x, state.player.y - 52, `${fish.zh} ${'★'.repeat(q)}`, '#cdeaff', 15);
    UI.toast(`钓到 ${fish.zh}！${'★'.repeat(q)}`, 'good');
    burst(state.player.x, state.player.y - 30, '#8cd2f0', 16, 1.2);
  }

  fishing.phase = 'idle';
  fishing.fish = null;
  currentLabel = '走近田地，按空格开始劳作';
  UI.resetTypingCache();
  UI.resetHotbarCache();
}

function escapeFish(reason: string): void {
  fishing.phase = 'idle';
  fishing.fish = null;
  state.combo = 0;
  currentLabel = '走近田地，按空格开始劳作';
  UI.resetTypingCache();
  UI.resetFishingCache();
  UI.toast(reason, 'bad');
  if (state.stamina <= 0) faint();
}

function cancelFishing(): void {
  if (fishing.phase !== 'wait' && fishing.phase !== 'bite') return;
  fishing.phase = 'idle';
  fishing.fish = null;
  currentLabel = '走近田地，按空格开始劳作';
  UI.resetFishingCache();
  UI.toast('收竿了');
}

/* ---------------- 开始一次劳作 ---------------- */

/**
 * 多目标格（B2）：铜 1×1 / 银金 1×3（沿朝向竖排）/ 秘银 3×3（以目标格为中心）。
 * 只对整地与浇水有效；无效格（越界/未开垦/非田/未解锁）不计入、不扣体力。
 */
function collectPlots(info: ActionInfo): number[] {
  if (info.plotIndex < 0) return [];
  const tool = info.tool;
  const max = tool ? multiTarget(tool, toolTier(tool)) : 1;
  if (max <= 1) return [info.plotIndex];

  const { tx, ty } = plotTileOf(info.plotIndex);
  const dv: Record<string, [number, number]> = {
    up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0]
  };
  const [fx, fy] = dv[state.player.dir];

  // 3×3：以目标格为中心，沿朝向与其垂直方向各 ±1
  // 1×3：沿朝向从目标格起连续 3 格
  const tiles: Array<[number, number]> = [];
  if (max === 9) {
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        tiles.push([tx + fx * a - fy * b, ty + fy * a + fx * b]);
      }
    }
  } else {
    for (let step = 0; step < max; step++) tiles.push([tx + fx * step, ty + fy * step]);
  }

  const out: number[] = [];
  const seen = new Set<number>();
  for (const [nx, ny] of tiles) {
    const pi = plotIndexOf(nx, ny);
    if (pi < 0) continue;                                   // 越界
    if (!areaUnlocked(plotAreaOf(pi), state.farmUnlocked)) continue; // 未解锁
    const plot = state.plots[pi];
    if (info.kind === 'till') {
      if (plot.tilled) continue;                            // 已开垦不是有效目标
    } else if (info.kind === 'water') {
      if (!plot.tilled || !plot.crop || plot.watered) continue; // 非田/无作物/已浇过
    } else continue;                                         // 播种/收获不扩格
    if (seen.has(pi)) continue;
    seen.add(pi);
    out.push(pi);
  }
  // 目标格自身即使不符合附加条件也要保留（它就是玩家瞄准的那格）
  if (!seen.has(info.plotIndex)) out.unshift(info.plotIndex);
  return out;
}

/**
 * 按「动作 + 价值」生成要打的词。
 * 词义与玩法解耦：这里只决定类别与难度档，词本身来自词库。
 */
function buildWords(info: ActionInfo, crop: CropId | null): Word[] {
  switch (info.kind) {
    case 'till':
      return makeWords('farm', bandFor(TOOLS.hoe.band), info.label, 1);
    case 'water':
      return makeWords('farm', bandFor(TOOLS.can.band), info.label, 1);
    case 'plant':
      return makeWords('farm', bandFor(1), info.label, 1);
    case 'harvest': {
      // 收获两词连打，难度跟着作物的售价走
      const price = crop ? CROPS[crop].price : 120;
      return makeWords('farm', bandFor(bandForValue(price)), info.label, 2);
    }
    case 'chop':
    case 'mine':
    case 'cut':
    case 'fish': {
      const tool = (info.tool ?? 'hoe') as ToolId;
      const def = TOOLS[tool];
      return makeWords(def.wordCat, bandFor(def.band), info.label, repeatCount(tool));
    }
    default:
      return [];
  }
}

function startAction(info: ActionInfo): void {
  if (session.active) return;

  // 工具坏了不能干活
  if (info.tool) {
    const t = state.tools[info.tool];
    if (t && t.durability <= 0) {
      UI.toast(`${TOOLS[info.tool].name}已经坏了，去订购箱修一下`, 'bad');
      return;
    }
  }

  // B2：先算出实际处理的格数，体力按格数计
  const plots = collectPlots(info);
  const grids = plots.length;
  const cost = actionCost(info, grids);
  if (state.stamina < cost.stamina) {
    UI.toast('体力不够了，回屋睡觉吧', 'bad');
    return;
  }

  // 背包空间预检
  if (info.kind === 'harvest') {
    const plot = state.plots[info.plotIndex];
    if (plot.crop) {
      const probe = Bag.makeStack(Bag.cropItemId(plot.crop), 1, plot.quality);
      if (!Bag.canFit(state.bag, probe)) {
        UI.toast('背包满了，先去出货或者整理一下', 'bad');
        return;
      }
    }
  }

  // 播种的作物来源：手里的种子 → 没有种子时用育苗台育好的苗
  const crop = info.kind === 'plant'
    ? (cropIdFromSeed(heldSeedId(state)) ?? cropIdFromSeed(readySeedlingSeed()))
    : info.plotIndex >= 0 ? state.plots[info.plotIndex].crop : null;

  if (info.kind === 'plant' && !crop) return;
  // B8：冬季露天禁播；温室专属作物只能在温室种
  if (info.kind === 'plant' && crop) {
    if (!canPlantAt(CROPS[crop], seasonOfDay(state.day), state.scene)) {
      UI.toast(CROPS[crop].greenhouseOnly
        ? `${cropName(crop)}只能在温室种植`
        : '冬天不能在露天播种，去温室吧', 'bad');
      return;
    }
  }

  const tier = toolTier(info.tool);
  const t = tierInfo(tier);
  const timeScale = info.tool ? TOOLS[info.tool].timeScale : 1;

  pending = {
    kind: info.kind,
    tool: info.tool,
    plots,
    nodeKey: info.nodeKey,
    crop: crop ?? undefined,
    stamina: cost.stamina,
    time: cost.time,
    label: info.label
  };

  const words = buildWords(info, crop ?? null);
  currentLabel = info.tool
    ? `${info.label} · ${['铜', '银', '金', '秘银'][tier - 1]}${TOOLS[info.tool].name}`
    : info.label;

  UI.resetTypingCache();
  const dp = typingParams(t.tolerance, t.time * timeScale);
  startTyping(words, dp.tolerance, dp.timeMult, performance.now());
}

function cropIdFromSeed(seedItemId: string | null): CropId | null {
  if (!seedItemId) return null;
  const id = seedItemId.replace('seed.', '') as CropId;
  return CROPS[id] ? id : null;
}

/* ---------------- 交互 ---------------- */

/** 只读查询面前格子是什么（不含动作解析） */
function targetAtSafe(tx: number, ty: number) {
  return targetAt(tx, ty);
}

/** 门：在农场走进建筑，在室内走回农场；在室外出口格按朝向切换场景 */
function useDoor(tx: number, ty: number): void {
  const s = state.scene;
  if (s === 'farm') {
    if (tx === FARM_DOORS.house.tx && ty === FARM_DOORS.house.ty) { enterScene('house'); return; }
    if (tx === FARM_DOORS.coop.tx && ty === FARM_DOORS.coop.ty) { enterScene('coop'); return; }
    if (tx === FARM_DOORS.barn.tx && ty === FARM_DOORS.barn.ty) { enterScene('barn'); return; }
    // 风车：农场东侧那栋，门字符 w (34,17)
    if (tx === FARM_DOORS.mill.tx && ty === FARM_DOORS.mill.ty) { enterScene('mill'); return; }
    // B14：温室门 (15,27)——未完工时显示建造面板
    if (tx === FARM_DOORS.green.tx && ty === FARM_DOORS.green.ty) {
      if ((state.greenhouseBuild ?? 0) < 4) { openGreenhouseBuild(); return; }
      enterScene('greenhouse'); return;
    }
  } else if (s === 'mine') {
    exitMine();
    return;
  } else if (isShopScene(s)) {
    exitShop();
    return;
  } else if (isIndoor(s)) {
    exitToFarm();
    return;
  }
  // 草场小棚：目前是空壳（D5 §2 设计里就写明 P3c 再接牧场工具）
  if (s === 'pasture' && tx === 16 && ty === 6) {
    UI.toast('小棚还空着——以后这里放剪毛/挤奶的工具台', 'bad');
    return;
  }
  // 场景出口格（farm/town/forest 的 > / ^）：用【玩家所站格】判定（不是面前格）
  const px = Math.floor(state.player.x / TILE);
  const py = Math.floor((state.player.y - 6) / TILE);
  const dir = exitDirAt(px, py);
  if (dir) {
    const target = exitTarget(dir);
    if (target) { enterWorldScene(target.to, target.spawn); return; }
  }
}

/** B3：切到另一个室外场景并落到指定格（farm/town/forest 通用） */
function enterWorldScene(id: 'farm' | 'town' | 'forest' | 'pasture', spot: { tx: number; ty: number; dir: Dir }): void {
  state.scene = id;
  buildScene(id);
  // D5：进草场 = 放牧，成年动物当晚产出 +1、好感 +1
  if (id === 'pasture') for (const a of state.animals) if (a.adult) a.grazed = true;
  if (id === 'farm') syncBlockers(state);
  // 草场闸门：关着时 (7,9) 必须阻挡，否则围栏形同虚设
  if (id === 'pasture') syncPastureGate();
  applySeason(seasonOfDay(state.day));
  rebuildSceneBase();
  UI.fadeScene();
  state.player.x = spot.tx * TILE + TILE / 2;
  state.player.y = spot.ty * TILE + TILE / 2;
  state.player.dir = spot.dir;
  state.player.moving = false;
  Sound.play('click');
  UI.resetHotbarCache();
  save();
}

/** 草场放牧区闸门位置（D5 §2：围栏下沿唯一的缺口） */
const PASTURE_GATE = { tx: 7, ty: 9 };

/** 把闸门开关状态同步成碰撞阻挡（关=阻挡，开=可通行） */
function syncPastureGate(): void {
  const open = !!state.pastureGateOpen;
  // 显式指定 'pasture'：这个函数可能在模块 scene 还没切到草场时被调用，
  // 用 setNodeBlock 会把阻挡写到别的场景的 key 上（踩过）。
  setSceneBlock('pasture', PASTURE_GATE.tx, PASTURE_GATE.ty, !open);
  setPastureGateOpen(open);
}

/** 开关放牧区闸门 */
function togglePastureGate(): void {
  // 玩家站在闸门格上时不许关，否则会被卡在围栏里
  if (state.pastureGateOpen) {
    const px = Math.floor(state.player.x / TILE);
    const py = Math.floor((state.player.y - 6) / TILE);
    if (px === PASTURE_GATE.tx && py === PASTURE_GATE.ty) {
      UI.toast('你正站在闸门下，先走开再关', 'bad');
      return;
    }
  }
  state.pastureGateOpen = !state.pastureGateOpen;
  syncPastureGate();
  rebuildSceneBase();
  UI.toast(state.pastureGateOpen ? '打开了放牧区闸门' : '关上了放牧区闸门', 'good');
  Sound.play('click');
  save();
}

/** 梯子：向上回上一层（第 1 层则回农场），向下进下一层；10/20 层竖井单向向下 */
function useLadder(tx: number, ty: number): void {
  const r = MINE_ROOM;
  const floor = getMineFloor();
  const isUp = tx === r.up.tx && ty === r.up.ty;

  if (isUp) {
    if (floor <= 1) { exitMine(); return; }
    // 未做项：竖井单向——从 10/20 层不能坐梯子上来，只能走或绳索
    if (isShaftFloor(floor)) {
      UI.toast('竖井只能向下，回地面请用绳索或逐层上梯', 'bad');
      return;
    }
    enterMine(floor - 1);
    return;
  }
  // 下梯：站在 10/20 层时先解锁竖井，可直接跳到 11/21 层
  if (isShaftFloor(floor)) { openShaftPanel(floor); return; }
  if (floor < MINE_FLOORS) {
    enterMine(floor + 1);
  } else {
    UI.toast('这里已经是最深处了', 'bad');
  }
}

/** 未做项补全：温室建造——第 1 年秋季解锁，木材 80 + 1500G，施工 3 天 */
function openGreenhouseBuild(): void {
  const progress = state.greenhouseBuild ?? 0;
  const season = seasonOfDay(state.day);
  const year = Math.floor((state.day - 1) / (28 * 4)) + 1;
  const canStart = year >= 1 && season === 'autumn';
  if (progress === 0) {
    UI.showModal('🏗️ 温室工地',
      `<p>这块地能盖温室：四季可种、冬季唯一能播种的地方。</p>
       <p class="dim">解锁：第 1 年秋季（现在是第 ${year} 年 ${seasonLabel(season)}）· 木材 ×80 + 1500G · 施工 3 天</p>`,
      [
        { label: '开工建造', cls: canStart ? 'green' : 'ghost', onClick: () => {
          if (!canStart) { UI.toast('要等到第 1 年秋季才能开工', 'bad'); return; }
          if (state.coins < 1500) { UI.toast('金币不够（需要 1500G）', 'bad'); return; }
          if (Bag.countInBag(state.bag, 'mat.wood') < 80) { UI.toast('木材不够（需要 80）', 'bad'); return; }
          state.coins -= 1500;
          Bag.removeFromBag(state.bag, 'mat.wood', 80);
          state.greenhouseBuild = 1;
          UI.toast('温室开工，明天继续施工', 'good');
          save();
        } },
        { label: '离开', cls: 'ghost', onClick: () => UI.hideModal() }
      ]);
    return;
  }
  UI.showModal('🏗️ 温室工地',
    `<p>施工进度：<b>${progress} / 3 天</b></p><p class="dim">每天来这里推进一天，完工后就能进去种冬季作物。</p>`,
    [
      { label: '施工一天', cls: 'green', onClick: () => { state.greenhouseBuild = Math.min(4, progress + 1); UI.toast(state.greenhouseBuild === 4 ? '温室完工！' : `施工进度 ${state.greenhouseBuild}/3`, 'good'); save(); } },
      { label: '离开', cls: 'ghost', onClick: () => UI.hideModal() }
    ]);
}

/** 竖井层：第 10 / 20 层；下去落在 11 / 21 层 */
function isShaftFloor(floor: number): boolean { return floor === 10 || floor === 20; }
function shaftTarget(floor: number): number { return floor + 1; }

/** 竖井面板：未解锁则花材料+钱解锁，解锁后单向向下 */
function openShaftPanel(floor: number): void {
  const unlocked = state.shaftUnlocked ?? [];
  const target = shaftTarget(floor);
  if (!unlocked.includes(floor)) {
    const cost = floor === 10 ? 1200 : 3000;
    const wood = floor === 10 ? 20 : 40;
    UI.showModal(
      '🕳️ 竖井',
      `<p>这是一口单向竖井，下去直接到 <b>第 ${target} 层</b>，不能坐上来。</p>
       <p class="dim">解锁需要 ${cost}G + 木材 ×${wood}（持有 ${state.coins}G / ${Bag.countInBag(state.bag, 'mat.wood')} 木材）</p>`,
      [
        { label: '解锁并下井', cls: 'green', onClick: () => {
          if (state.coins < cost) { UI.toast('金币不够', 'bad'); return; }
          if (Bag.countInBag(state.bag, 'mat.wood') < wood) { UI.toast('木材不够', 'bad'); return; }
          state.coins -= cost;
          Bag.removeFromBag(state.bag, 'mat.wood', wood);
          state.shaftUnlocked = [...(state.shaftUnlocked ?? []), floor];
          UI.hideModal();
          enterMine(target);
          UI.toast(`竖井直通第 ${target} 层`, 'good');
        } },
        { label: '再想想', cls: 'ghost', onClick: () => UI.hideModal() }
      ]
    );
    return;
  }
  UI.showModal('🕳️ 竖井', `<p>已解锁。下去直接到第 ${target} 层，不能坐上来。</p>`, [
    { label: `下到第 ${target} 层`, cls: 'green', onClick: () => { UI.hideModal(); enterMine(target); } },
    { label: '取消', cls: 'ghost', onClick: () => UI.hideModal() }
  ]);
}

function enterScene(id: 'house' | 'coop' | 'barn' | 'greenhouse' | 'mill'): void {
  state.scene = id;
  buildScene(id);
  applySeason(seasonOfDay(state.day));
  rebuildSceneBase();
  UI.fadeScene();
  const r = ROOMS[id];
  state.player.x = r.spawn.tx * TILE + TILE / 2;
  state.player.y = r.spawn.ty * TILE + TILE / 2;
  state.player.dir = r.spawn.dir;
  state.player.moving = false;
  Sound.play('click');
  UI.resetHotbarCache();
  save();
  UI.toast(id === 'house' ? '回到了家' : id === 'coop' ? '走进鸡舍' : id === 'barn' ? '走进牛棚' : '走进温室', 'good');
}

function exitToFarm(): void {
  const from = state.scene === 'greenhouse' ? 'green'
    : state.scene === 'mill' ? 'mill'
    : state.scene as 'house' | 'coop' | 'barn';
  state.scene = 'farm';
  buildScene('farm');
  // 恢复已解锁的耕地与动态阻挡（树/岩石）
  syncBlockers(state);
  applySeason(seasonOfDay(state.day));
  rebuildSceneBase();
  UI.fadeScene();
  const spot = farmExitSpot(from);
  state.player.x = spot.tx * TILE + TILE / 2;
  state.player.y = spot.ty * TILE + TILE / 2;
  state.player.dir = spot.dir;
  state.player.moving = false;
  Sound.play('click');
  UI.resetHotbarCache();
  save();
}

/** 床边确认睡觉 */
function askSleep(): void {
  UI.showModal(
    '床',
    `<p>要睡觉吗？</p>
     <p class="dim">睡觉会结束第 ${state.day} 天。浇过水的作物会在夜里生长，动物也会结算。</p>`,
    [
      { label: '再待会儿', cls: 'ghost', onClick: () => UI.hideModal() },
      { label: '睡觉', cls: 'green', onClick: () => { UI.hideModal(); sleep(); } }
    ]
  );
}

/* ---------------- 加工台 ---------------- */

/** 统计背包里某物品的数量 */
function bagCount(id: string): number {
  let n = 0;
  for (const s of state.bag) if (s && s.id === id) n += s.qty;
  return n;
}

/** B13：第一台工作台的加工槽（旧档兼容 crafting 字段） */
function workbench(): Facility | null {
  const fs = state.facilities ?? [];
  return fs.find((f) => f.kind === 'workbench') ?? fs[0] ?? null;
}
function currentJob() {
  const f = workbench();
  return f?.job ?? state.crafting ?? null;
}
function setCurrentJob(job: CraftingJob | null): void {
  const f = workbench();
  if (f) f.job = job;
  state.crafting = job;
}

function openCraftPanel(): void {
  const job = currentJob();
  const nowAbs = absoluteMinutes(state.day, state.time);

  // 顶部：当前任务状态
  let jobHtml: string;
  if (!job) {
    jobHtml = `<p class="dim">加工台空着。放下原料，等它慢慢做好。</p>`;
  } else {
    const recipe = recipeById(job.recipeId);
    const done = nowAbs >= job.doneAt;
    const name = recipe ? outName(recipe) : '??';
    jobHtml = done
      ? `<div class="craft-job done"><span class="cj-ico">✅</span>
           <span class="cj-main"><b>${name}</b><span class="cj-sub">已做好，可以取走</span></span></div>`
      : `<div class="craft-job"><span class="cj-ico">⏳</span>
           <span class="cj-main"><b>${name}</b><span class="cj-sub">${remainingText(job, state.day, state.time)}</span></span></div>`;
  }

  // 配方列表
  const rows = CRAFT_RECIPES.map((r) => {
    const have = r.input.every((i) => bagCount(i.id) >= i.qty);
    const busy = !!job;
    const out = getDef(r.out);
    const can = have && !busy;
    const gross = (out?.price ?? 0) - r.input.reduce((sum, i) => sum + (getDef(i.id)?.price ?? 0) * i.qty, 0);
    return `<div class="craft-row${can ? '' : ' cant'}">
      <div class="cr-main">
        <div class="nm">${out?.icon ?? ''} ${out?.name ?? r.out} <span class="dm">${inputText(r)}</span></div>
        <div class="dt">${Math.round(r.minutes / 60 * 10) / 10} 小时 · 售价 ${out?.price ?? 0}G
          <span class="cr-gain ${gross >= 0 ? 'up' : 'down'}">${gross >= 0 ? '+' : ''}${gross}G</span></div>
      </div>
      <button class="btn small" data-craft="${r.id}" ${can ? '' : 'disabled'}>${busy ? '占用中' : have ? '开始' : '缺料'}</button>
    </div>`;
  }).join('');

  UI.showModal(
    '加工台',
    `<p class="dim">把原料加工成更值钱的东西。一次只能做一样，需要等一段时间。</p>
     ${jobHtml}
     <div class="craft-list">${rows}</div>`,
    [
      ...(job && nowAbs >= job.doneAt
        ? [{ label: '取出', cls: 'green', onClick: () => collectCraft() }]
        : []),
      { label: t('关闭', 'Close'), cls: 'ghost', onClick: () => UI.hideModal() }
    ]
  );

  document.querySelectorAll<HTMLElement>('[data-craft]').forEach((el) => {
    el.addEventListener('click', () => startCraft(el.dataset.craft as string));
  });
}

function startCraft(recipeId: string): void {
  if (currentJob()) { UI.toast('加工台还在忙', 'bad'); return; }
  const r = recipeById(recipeId);
  if (!r) return;

  for (const i of r.input) {
    if (bagCount(i.id) < i.qty) {
      UI.toast(`${getDef(i.id)?.name ?? i.id} 不够`, 'bad');
      return;
    }
  }

  // 原料品质取平均，四舍五入；加工品继承这个品质
  let qSum = 0;
  let qCount = 0;
  for (const i of r.input) {
    let need = i.qty;
    for (const s of state.bag) {
      if (!s || s.id !== i.id || need <= 0) continue;
      const take = Math.min(need, s.qty);
      qSum += (s.quality ?? 1) * take;
      qCount += take;
      need -= take;
    }
  }
  const quality = qCount > 0 ? Math.max(1, Math.min(5, Math.round(qSum / qCount))) : 1;

  for (const i of r.input) Bag.removeFromBag(state.bag, i.id, i.qty);

  setCurrentJob({
    recipeId,
    quality,
    doneAt: absoluteMinutes(state.day, state.time) + r.minutes,
    startDay: state.day
  });
  Sound.play('click');
  UI.toast(`${outName(r)} 开始加工，${Math.round(r.minutes / 60 * 10) / 10} 小时后完成`, 'good');
  save();
  openCraftPanel();
}

function collectCraft(): void {
  const job = currentJob();
  if (!job) return;
  if (absoluteMinutes(state.day, state.time) < job.doneAt) {
    UI.toast('还没做好', 'bad');
    return;
  }
  const r = recipeById(job.recipeId);
  if (!r) { setCurrentJob(null); return; }

  const stack = Bag.makeStack(r.out, 1, job.quality);
  if (!Bag.canFit(state.bag, stack)) {
    UI.toast('背包满了', 'bad');
    return;
  }
  Bag.addToBag(state.bag, stack);
  setCurrentJob(null);
  Sound.play('levelup');
  UI.toast(`取走了 ${outName(r)}（${'★'.repeat(job.quality)}）`, 'good');
  UI.resetHotbarCache();
  save();
  openCraftPanel();
}

/* ---------------- 灶台 / 烹饪 ---------------- */

function openCookPanel(): void {
  // 背包里现有的料理，可以随时吃掉
  const foods: Array<{ idx: number; id: string; name: string; icon: string; qty: number; heal: number }> = [];
  state.bag.forEach((s, idx) => {
    if (!s || !isFood(s.id)) return;
    const def = getDef(s.id);
    foods.push({
      idx, id: s.id,
      name: def?.name ?? s.id,
      icon: def?.icon ?? '🍽️',
      qty: s.qty,
      heal: foodStamina(s.id)
    });
  });

  const foodHtml = foods.length === 0
    ? `<p class="dim">背包里还没有做好的料理。</p>`
    : `<div class="cook-list">${foods.map((f) => `
        <div class="cook-row">
          <div class="ck-main">
            <div class="nm">${f.icon} ${f.name} <span class="dm">×${f.qty}</span></div>
            <div class="dt">吃掉回 <b class="heal">${f.heal}</b> 体力</div>
          </div>
          <button class="btn small green" data-eat="${f.idx}" ${state.stamina >= CFG.STAMINA_MAX ? 'disabled' : ''}>吃</button>
        </div>`).join('')}</div>`;

  const tiers: Array<'basic' | 'nice' | 'deluxe'> = ['basic', 'nice', 'deluxe'];
  const recipeHtml = tiers.map((t) => {
    const list = COOK_RECIPES.filter((r) => r.tier === t);
    if (list.length === 0) return '';
    const rows = list.map((r) => {
      const have = r.input.every((i) => bagCount(i.id) >= i.qty);
      const out = getDef(r.out);
      const gross = (out?.price ?? 0) - inputValue(r);
      return `<div class="cook-row${have ? '' : ' cant'}">
        <div class="ck-main">
          <div class="nm">${out?.icon ?? ''} ${out?.name ?? r.out} <span class="dm">${cookInputText(r)}</span></div>
          <div class="dt">售价 ${out?.price ?? 0}G
            <span class="cr-gain up">+${gross}G</span>
            · 回 <b class="heal">${r.stamina}</b> 体力</div>
        </div>
        <button class="btn small" data-cook="${r.id}" ${have ? '' : 'disabled'}>${have ? '做' : '缺料'}</button>
      </div>`;
    }).join('');
    return `<h4 class="cook-tier">${TIER_LABEL[t]}</h4><div class="cook-list">${rows}</div>`;
  }).join('');

  UI.showModal(
    '灶台',
    `<p class="dim">做饭要花点时间，但料理不仅能卖钱，还能<b>吃掉回体力</b>。</p>
     <h4 class="cook-tier">🍽️ 背包里的料理</h4>
     ${foodHtml}
     <h4 class="cook-tier">📖 菜谱</h4>
     ${recipeHtml}`,
    [{ label: '关闭', cls: 'ghost', onClick: () => UI.hideModal() }]
  );

  document.querySelectorAll<HTMLElement>('[data-cook]').forEach((el) => {
    el.addEventListener('click', () => cookDish(el.dataset.cook as string));
  });
  document.querySelectorAll<HTMLElement>('[data-eat]').forEach((el) => {
    el.addEventListener('click', () => eatFood(Number(el.dataset.eat)));
  });
}

/** 做一道菜：消耗原料，产出料理（品质取原料平均） */
function cookDish(recipeId: string): void {
  const r = cookRecipeById(recipeId);
  if (!r) return;
  for (const i of r.input) {
    if (bagCount(i.id) < i.qty) {
      UI.toast(`${getDef(i.id)?.name ?? i.id} 不够`, 'bad');
      return;
    }
  }
  if (state.stamina < 3) { UI.toast('太累了，做不动', 'bad'); return; }

  // 品质：原料平均，四舍五入
  let qSum = 0;
  let qCount = 0;
  for (const i of r.input) {
    let need = i.qty;
    for (const s of state.bag) {
      if (!s || s.id !== i.id || need <= 0) continue;
      const take = Math.min(need, s.qty);
      qSum += (s.quality ?? 1) * take;
      qCount += take;
      need -= take;
    }
  }
  const quality = qCount > 0 ? Math.max(1, Math.min(5, Math.round(qSum / qCount))) : 1;

  const stack = Bag.makeStack(r.out, 1, quality);
  if (!Bag.canFit(state.bag, stack)) { UI.toast('背包满了', 'bad'); return; }

  for (const i of r.input) Bag.removeFromBag(state.bag, i.id, i.qty);
  Bag.addToBag(state.bag, stack);
  state.stamina -= 3;
  state.time += 20;

  Sound.play('levelup');
  UI.toast(`做好了 ${cookOutName(r)}（${'★'.repeat(quality)}）`, 'good');
  UI.resetHotbarCache();
  save();
  openCookPanel();
}

/** 吃料理回体力 */
function eatFood(bagIndex: number): void {
  const s = state.bag[bagIndex];
  if (!s || !isFood(s.id)) return;
  const heal = foodStamina(s.id);
  if (heal <= 0) return;
  if (state.stamina >= CFG.STAMINA_MAX) {
    UI.toast('体力是满的，吃不下', 'bad');
    return;
  }
  const def = getDef(s.id);
  Bag.removeFromBag(state.bag, s.id, 1, s.quality);
  state.stamina = Math.min(CFG.STAMINA_MAX, state.stamina + heal);
  state.time += 10;
  Sound.play('coin');
  UI.toast(`吃了 ${def?.name ?? '料理'}，体力 +${heal}`, 'good');
  UI.resetHotbarCache();
  save();
  openCookPanel();
}

/* ---------------- 委托板 ---------------- */

/** 水井：把水壶灌满（省去跑河边） */
function openWell(): void {
  const can = state.tools.can;
  const full = toolMaxDurability(can.tier);
  if (can.durability >= full) {
    UI.toast('水壶已经是满的', 'good');
    return;
  }
  UI.showModal(
    '🪣 水井',
    '<p>井水清凉。要打水吗？</p><p class="dim">水壶耐久 ' + Math.round(can.durability) + ' / ' + full + '</p>',
    [
      {
        label: '打满水壶', cls: 'green', onClick: () => {
          can.durability = full;
          UI.hideModal();
          UI.toast('水壶灌满了', 'good');
          Sound.play('water');
          save();
        }
      },
      { label: '离开', cls: 'ghost', onClick: () => UI.hideModal() }
    ]
  );
}

/** 草料架：打一次字补饲料（草场放牧用） */
function openHayRack(): void {
  const hay = Bag.countInBag(state.bag, 'mat.fiber');
  UI.showModal(
    '🌾 草料架',
    '<p>给动物添些草料。</p><p class="dim">持有纤维 ' + hay + '（可从杂草/割草得到）</p>',
    [
      {
        label: '添草料', cls: hay > 0 ? 'green' : 'ghost', onClick: () => {
          if (hay <= 0) { UI.toast('没有草料（纤维）了', 'bad'); return; }
          Bag.removeFromBag(state.bag, 'mat.fiber', 1);
          for (const a of state.animals) if (a.adult) a.happiness = Math.min(100, a.happiness + 4);
          UI.toast('添了草料，动物们心情 +4', 'good');
          UI.hideModal();
          save();
        }
      },
      { label: '离开', cls: 'ghost', onClick: () => UI.hideModal() }
    ]
  );
}

/** 野花 / 蘑菇采集点 */
function gatherSpot(kind: 'flower' | 'mushroom', tx: number, ty: number): void {
  const itemId = kind === 'flower' ? 'mat.fiber' : 'mat.mushroom';
  const def = getDef(itemId);
  const name = def?.name ?? (kind === 'flower' ? '野花' : '蘑菇');
  if (!Bag.canFit(state.bag, Bag.makeStack(itemId, 1))) { UI.toast('背包满了', 'bad'); return; }
  UI.showModal(
    (kind === 'flower' ? '🌸 ' : '🍄 ') + name,
    '<p>采一株' + name + '？</p>',
    [
      {
        label: '采集', cls: 'green', onClick: () => {
          Bag.addToBag(state.bag, Bag.makeStack(itemId, 1));
          // 采过的点当天不再出现：记录到 spotUses
          state.spotUses = state.spotUses ?? {};
          state.spotUses['pasture:' + tx + ',' + ty] = state.day;
          UI.toast('采到 ' + name, 'good');
          UI.hideModal();
          save();
        }
      },
      { label: '离开', cls: 'ghost', onClick: () => UI.hideModal() }
    ]
  );
}

/** 信箱：看今天的委托与信件 *//** 信箱：看今天的委托与信件 */
function openMailbox(): void {
  const list = state.requests ?? [];
  const rows = list.length
    ? list.map((r) => {
      const def = getDef(r.itemId);
      const left = r.expireDay - state.day;
      const tail = left >= 0 ? '还剩 ' + (left + 1) + ' 天' : '已过期';
      return '<div class="req-row"><span class="k">' + (def?.icon ?? '') + ' ' +
        (def?.name ?? r.itemId) + ' ×' + r.qty + '</span><span class="v">' + tail + '</span></div>';
    }).join('')
    : '<p class="dim">信箱是空的。</p>';
  UI.showModal(
    '📮 信箱',
    '<p class="dim">委托和信件都会投到这里。详细委托请去镇上的公告板。</p>' + rows,
    [{ label: '离开', cls: 'ghost', onClick: () => UI.hideModal() }]
  );
}

function openBoard(): void {
  const list = state.requests ?? [];
  if (list.length === 0) {
    UI.showModal('委托板', '<p class="dim">今天没有新的委托。明天再来看看。</p>',
      [{ label: '离开', cls: 'ghost', onClick: () => UI.hideModal() }]);
    return;
  }

  const rows = list.map((r) => {
    const def = getDef(r.itemId);
    const have = bagCount(r.itemId);
    const can = have >= r.qty;
    const giver = VILLAGER_DEFS[r.giver];
    const urgent = r.expireDay <= state.day;
    return `<div class="req-row${can ? '' : ' cant'}">
      <div class="rq-main">
        <div class="nm">${def?.icon ?? '📦'} ${def?.name ?? r.itemId} <span class="dm">×${r.qty}</span>
          ${urgent ? '<span class="rq-urgent">今天截止</span>' : ''}</div>
        <div class="dt">${giver?.icon ?? ''} ${giver?.name ?? '镇民'} 的委托 · 持有 ${have}/${r.qty}</div>
        <div class="dt">报酬 <b class="rq-gold">${r.reward}G</b> · 好感 +${r.friendship}</div>
      </div>
      <button class="btn small ${can ? 'green' : 'ghost'}" data-fulfill="${r.id}" ${can ? '' : 'disabled'}>
        ${can ? '交付' : '缺货'}
      </button>
    </div>`;
  }).join('');

  const total = list.reduce((s, r) => s + r.reward, 0);
  UI.showModal(
    '委托板',
    `<p class="dim">镇上的人有事想请你帮忙。有货就能直接交，报酬比直接卖划算。</p>
     <div class="req-list">${rows}</div>
     <p class="dim cov-note">全部交付可得 ${total}G。委托保留 2 天，过期就撤下了。</p>`,
    [{ label: '离开', cls: 'ghost', onClick: () => UI.hideModal() }]
  );

  document.querySelectorAll<HTMLElement>('[data-fulfill]').forEach((el) => {
    el.addEventListener('click', () => fulfillRequest(el.dataset.fulfill as string));
  });
}

function fulfillRequest(id: string): void {
  const list = state.requests ?? [];
  const r = list.find((x) => x.id === id);
  if (!r) return;

  if (bagCount(r.itemId) < r.qty) {
    UI.toast('东西不够', 'bad');
    return;
  }

  const v = state.villagers.find((x) => x.id === r.giver);
  const def = getDef(r.itemId);

  Bag.removeFromBag(state.bag, r.itemId, r.qty);
  state.coins += r.reward;
  if (v) addFriendship(v, r.friendship);

  state.requests = list.filter((x) => x.id !== id);
  state.stats.actions++;

  Sound.play('levelup');
  UI.toast(`交付 ${def?.name ?? ''}×${r.qty}，得 ${r.reward}G`, 'good');
  UI.resetHotbarCache();
  save();
  openBoard();
}

/* ---------------- 旧木箱（爷爷的遗物） ---------------- */

function openRelics(): void {
  const known = state.relics ?? [];
  const items = RELICS.map((r) => {
    const unlocked = state.day >= r.unlockDay;
    if (!unlocked) {
      return `<div class="relic-row locked">
        <span class="rl-ico">🔒</span>
        <span class="rl-main"><b>？？？</b><span class="rl-sub">还要等到第 ${r.unlockDay} 天</span></span>
      </div>`;
    }
    const isNew = !known.includes(r.id);
    return `<div class="relic-row${isNew ? ' fresh' : ''}" data-relic="${r.id}">
      <span class="rl-ico">${r.icon}</span>
      <span class="rl-main"><b>${r.name}</b><span class="rl-sub">${isNew ? '· 还没看过' : '· 再看一遍'}</span></span>
    </div>`;
  }).join('');

  UI.showModal(
    '旧木箱',
    `<p class="dim">箱子是老木头的，边角磨得发亮。里面放着爷爷留下的东西。</p>
     <div class="relic-list">${items}</div>`,
    [{ label: '合上', cls: 'ghost', onClick: () => UI.hideModal() }]
  );

  document.querySelectorAll<HTMLElement>('[data-relic]').forEach((el) => {
    el.addEventListener('click', () => showRelic(el.dataset.relic as string));
  });
}

function showRelic(id: string): void {
  const r = relicById(id);
  if (!r) return;
  // 看过了就记下来（只用于标记"还没看过"）
  if (!state.relics?.includes(id)) {
    state.relics = [...(state.relics ?? []), id];
    save();
  }

  const body = r.lines
    .map((line) => (line === '' ? '<p class="relic-gap"></p>' : `<p class="relic-line">${line}</p>`))
    .join('');

  UI.showModal(
    `${r.icon} ${r.name}`,
    `<div class="relic-text">${body}</div>`,
    [
      { label: '放回去', cls: 'ghost', onClick: () => openRelics() },
      { label: '合上', cls: 'ghost', onClick: () => UI.hideModal() }
    ]
  );
}

/** 小镇建筑 → 对应的室内场景（store 不走这里，它用旧的 OBJECTS 交互） */
const SHOP_SCENE: Record<string, IndoorScene> = {
  tavern: 'tavern',
  smith: 'smith',
  clinic: 'clinic',
  school: 'school'
};

/** 从农场小镇进店 */
function enterShop(kind: string): void {
  const id = SHOP_SCENE[kind];
  if (!id) return;

  state.scene = id;
  buildScene(id);
  applySeason(seasonOfDay(state.day));
  rebuildSceneBase();
  UI.fadeScene();
  const r = ROOMS[id];
  state.player.x = r.spawn.tx * TILE + TILE / 2;
  state.player.y = r.spawn.ty * TILE + TILE / 2;
  state.player.dir = r.spawn.dir;
  state.player.moving = false;
  Sound.play('click');
  UI.resetHotbarCache();
  save();
  const SHOP_NAME: Record<string, string> = { tavern: '酒馆', smith: '铁匠铺', clinic: '诊所', school: '学堂' };
  const name = SHOP_NAME[id] ?? '店里';
  UI.toast(`走进了${name}`, 'good');
}

/** 小镇店铺门在 town-40x30.txt 里的落点（门格下方一格，朝下） */
const SHOP_EXIT_SPOTS: Record<string, { tx: number; ty: number }> = {
  tavern: { tx: 6, ty: 8 },     // 酒馆 I 门 (6,7)
  smith: { tx: 32, ty: 8 },     // 铁匠 F 门 (32,7)
  clinic: { tx: 15, ty: 21 },   // 诊所 K 门 (15,20)
  school: { tx: 26, ty: 18 },   // 学堂 E 门 (26,17)
  store: { tx: 13, ty: 6 },     // 杂货 G 门 (13,5)
  elder: { tx: 16, ty: 27 },    // 村长 V 门 (16,26)
  house: { tx: 24, ty: 6 },     // 民居 R 门 (24,5)
  church: { tx: 7, ty: 19 }     // 教堂 X 门 (7,18)
};

/** 从小镇店铺回到镇上（B3：店都在 town 场景，不再是 farm） */
function exitShop(): void {
  const from = state.scene;
  state.scene = 'town';
  buildScene('town');
  applySeason(seasonOfDay(state.day));
  rebuildSceneBase();

  // 站回店铺门口下方
  const spot = SHOP_EXIT_SPOTS[from] ?? SHOP_EXIT_SPOTS.house;
  state.player.x = spot.tx * TILE + TILE / 2;
  state.player.y = spot.ty * TILE + TILE / 2;
  state.player.dir = 'down';
  state.player.moving = false;
  Sound.play('click');
  UI.resetHotbarCache();
  save();
}

/* ---------------- 小镇店铺服务 ---------------- */

/** B15：风力 = 晴3/雪2/雨1；时长 = 12 ÷ 风力 小时 */
function windLevel(w: string): number { return w === 'sunny' ? 3 : w === 'snow' ? 2 : 1; }
function windHours(w: string): number { return 12 / windLevel(w); }

/** B6：功能位打字完成后的产出 */
function applySpot(action: string, perfect: boolean): void {
  const c = { x: state.player.x, y: state.player.y };
  switch (action) {
    case 'sleep':
      askSleep();
      return;
    case 'storage':
      openBin();
      return;
    case 'fridge':
    case 'stove':
      openCookPanel();
      return;
    case 'table': {
      const idx = (state.bag ?? []).findIndex((s) => !!s && s.kind === 'food');
      if (idx < 0) { UI.toast('包里没有能吃的食物', 'bad'); return; }
      eatFood(idx);
      return;
    }
    case 'class':
      // 每周二/四上课；连打 5 题简化为一次判定，解锁提示
      if (state.day % 7 !== 2 && state.day % 7 !== 4) {
        UI.toast('今天没有课（周二/周四上课）', 'bad');
        return;
      }
      UI.toast(perfect ? '上课完成，解锁了一条配方提示' : '上课完成', 'good');
      state.stats.actions++;
      break;
    case 'podium':
      UI.toast('作业交了', 'good');
      break;
    case 'pray':
      state.stamina = Math.min(CFG.STAMINA_MAX, state.stamina + 5);
      UI.toast('祈祷：体力 +5', 'good');
      burst(c.x, c.y - 12, '#ffe9a8', 8);
      break;
    case 'aisle':
      UI.toast('和村民聊了聊', 'good');
      state.stats.chats++;
      break;
    case 'nursery': {
      // 温室育苗台：种子 → 2 天 → 苗。苗不占种植槽，种到田里生长 −1 天（最短 1 天）。
      // 一次最多 3 株。这里只负责"放种子/看进度"，取苗是播种时自动消耗。
      const seedlings = state.seedlings ?? [];
      const nowAbs = absoluteMinutes(state.day, state.time);
      const ready = readySeedlings(seedlings, nowAbs);
      const growing = seedlings.filter((sd) => nowAbs < sd.doneAt);

      const lines: string[] = [];
      if (ready.length) {
        const names = ready.map((sd) => getDef(sd.seed)?.name ?? sd.seed).join('、');
        lines.push(`<p>已育好：<b>${names}</b>（${ready.length} 株）</p>
          <p class="dim">直接走到田边按空格就能把它种下去，生长周期 −1 天。</p>`);
      }
      for (const sd of growing) {
        const left = Math.max(1, Math.ceil((sd.doneAt - nowAbs) / 1440));
        const name = getDef(sd.seed)?.name ?? sd.seed;
        lines.push(`<p class="dim">${name} 育苗中，还需 <b>${left}</b> 天</p>`);
      }
      if (!seedlings.length) lines.push('<p class="dim">育苗台空着。</p>');

      const canAdd = canAddSeedling(seedlings);
      const seedRef = state.hotbar[state.equipSlot];
      const holdingSeed = !!seedRef && seedRef.type === 'seed' && Bag.countInBag(state.bag, seedRef.id) > 0;
      const seedName = holdingSeed ? (getDef(seedRef.id)?.name ?? seedRef.id) : '';

      const actions: Array<{ label: string; cls?: string; onClick: () => void }> = [];
      if (canAdd && holdingSeed) {
        actions.push({
          label: `育苗：${seedName}（${NURSERY_DAYS} 天）`, cls: 'green', onClick: () => {
            Bag.removeFromBag(state.bag, seedRef.id, 1);
            state.seedlings = [...(state.seedlings ?? []), {
              seed: seedRef.id,
              doneAt: seedlingDoneAt(absoluteMinutes(state.day, state.time))
            }];
            UI.hideModal();
            UI.toast(`开始育${seedName}苗，${NURSERY_DAYS} 天后可取`, 'good');
            save();
          }
        });
      }
      actions.push({ label: '离开', cls: 'ghost', onClick: () => UI.hideModal() });

      UI.showModal('🌱 育苗台',
        `<p class="dim">种子放进育苗台，2 天后变成苗。苗不占种植槽，种下去生长周期 −1 天（最短 1 天）。</p>
         <p class="dim">容量：${seedlings.length} / ${NURSERY_CAPACITY} 株</p>
         ${lines.join('')}
         ${canAdd && !holdingSeed ? '<p class="dim">想育苗的话，先把种子拿在手上再来。</p>' : ''}`,
        actions);
      return;
    }
    case 'millLoad': {
      if (Bag.countInBag(state.bag, 'crop.wheat') < 3) { UI.toast('需要 3 份小麦才能磨面粉', 'bad'); return; }
      const hours = windHours(state.weather);
      Bag.removeFromBag(state.bag, 'crop.wheat', 3);
      state.crafting = { recipeId: 'flour', quality: 1, doneAt: absoluteMinutes(state.day, state.time) + hours * 60, startDay: state.day };
      UI.toast(`上料完成，${hours} 小时后有面粉`, 'good');
      return;
    }
    case 'millTake': {
      const job = state.crafting;
      if (!job || job.recipeId !== 'flour' || absoluteMinutes(state.day, state.time) < job.doneAt) { UI.toast('面粉还没磨好', 'bad'); return; }
      if (!Bag.canFit(state.bag, Bag.makeStack('craft.flour', 1))) { UI.toast('背包满了', 'bad'); return; }
      Bag.addToBag(state.bag, Bag.makeStack('craft.flour', 1));
      state.crafting = null;
      UI.toast('取走了面粉', 'good');
      return;
    }
    case 'windGauge':
      UI.toast(`今日 ${windLevel(state.weather)} 级风 · 约 ${windHours(state.weather)} 小时磨好`, 'good');
      return;
    case 'wedding': {
      const lover = state.villagers.find((v) => v.romanceLover);
      if (!lover || hearts(lover.friendship) < 8) { UI.toast('婚礼需要一位 8 心的伴侣', 'bad'); return; }
      UI.toast(`与 ${VILLAGER_DEFS[lover.id]?.name ?? lover.id} 举行了婚礼`, 'good');
      Sound.play('levelup');
      return;
    }
    case 'market': {
      if (!marketOpen(state.day)) { UI.toast('集市只在节日开（每 28 天）', 'bad'); return; }
      openShop();
      return;
    }
    case 'shelfA': case 'shelfB': case 'shelfC': case 'shelfD': case 'counter':
      openShop();
      return;
    default:
      break;
  }
  save();
}

/** B6：使用室内功能位——每日一次的检查 + 一次打字（纯查看除外） */
function useSpot(spot: import('./spots').Spot): void {
  const key = `${state.scene}:${spot.tx},${spot.ty}`;
  state.spotUses = state.spotUses ?? {};
  if (spot.daily && state.spotUses[key] === state.day) {
    UI.toast('今天已经做过了', 'bad');
    return;
  }
  // 打字类：起床/仓库/冰箱/灶/料理台/餐桌/上课/讲台/侧廊/祈祷 等都要打一次词
  const VIEW_ONLY = new Set(['blackboard', 'recipe', 'pew', 'bookshelf']);
  if (VIEW_ONLY.has(spot.action)) {
    UI.showModal(spot.zh, `<p class="dim">${spot.zh}：看看就好，不消耗打字。</p>`,
      [{ label: '关闭', cls: 'ghost', onClick: () => UI.hideModal() }]);
    return;
  }
  const label = spot.zh;
  startTyping(makeWords('farm', bandFor(2), label, 1), 0.9, 1, performance.now());
  currentLabel = label;
  pending = {
    kind: 'service', service: spot.action, tool: null, plots: [], nodeKey: null,
    stamina: 0, time: 0, label
  };
  if (spot.daily) {
    state.spotUses[key] = state.day;
    save();
  }
}

function openService(kind: string): void {
  if (kind === 'tavern') return openTavern();
  if (kind === 'smith') return openSmithService();
  if (kind === 'clinic') return openClinic();
  if (kind === 'school') return openSchool();
}

/** 酒馆：花钱吃饭回体力（比自己做贵，但马上能吃） */
const MEALS = [
  { name: '家常套餐', icon: '🍲', cost: 90, stamina: 30, desc: '一菜一汤' },
  { name: '丰盛套餐', icon: '🍖', cost: 220, stamina: 60, desc: '有肉有酒' },
  { name: '阿梅特餐', icon: '🍱', cost: 420, stamina: 100, desc: '吃饱为止' }
];

function openTavern(): void {
  const can = state.stamina < CFG.STAMINA_MAX;
  const rows = MEALS.map((m, i) => {
    const afford = state.coins >= m.cost;
    const ok = afford && can;
    return `<div class="shop-row${ok ? '' : ' cant'}">
      <div><div class="nm">${m.icon} ${m.name}</div>
        <div class="dt">${m.desc} · 回 ${m.stamina} 体力</div></div>
      <div class="pr">${m.cost}G</div>
      <div class="buy-group"><button class="btn small green" data-meal="${i}" ${ok ? '' : 'disabled'}>${!afford ? '钱不够' : can ? '吃' : '吃不下了'}</button></div>
    </div>`;
  }).join('');

  UI.showModal(
    '🍺 酒馆',
    `<p class="dim">阿梅在吧台后面擦杯子。「坐下吧，今天有热的。」</p>
     ${rows}
     <p class="dim cov-note">自己做更省钱，但得回家开灶台。这里图个方便。</p>`,
    [{ label: '离开', cls: 'ghost', onClick: () => UI.hideModal() }]
  );

  document.querySelectorAll<HTMLElement>('[data-meal]').forEach((el) => {
    el.addEventListener('click', () => {
      const m = MEALS[Number(el.dataset.meal)];
      if (!m) return;
      if (state.coins < m.cost) { UI.toast('钱不够', 'bad'); return; }
      if (state.stamina >= CFG.STAMINA_MAX) { UI.toast('已经很饱了', 'bad'); return; }
      state.coins -= m.cost;
      state.stamina = Math.min(CFG.STAMINA_MAX, state.stamina + m.stamina);
      state.time += 30;
      Sound.play('coin');
      UI.toast(`吃了${m.name}，体力 +${m.stamina}`, 'good');
      save();
      openTavern();
    });
  });
}

/** 铁匠铺：修工具（比订购箱便宜，因为这是他的本行） */
function openSmithService(): void {
  const SHOP_REPAIR_DISCOUNT = 0.75;
  const rows = (Object.keys(TOOLS) as ToolId[]).map((id) => {
    const st = state.tools[id];
    if (!st.owned) return '';
    const max = toolMaxDurability(st.tier);
    if (st.durability >= max) return '';
    const full = repairCost(st.tier);
    const cost = Math.max(1, Math.round(full * SHOP_REPAIR_DISCOUNT));
    const afford = state.coins >= cost;
    return `<div class="shop-row${afford ? '' : ' cant'}">
      <div><div class="nm">${TOOLS[id].icon} ${['铜', '银', '金', '秘银'][st.tier - 1]}${TOOLS[id].name}</div>
        <div class="dt">耐久 ${Math.ceil(st.durability)}/${max} · 老周收 ${cost}G（比订购箱便宜）</div></div>
      <div class="buy-group"><button class="btn small" data-fix="${id}" ${afford ? '' : 'disabled'}>${afford ? '修' : '钱不够'}</button></div>
    </div>`;
  }).join('');

  UI.showModal(
    '🔨 铁匠铺',
    `<p class="dim">老周头也不抬：「东西放那儿。烫。」</p>
     ${rows || '<p class="dim">你的工具都还好好的，用不着修。</p>'}`,
    [{ label: '离开', cls: 'ghost', onClick: () => UI.hideModal() }]
  );

  document.querySelectorAll<HTMLElement>('[data-fix]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.fix as ToolId;
      const st = state.tools[id];
      if (!st) return;
      const cost = Math.max(1, Math.round(repairCost(st.tier) * SHOP_REPAIR_DISCOUNT));
      if (state.coins < cost) { UI.toast('钱不够', 'bad'); return; }
      state.coins -= cost;
      st.durability = toolMaxDurability(st.tier);
      Sound.play('levelup');
      UI.toast(`${TOOLS[id].name}修好了`, 'good');
      UI.resetHotbarCache();
      save();
      openSmithService();
    });
  });
}

/** 诊所：花钱回满体力 */
function openClinic(): void {
  const cost = 60;
  const need = state.stamina < CFG.STAMINA_MAX;
  UI.showModal(
    '💊 诊所',
    `<p class="dim">小林放下手里的本子：「又在硬撑吧？」</p>
     <div class="shop-row${need && state.coins >= cost ? '' : ' cant'}">
       <div><div class="nm">🛏️ 躺一会儿</div>
         <div class="dt">体力回满 · 现在 ${Math.round(state.stamina)}/${CFG.STAMINA_MAX}</div></div>
       <div class="pr">${cost}G</div>
       <div class="buy-group"><button class="btn small green" data-heal="1" ${need && state.coins >= cost ? '' : 'disabled'}>
         ${!need ? '状态很好' : '就诊'}</button></div>
     </div>
     <p class="dim cov-note">睡觉不要钱，但得等到晚上。这里能立刻恢复。</p>`,
    [{ label: '离开', cls: 'ghost', onClick: () => UI.hideModal() }]
  );
  document.querySelector('[data-heal]')?.addEventListener('click', () => {
    if (state.stamina >= CFG.STAMINA_MAX) { UI.toast('状态很好，不用看', 'bad'); return; }
    if (state.coins < cost) { UI.toast('钱不够', 'bad'); return; }
    state.coins -= cost;
    state.stamina = CFG.STAMINA_MAX;
    state.time += 60;
    Sound.play('levelup');
    UI.toast('休息了一会儿，体力回满了', 'good');
    save();
    openClinic();
  });
}

/** 学堂：看学习进度 */
function openSchool(): void {
  const ls = learnStats();
  const total = 2945;
  const pct = total > 0 ? Math.round((ls.mastered / total) * 1000) / 10 : 0;

  UI.showModal(
    '📖 学堂',
    `<p class="dim">老韩推了推眼镜：「今天认了几个字？」</p>
     <div class="learn-bar">
       <div class="lb-item"><span class="lb-k">已学</span><b>${ls.seen}</b></div>
       <div class="lb-item"><span class="lb-k">已掌握</span><b class="ok">${ls.mastered}</b></div>
       <div class="lb-item"><span class="lb-k">今日新词</span><b>${ls.todayNew}<span class="lb-sub">/${ls.quota}</span></b></div>
     </div>
     <p class="dim">四级词汇共 ${total} 个，你已掌握 <b>${pct}%</b>。</p>
     <p class="dim cov-note">
       「掌握」= 在 3 个不同天各打对这个词。黑板上的粉笔字写着：
       「每天读一点，一年就是三百六十五点。」
     </p>`,
    [
      { label: '词库', cls: '', onClick: () => { UI.hideModal(); openWords(); } },
      { label: '离开', cls: 'ghost', onClick: () => UI.hideModal() }
    ]
  );
}

/* ---------------- 恋爱线 ---------------- */

/** 有一段心事想说 */
function romancePending(v: Villager): boolean {
  const ev = nextEvent(v.id, hearts(v.friendship), v.romanceSeen ?? 0);
  return !!ev && !v.talkedToday;
}

/** 可以告白了 */
function romanceConfessable(v: Villager): boolean {
  return !v.romanceLover && canConfess(v.id, hearts(v.friendship), v.romanceSeen ?? 0);
}

/** 播放一段心事：先给她的话，再打一句你的回应 */
function startRomanceEvent(v: Villager): void {
  if (session.active) return;
  const ev = nextEvent(v.id, hearts(v.friendship), v.romanceSeen ?? 0);
  if (!ev) return;
  const def = VILLAGER_DEFS[v.id];
  if (!def) return;

  const intro = ev.intro.map((l) => `<p class="relic-line">${l}</p>`).join('');
  UI.showModal(
    `${def.icon} ${def.name}`,
    `<div class="relic-text">${intro}</div>
     <p class="dim">打出一句回应。</p>`,
    [
      { label: '回应她', cls: 'green', onClick: () => beginRomanceTyping(v, 'event') },
      { label: '下次再说', cls: 'ghost', onClick: () => UI.hideModal() }
    ]
  );
}

/** 真正的打字环节（事件与告白共用） */
function beginRomanceTyping(v: Villager, mode: 'event' | 'confess'): void {
  const def = VILLAGER_DEFS[v.id];
  const script = ROMANCE[v.id];
  if (!def || !script) return;

  let word: Word;
  if (mode === 'event') {
    const ev = nextEvent(v.id, hearts(v.friendship), v.romanceSeen ?? 0);
    if (!ev) return;
    word = { text: ev.say.en, zh: ev.say.zh, diff: difficulty(ev.say.en) };
  } else {
    word = { text: script.love.confess.en, zh: script.love.confess.zh, diff: difficulty(script.love.confess.en) };
  }

  const cost = { stamina: 1, time: 15 };
  if (state.stamina < cost.stamina) { UI.toast('太累了，说不出话', 'bad'); return; }

  pending = {
    kind: 'romance', tool: null, plots: [], nodeKey: null,
    villagerId: v.id, stamina: cost.stamina, time: cost.time,
    label: mode === 'event' ? `和 ${def.name} 说话` : `向 ${def.name} 表明心意`,
    romanceMode: mode
  };
  currentLabel = pending.label;
  UI.hideModal();
  UI.resetTypingCache();
  const dp = typingParams(0, 1);
  startTyping([word], dp.tolerance, dp.timeMult, performance.now());
}

/** 打字完成后的收尾 */
function finishRomance(v: Villager, mode: 'event' | 'confess'): void {
  const def = VILLAGER_DEFS[v.id];
  const script = ROMANCE[v.id];
  if (!def || !script) return;

  if (mode === 'event') {
    const ev = nextEvent(v.id, hearts(v.friendship), v.romanceSeen ?? 0);
    v.romanceSeen = (v.romanceSeen ?? 0) + 1;
    v.talkedToday = true;
    addFriendship(v, 10);   // 心事本身就是更深的交流
    state.stamina = Math.max(0, state.stamina - 1);
    state.time += 15;

    const outro = (ev?.outro ?? []).map((l) => `<p class="relic-line">${l}</p>`).join('');
    UI.showModal(
      `${def.icon} ${def.name}`,
      `<div class="relic-text">${outro}</div>
       <p class="dim">她好像更愿意和你说话了。</p>`,
      [{ label: '好', cls: 'green', onClick: () => UI.hideModal() }]
    );
    save();
    return;
  }

  // 告白
  v.romanceLover = true;
  v.talkedToday = true;
  addFriendship(v, 20);
  state.stamina = Math.max(0, state.stamina - 1);
  state.time += 15;

  const accept = script.love.accept.map((l) => `<p class="relic-line">${l}</p>`).join('');
  UI.showModal(
    `${def.icon} ${def.name}`,
    `<div class="relic-text">${accept}</div>
     <p class="dim">${script.love.after}</p>`,
    [{ label: '牵住她的手', cls: 'green', onClick: () => UI.hideModal() }]
  );
  Sound.play('levelup');
  save();
}

/* ---------------- AI 对话：预生成 ---------------- */

/** 给某个村民的提示词角色卡 */
function aiBriefOf(v: Villager): VillagerBrief | null {
  const def = VILLAGER_DEFS[v.id];
  if (!def) return null;
  return {
    id: def.id,
    name: def.name,
    role: def.role,
    voice: def.voice,
    catchphrase: def.catchphrase,
    doing: v.doing,
    season: seasonLabel(seasonOfDay(state.day)),
    hearts: hearts(v.friendship)
  };
}

/** 这个村民这句台词要带上哪几个词：优先「该复习的」，不够就补新词 */
function aiWordsFor(): string[] {
  const out = reviewCandidates(3);
  const seen = new Set(out);
  let guard = 0;
  while (out.length < 3 && guard++ < 24) {
    const band = Math.floor(Math.random() * 4) + 1;
    const w = pickWord('farm', band);
    if (!w || seen.has(w)) continue;
    seen.add(w);
    out.push(w);
  }
  return out;
}

let aiPrefetching = false;

/**
 * 后台预生成：进镇 / 换天时跑一遍。
 * 串行、失败静默——AI 不可用时游戏照常跑，用预置台词。
 */
function scheduleAiPrefetch(): void {
  if (!aiReady() || aiPrefetching) return;
  aiPrefetching = true;
  const briefs: VillagerBrief[] = [];
  for (const v of state.villagers) {
    const b = aiBriefOf(v);
    if (b) briefs.push(b);
  }
  const day = state.day;
  // 放到下一个宏任务，不阻塞开场景
  window.setTimeout(() => {
    prefetchLines(briefs, () => aiWordsFor(), day)
      .catch(() => 0)
      .finally(() => { aiPrefetching = false; });
  }, 600);
}

/* ---------------- AI 对话：设置面板 ---------------- */

function openAiSettings(): void {
  const supported = aiSupported();
  if (!supported) {
    UI.showModal(
      '🤖 AI 对话',
      `<p class="dim">AI 自由生成对话只在<b>桌面版</b>可用——API key 存在主进程里，浏览器版拿不到。</p>
       <p class="dim">用 <code>pnpm electron</code> 启动桌面版后，这里会出现配置项。</p>`,
      [{ label: '知道了', cls: 'ghost', onClick: () => UI.hideModal() }]
    );
    return;
  }

  UI.showModal(
    '🤖 AI 对话',
    `<p class="dim">开启后，村民会按自己的身份和当天该复习的单词，现场组织一句台词。
     关掉就用预置台词，两种都能玩。</p>
     <div class="ai-form">
       <label class="ai-row"><span class="k">启用</span>
         <input type="checkbox" id="ai-enabled" ${aiReady() ? 'checked' : ''}></label>
       <label class="ai-row"><span class="k">API 地址</span>
         <input type="text" id="ai-base" placeholder="https://api.deepseek.com/v1/chat/completions"></label>
       <label class="ai-row"><span class="k">模型</span>
         <input type="text" id="ai-model" placeholder="deepseek-chat"></label>
       <label class="ai-row"><span class="k">API Key</span>
         <input type="password" id="ai-key" placeholder="留空则不修改"></label>
     </div>
     <p class="dim cov-note" id="ai-status">正在读取配置…</p>`,
    [
      { label: '保存', cls: 'green', onClick: () => { void saveAiSettings(); } },
      { label: '测试', cls: '', onClick: () => { void testAi(); } },
      { label: t('关闭', 'Close'), cls: 'ghost', onClick: () => UI.hideModal() }
    ]
  );

  void getAiConfig().then((cfg) => {
    if (!cfg) return;
    const base = document.getElementById('ai-base') as HTMLInputElement | null;
    const model = document.getElementById('ai-model') as HTMLInputElement | null;
    const status = document.getElementById('ai-status');
    if (base) base.value = cfg.baseUrl;
    if (model) model.value = cfg.model;
    if (status) {
      const backlog = learningBacklog();
      status.textContent = cfg.hasKey
        ? `已配置 Key · 模型 ${cfg.model} · 待复习词 ${backlog} 个`
        : `还没配置 Key · 待复习词 ${backlog} 个`;
    }
  });
}

async function saveAiSettings(): Promise<void> {
  const enabled = (document.getElementById('ai-enabled') as HTMLInputElement | null)?.checked ?? false;
  const baseUrl = (document.getElementById('ai-base') as HTMLInputElement | null)?.value.trim();
  const model = (document.getElementById('ai-model') as HTMLInputElement | null)?.value.trim();
  const keyRaw = (document.getElementById('ai-key') as HTMLInputElement | null)?.value ?? '';

  const patch: Parameters<typeof setAiConfig>[0] = { enabled };
  if (baseUrl) patch.baseUrl = baseUrl;
  if (model) patch.model = model;
  // 只有真的输入了才覆盖 key；留空表示"不改"
  if (keyRaw.trim()) patch.apiKey = keyRaw.trim();

  const cfg = await setAiConfig(patch);
  if (!cfg) { UI.toast('保存失败', 'bad'); return; }
  clearAiCache();
  UI.toast(cfg.enabled && cfg.hasKey ? 'AI 对话已开启' : '已保存', 'good');
  UI.hideModal();
  if (cfg.enabled && cfg.hasKey) scheduleAiPrefetch();
}

async function testAi(): Promise<void> {
  const status = document.getElementById('ai-status');
  if (status) status.textContent = '正在测试…（最长 12 秒）';
  const line = await prefetchLines(
    [{ id: '__probe__', name: '测试', role: '路人', voice: '普通', season: '春', hearts: 1 }],
    () => ['water', 'field'],
    state.day
  );
  if (status) {
    status.textContent = line > 0
      ? '连接成功，已生成一条测试台词。'
      : '没拿到有效结果——检查地址、模型名和 Key。';
  }
}

/* ---------------- 存档：导出 / 导入 ---------------- */

function openSaveFilePanel(): void {
  // 用实时 state 而不是 storage：刚开新档还没存过盘时也要显示得对
  const ls = learnStats();
  const hasProgress = state.day > 0;
  const where = isDesktopPath()
    ? '存档文件在电脑的 <code>%APPDATA%\\typing-farm\\saves\\</code> 里。'
    : '网页版的存档保存在<b>这个浏览器</b>里（按域名隔离）。';

  const summaryHtml = hasProgress
    ? `<div class="save-stats">
         <div class="ss-item"><span class="k">第几天</span><b>${state.day}</b></div>
         <div class="ss-item"><span class="k">金币</span><b>${Math.round(state.coins)}</b></div>
         <div class="ss-item"><span class="k">掌握词数</span><b>${ls.mastered}</b></div>
       </div>`
    : `<p class="dim">还没有存档——先在标题页点「开始新生活」。</p>`;

  UI.showModal(
    '💾 存档',
    `<p class="dim">${where}</p>
     ${summaryHtml}
     <div class="save-note">
       <b>为什么建议定期导出：</b>
       换浏览器、清缓存、或者 Safari 七天没访问，网页版的存档都可能没掉。
       导出一份文件放到网盘或发给自己，就不会丢。
     </div>
     <p class="dim">导出的是一个 <code>.json</code> 文件，里面含主进度和学习进度。</p>
     <input type="file" id="save-import-file" accept=".json,application/json" hidden>
     <p class="dim" id="save-import-status"></p>`,
    [
      { label: '导出文件', cls: 'green', onClick: () => doExportSave() },
      { label: '导入文件', cls: '', onClick: () => pickImportFile() },
      { label: t('关闭', 'Close'), cls: 'ghost', onClick: () => UI.hideModal() }
    ]
  );

  const input = document.getElementById('save-import-file') as HTMLInputElement | null;
  input?.addEventListener('change', () => { void onImportFileChosen(input); });
}

/** 桌面版和网页版存档位置不同，给不同的说明 */
function isDesktopPath(): boolean {
  return typeof window !== 'undefined' && !!window.__FARM_DESKTOP__;
}

function doExportSave(): void {
  const r = exportToFile('0.1.0');
  if (!r.ok) {
    UI.toast(r.reason ?? '导出失败', 'bad');
    return;
  }
  UI.toast('已导出存档文件', 'good');
}

function pickImportFile(): void {
  const input = document.getElementById('save-import-file') as HTMLInputElement | null;
  if (!input) return;
  input.value = '';          // 允许重复选同一个文件
  input.click();
}

async function onImportFileChosen(input: HTMLInputElement): Promise<void> {
  const file = input.files?.[0];
  const status = document.getElementById('save-import-status');
  if (!file) return;

  if (status) status.textContent = `正在读取 ${file.name}…`;
  let text: string;
  try {
    text = await readFileAsText(file);
  } catch {
    if (status) status.textContent = '读取文件失败，换一个试试。';
    return;
  }

  // 先只校验，把结果讲清楚，再问要不要覆盖
  const parsed = parseBundle(text);
  if (!parsed.ok) {
    if (status) status.textContent = `这个文件不能用：${parsed.reason}`;
    UI.toast('存档文件无效', 'bad');
    return;
  }

  const preview = (() => {
    try {
      const s = JSON.parse(parsed.bundle!.keys[CFG.SAVE_KEY]) as { day?: number; coins?: number };
      return `第 ${s.day ?? '?'} 天 · ${s.coins ?? '?'}G`;
    } catch {
      return '无法预览';
    }
  })();

  if (status) status.textContent = '已读取，等待确认…';

  UI.showModal(
    '导入存档',
    `<p>文件：<code>${file.name}</code></p>
     <p>里面的进度：<b>${preview}</b></p>
     <div class="save-warn">
       导入会用这个存档<b>覆盖当前进度</b>，而且不能撤销。<br>
       如果现在的进度还想留着，先点「取消」回去导出一次。
     </div>`,
    [
      {
        label: '覆盖并重载', cls: 'green', onClick: () => {
          const res = importFromText(text);
          if (!res.ok) {
            UI.toast(res.reason ?? '导入失败', 'bad');
            return;
          }
          Sound.play('levelup');
          UI.hideModal();
          UI.toast(res.warning ? `导入成功（${res.warning}）` : '导入成功，正在重新载入…', 'good');
          // 关键：先把 running 关掉再重载。
          // 否则 beforeunload 里的自动存档会拿**内存里的旧状态**把刚导入的档覆盖掉。
          running = false;
          window.setTimeout(() => window.location.reload(), 700);
        }
      },
      { label: '取消', cls: 'ghost', onClick: () => openSaveFilePanel() }
    ]
  );
}

function tryInteract(): void {
  if (!running || session.active || UI.isModalOpen()) return;
  if (fishing.phase !== 'idle') return;

  const { tx, ty } = facingTile(state.player);

  // 站在场景出口格上按交互 → 切场景（出口格在脚下，不在面前）
  if (!isIndoor(state.scene)) {
    const px = Math.floor(state.player.x / TILE);
    const py = Math.floor((state.player.y - 6) / TILE);
    const ed = exitDirAt(px, py);
    if (ed) {
      const target = exitTarget(ed);
      if (target) { enterWorldScene(target.to, target.spawn); return; }
    }
  }

  // B13：面朝自家设施 → 加工面板（独立于室内 bench）
  if (state.scene === 'farm') {
    const fac = facilityAt(state.facilities ?? [], tx, ty);
    if (fac) { openCraftPanel(); return; }
  }

  // B6：室内功能位（站格 + 朝向 命中）
  if (isIndoor(state.scene)) {
    const spot = spotAt(state.scene, Math.floor(state.player.x / TILE), Math.floor((state.player.y - 6) / TILE), state.player.dir);
    if (spot) { useSpot(spot); return; }
  }

  // 门：进出场景（优先于其它交互）
  const tgt = targetAtSafe(tx, ty);
  if (tgt?.kind === 'door') { useDoor(tx, ty); return; }
  if (tgt?.kind === 'shopdoor' && tgt.shop) { enterShop(tgt.shop); return; }
  if (tgt?.kind === 'ladder') { useLadder(tx, ty); return; }
  if (tgt?.kind === 'bed') { askSleep(); return; }
  if (tgt?.kind === 'shelf') { openDex(); return; }
  if (tgt?.kind === 'bench') { openCraftPanel(); return; }
  if (tgt?.kind === 'stove') { openCookPanel(); return; }
  if (tgt?.kind === 'chest') { openRelics(); return; }
  if (tgt?.kind === 'service' && tgt.service) { openService(tgt.service); return; }
  if (tgt?.kind === 'object' && tgt.object?.kind === 'well') { openWell(); return; }
  if (tgt?.kind === 'object' && tgt.object?.kind === 'mailbox') { openMailbox(); return; }
  if (tgt?.kind === 'object' && tgt.object?.kind === 'hayRack') { openHayRack(); return; }
  if (tgt?.kind === 'object' && tgt.object?.kind === 'flowerSpot') {
    const key = 'pasture:' + tgt.tx + ',' + tgt.ty;
    if ((state.spotUses ?? {})[key] === state.day) { UI.toast('这里今天采过了', 'bad'); return; }
    gatherSpot('flower', tgt.tx, tgt.ty); return;
  }
  if (tgt?.kind === 'object' && tgt.object?.kind === 'mushroomSpot') {
    const key = 'pasture:' + tgt.tx + ',' + tgt.ty;
    if ((state.spotUses ?? {})[key] === state.day) { UI.toast('这里今天采过了', 'bad'); return; }
    gatherSpot('mushroom', tgt.tx, tgt.ty); return;
  }
  if (tgt?.kind === 'object' && tgt.object?.kind === 'trough') { UI.toast('水槽，动物喝水的地方', 'good'); return; }
  // 放牧区闸门：按一次开、再按一次关
  if (tgt?.kind === 'object' && tgt.object?.kind === 'gate') { togglePastureGate(); return; }

  // 优先：面朝的村民（只在农场有村民）
  if (!isIndoor(state.scene)) {
    const nearV = villagerNear(state, state.player.x, state.player.y, state.player.dir);
    if (nearV) { openVillagerPanel(nearV); return; }
  }

  // 其次：面朝的动物
  const near = animalNearInScene(state, state.player.x, state.player.y, state.player.dir);
  if (near) { openAnimalPanel(near); return; }

  const info = resolveTarget(state, tx, ty);
  if (!info) return;
  if (info.kind === 'bin') { openBin(); return; }
  if (info.kind === 'board') { openBoard(); return; }
  if (info.kind === 'order') { openShop(); return; }

  // 自动切换到正确工具
  if (info.tool && heldTool(state) !== info.tool) {
    const slot = hotbarSlotOfTool(state, info.tool);
    if (slot >= 0) {
      state.equipSlot = slot;
      UI.resetHotbarCache();
      if (state.autoSwitch) {
        UI.toast(`自动换上 ${['铜', '银', '金', '秘银'][state.tools[info.tool].tier - 1]}${TOOLS[info.tool].name}`);
      }
    } else if (!state.tools[info.tool].owned) {
      UI.toast(`需要${TOOLS[info.tool].name}，可以在订购箱购买`, 'bad');
      return;
    } else {
      UI.toast(`${TOOLS[info.tool].name}不在快捷栏里，按 Tab 打开背包放进去`, 'bad');
      return;
    }
  }

  if (info.needsSeed) {
    // 2026-12-03：只有'刚自动从背包取出种子'这一种情况要中断——
    // 那时手里本来是别的工具，不该把这次按键算成一次完整的播种劳作
    // （以前会出现"扣了体力但什么都没种"）。切到快捷栏里已有的种子则直接播种。
    // 2026-12-04：没有种子但有育好的苗时返回 'seedling'，直接按苗播种。
    const seedState = ensureSeedInHand();
    if (seedState === null) return;
    if (seedState === 'fetched') return;
  }

  if (info.kind === 'fish') {
    // B12：只允许固定钓位（站格 + 朝向 + 正前方水面）
    const px = Math.floor(state.player.x / TILE);
    const py = Math.floor((state.player.y - 6) / TILE);
    const fs = fishSpotAt(px, py, state.player.dir);
    if (!fs) {
      UI.toast('这里没有钓位：去池塘北岸/西岸/南岸，或地下湖钓位', 'bad');
      return;
    }
    if (tileAt(px + (state.player.dir === 'left' ? -1 : state.player.dir === 'right' ? 1 : 0),
               py + (state.player.dir === 'up' ? -1 : state.player.dir === 'down' ? 1 : 0)) !== T.WATER) {
      UI.toast('正前方不是水面', 'bad');
      return;
    }
    startFishing(fs);
    return;
  }

  startAction(info);
}

/**
 * 保证手里拿着可用的种子。
 * 返回：
 *   'ready'   —— 手里已经是种子，可以直接播种
 *   'switched'—— 快捷栏里有别的种子，已切过去，可以直接播种
 *   'fetched' —— 刚从背包取出一份放进快捷栏：**这次不算劳作**，
 *                让玩家再按一次空格播种（避免"扣了体力却没种下去"）
 *   null      —— 没有种子
 */
/** 温室育苗台里已经育好、可以用的苗（返回第一株的种子 id） */
function readySeedlingSeed(): string | null {
  const nowAbs = absoluteMinutes(state.day, state.time);
  const sd = (state.seedlings ?? []).find((s) => nowAbs >= s.doneAt);
  return sd ? sd.seed : null;
}

/**
 * 保证手上有"能种下去的东西"。
 * 返回：
 *   'ready'   —— 手里已经是种子，可以直接播种
 *   'switched'—— 快捷栏里有别的种子，已切过去，可以直接播种
 *   'fetched' —— 刚从背包取出一份放进快捷栏：**这次不算劳作**，
 *                让玩家再按一次空格播种（避免"扣了体力却没种下去"）
 *   'seedling'—— 没有种子但育苗台有育好的苗：直接按苗播种，不占快捷栏
 *   null      —— 既没种子也没苗
 */
function ensureSeedInHand(): 'ready' | 'switched' | 'fetched' | 'seedling' | null {
  const ref = state.hotbar[state.equipSlot];
  if (ref && ref.type === 'seed' && Bag.countInBag(state.bag, ref.id) > 0) return 'ready';

  // 快捷栏里是否有别的种子
  for (let i = 0; i < state.hotbar.length; i++) {
    const r = state.hotbar[i];
    if (r && r.type === 'seed' && Bag.countInBag(state.bag, r.id) > 0) {
      state.equipSlot = i;
      UI.resetHotbarCache();
      return 'switched';
    }
  }

  // 背包里还有种子 → 拿一份放到手上（这一次不算劳作）
  const seed = state.bag.find((s) => s && s.kind === 'seed');
  if (seed) {
    const slot = state.hotbar.findIndex((r) => r === null);
    const refNew: HotbarRef = { type: 'seed', id: seed.id };
    if (slot >= 0) {
      state.hotbar[slot] = refNew;
      state.equipSlot = slot;
    } else {
      state.hotbar[state.equipSlot] = refNew;
    }
    UI.resetHotbarCache();
    UI.toast(`把${getDef(seed.id)?.name ?? '种子'}放到手上，再按一次空格播种`);
    return 'fetched';
  }

  // 没有种子但育苗台有现成的苗 —— 直接种苗（不占种植槽、生长 −1 天）
  if (readySeedlingSeed()) return 'seedling';

  UI.toast('没有种子了，去订购箱买一些，或去温室育苗', 'bad');
  return null;
}

/* ---------------- 动物照料 ---------------- */

type AnimalAction = 'feed' | 'collect' | 'milk' | 'pet' | 'shear' | 'breed';

const ANIMAL_COST: Record<AnimalAction, { stamina: number; time: number }> = {
  feed: { stamina: 2, time: 10 },
  collect: { stamina: 2, time: 5 },
  milk: { stamina: 4, time: 15 },
  pet: { stamina: 1, time: 5 },
  shear: { stamina: 4, time: 20 },
  breed: { stamina: 3, time: 20 }
};

const ACTION_LABEL: Record<AnimalAction, string> = {
  feed: '喂食', collect: '捡蛋', milk: '挤奶', pet: '抚摸', shear: '剪毛', breed: '配种'
};

function animalCost(action: AnimalAction): { stamina: number; time: number } {
  const base = ANIMAL_COST[action];
  const night = state.time >= CFG.NIGHT_FROM;
  const mult = (night ? 2 : 1) * festivalEffects(state.day).staminaMult;
  return { stamina: Math.max(1, Math.round(base.stamina * mult)), time: base.time };
}

function buildAnimalWords(action: AnimalAction): Word[] {
  switch (action) {
    case 'feed': return makeWords('animal', bandFor(1), '喂食', 1);
    case 'collect': return makeWords('animal', bandFor(1), '捡蛋', 1);
    case 'milk': return makeWords('animal', bandFor(0), '挤奶', 3);
    case 'pet': return makeWords('animal', bandFor(0), '抚摸', 1);
    // 剪毛：三连短词，像剪刀一下下的节奏
    case 'shear': return makeWords('animal', bandFor(0), '剪毛', 3);
    case 'breed': return makeWords('animal', bandFor(2), '配种', 1);
  }
}

/** 该动物当前的「取产出」动作名与类型 */
function produceAction(a: Animal): { action: AnimalAction; label: string } {
  if (a.kind === 'sheep') return { action: 'shear', label: '剪毛' };
  if (a.kind === 'chicken') return { action: 'collect', label: '捡蛋' };
  return { action: 'milk', label: '挤奶' };
}

function animalTitle(a: Animal): string {
  const def = ANIMAL_DEFS[a.kind];
  return a.name ? `${a.name}` : def.name;
}

function openAnimalPanel(a: Animal): void {
  const def = ANIMAL_DEFS[a.kind];
  const q = happinessQuality(a.happiness);
  const ready = isProductReady(a);
  const produce = produceAction(a);
  const happyPct = Math.round(a.happiness);
  const stage = animalStageText(a);
  const partner = a.adult ? breedPartner(state, a) : null;

  // 羊显示羊毛生长度，其它显示「今天有没有产物」
  const productRow = !a.adult
    ? `<div class="as-row"><span class="k">${def.productName}</span><span class="v">— 还小，不产出</span></div>`
    : a.kind === 'sheep'
      ? `<div class="as-row"><span class="k">羊毛</span>
         <span class="happy-bar wool"><i style="width:${Math.round(a.wool)}%"></i></span>
         <span class="v">${ready ? '✓ 可剪' : Math.round(a.wool) + '%'}</span></div>`
      : `<div class="as-row"><span class="k">${def.productName}</span><span class="v">${ready ? '✓ 可收获' : '— 喂了明天才有'}</span></div>`;

  // 成长 / 怀孕状态行
  const stageRow = stage
    ? `<div class="as-row"><span class="k">状态</span><span class="v stage">${stage}</span></div>`
    : '';

  let tip: string;
  if (!a.adult) {
    tip = '幼崽要养大才会产出。按时喂食，几天后它就长大了。';
  } else if (a.pregnantDays > 0) {
    tip = '这几天多照顾它，小宝宝过几天就要出生了。';
  } else if (a.kind === 'sheep') {
    tip = '羊毛长满了才能剪。喂食让羊毛长得更快，心情决定羊毛品质。';
  } else {
    tip = `心情越好，${def.productName}品质越高。喂食 + 抚摸涨心情，饿着会掉。`;
  }

  // 配种条件说明
  const breedHint = a.adult && a.pregnantDays <= 0
    ? (partner
        ? '两只都成年、心情够好、今天都喂过，就能配种。'
        : '需要有另一只同类：成年、心情 ≥70、今天喂过。')
    : '';

  const status = `
    <div class="animal-status">
      <div class="as-row"><span class="k">心情</span>
        <span class="happy-bar"><i style="width:${happyPct}%"></i></span>
        <span class="v">${happyPct} · ${'★'.repeat(q)}</span></div>
      <div class="as-row"><span class="k">喂食</span><span class="v">${a.fedToday ? '✓ 已喂' : '✗ 还没喂'}</span></div>
      ${productRow}
      <div class="as-row"><span class="k">抚摸</span><span class="v">${a.pettedToday ? '✓ 已抚摸' : '✗ 还没摸'}</span></div>
      ${stageRow}
    </div>
    <p class="dim">${tip}</p>
    ${state.scene === 'pasture' ? '<p class="dim">🌿 正在草场放牧：今晚产出 +1、好感 +1。</p>' : ''}
    ${breedHint ? `<p class="dim">${breedHint}</p>` : ''}`;

  const actions: UI.ModalAction[] = [
    { label: a.fedToday ? '已喂食' : '喂食', cls: a.fedToday ? 'ghost' : 'green', onClick: () => { if (!a.fedToday) { UI.hideModal(); startAnimalAction(a, 'feed'); } } },
    { label: ready ? produce.label : '无产物', cls: ready ? 'green' : 'ghost', onClick: () => { if (ready) { UI.hideModal(); startAnimalAction(a, produce.action); } } },
    { label: a.pettedToday ? '已抚摸' : '抚摸', cls: a.pettedToday ? 'ghost' : '', onClick: () => { if (!a.pettedToday) { UI.hideModal(); startAnimalAction(a, 'pet'); } } }
  ];

  // 配种按钮：成年、未怀孕才出现
  if (a.adult && a.pregnantDays <= 0) {
    actions.push({
      label: '配种',
      cls: partner ? '' : 'ghost',
      onClick: () => { if (partner) { UI.hideModal(); startBreed(a, partner); } }
    });
  }

  actions.push({ label: '改名', cls: 'ghost', onClick: () => renameAnimal(a) });
  actions.push({ label: '离开', cls: 'ghost', onClick: () => UI.hideModal() });

  UI.showModal(`${def.icon} ${animalTitle(a)}`, status, actions);
}

/** 给动物起名 */
function renameAnimal(a: Animal): void {
  const def = ANIMAL_DEFS[a.kind];
  const cur = (a.name ?? '').replace(/"/g, '&quot;');
  UI.showModal(
    `给${def.name}起名`,
    `<p class="dim">起个名字，方便你认出它。</p>
     <input id="animal-name" class="inp" maxlength="8" placeholder="${def.name}" value="${cur}">`,
    [
      { label: '取消', cls: 'ghost', onClick: () => openAnimalPanel(a) },
      {
        label: '确定', cls: 'green', onClick: () => {
          const el = document.getElementById('animal-name') as HTMLInputElement | null;
          const name = (el?.value ?? '').trim().slice(0, 8);
          a.name = name || undefined;
          save();
          UI.toast(name ? `它叫 ${name} 了` : '取消了名字', 'good');
          openAnimalPanel(a);
        }
      }
    ]
  );
}

/** 开始配种：双方都要成年、心情够、今天喂过 */
function startBreed(a: Animal, partner: Animal): void {
  if (session.active) return;
  if (!canBreed(a) || !canBreed(partner)) {
    UI.toast('配种条件不满足（要成年、心情 ≥70、今天喂过）', 'bad');
    openAnimalPanel(a);
    return;
  }
  const cost = animalCost('breed');
  if (state.stamina < cost.stamina) {
    UI.toast('体力不够了，回屋睡觉吧', 'bad');
    openAnimalPanel(a);
    return;
  }

  pending = {
    kind: 'breed', tool: null, plots: [], nodeKey: null,
    animalId: a.id, partnerId: partner.id,
    stamina: cost.stamina, time: cost.time, label: '配种'
  };
  currentLabel = `配种 · ${animalTitle(a)} & ${animalTitle(partner)}`;
  UI.resetTypingCache();
  const dp = typingParams(0, 1);
  startTyping(buildAnimalWords('breed'), dp.tolerance, dp.timeMult, performance.now());
}

function startAnimalAction(a: Animal, action: AnimalAction): void {
  if (session.active) return;
  const cost = animalCost(action);
  if (state.stamina < cost.stamina) {
    UI.toast('体力不够了，回屋睡觉吧', 'bad');
    openAnimalPanel(a);
    return;
  }
  if (action === 'collect' || action === 'milk' || action === 'shear') {
    const def = ANIMAL_DEFS[a.kind];
    const probe = Bag.makeStack(def.productId, 1, happinessQuality(a.happiness));
    if (!Bag.canFit(state.bag, probe)) {
      UI.toast('背包满了，先去出货', 'bad');
      openAnimalPanel(a);
      return;
    }
  }

  const label = ACTION_LABEL[action];
  pending = {
    kind: action, tool: null, plots: [], nodeKey: null,
    animalId: a.id, stamina: cost.stamina, time: cost.time, label
  };
  currentLabel = `${label} · ${animalTitle(a)}`;
  UI.resetTypingCache();
  const dp = typingParams(0, 1);
  startTyping(buildAnimalWords(action), dp.tolerance, dp.timeMult, performance.now());
}

function applyAnimalAction(p: Pending, perfect: boolean): void {
  const a = p.animalId ? animalById(state, p.animalId) : null;
  if (!a) return;
  const def = ANIMAL_DEFS[a.kind];
  const cx = a.x, cy = a.y;

  switch (p.kind) {
    case 'feed':
      a.fedToday = true;
      a.happiness = Math.min(100, a.happiness + 8);
      state.stats.animalsTended++;
      floatText(cx, cy - 30, '喂食', '#d8f5c0');
      burst(cx, cy - 10, '#e8c86a', 8);
      Sound.play('plant');
      break;
    case 'pet':
      a.pettedToday = true;
      a.happiness = Math.min(100, a.happiness + 6);
      state.stats.animalsTended++;
      floatText(cx, cy - 30, '抚摸 ♥', '#f0a0b0');
      burst(cx, cy - 16, '#f0a0b0', 8);
      Sound.play('click');
      break;
    case 'collect':
    case 'milk':
    case 'shear': {
      if (!isProductReady(a)) return;
      const q = Math.min(5, happinessQuality(a.happiness) + (perfect ? 1 : 0) + festivalEffects(state.day).qualityBonus);
      Bag.addToBag(state.bag, Bag.makeStack(def.productId, 1, q));

      if (a.kind === 'sheep') {
        a.wool = 0;
        // 剪完毛的羊看起来清爽了
        burst(cx, cy - 12, '#f7f4ec', 16, 1.2);
        floatText(cx, cy - 34, `羊毛 ${'★'.repeat(q)}`, '#fff2b8', 15);
      } else {
        a.productReady = false;
        burst(cx, cy - 10, '#f5f0e6', 12);
        floatText(cx, cy - 34, `${def.productName} ${'★'.repeat(q)}`, '#fff2b8', 15);
      }

      a.happiness = Math.min(100, a.happiness + 2);
      state.stats.productsCollected++;
      Sound.play('harvest');
      break;
    }
    case 'breed': {
      const partner = p.partnerId ? animalById(state, p.partnerId) : null;
      if (!partner) return;
      // 只让玩家操作的那只怀孕，减少连续刷数量
      a.pregnantDays = PREGNANCY_DAYS[a.kind];
      a.happiness = Math.min(100, a.happiness + 5);
      partner.happiness = Math.min(100, partner.happiness + 5);
      // 消耗掉当天的喂食，避免同一天反复配种
      a.fedToday = false;
      partner.fedToday = false;
      state.stats.animalsTended++;

      floatText(cx, cy - 34, `有喜了 ♥`, '#f0a0b0', 14);
      burst(cx, cy - 14, '#f0a0b0', 14, 1.1);
      Sound.play('perfect');
      UI.toast(`${animalTitle(a)} 怀孕了，${PREGNANCY_DAYS[a.kind]} 天后会有小宝宝`, 'good');
      break;
    }
    default:
      break;
  }
}

function buyAnimal(kind: AnimalKind): void {
  const def = ANIMAL_DEFS[kind];
  if (state.coins < def.price) { UI.toast('金币不够', 'bad'); return; }
  const count = state.animals.filter((a) => a.kind === kind).length;
  if (count >= PER_KIND_LIMIT) { UI.toast(`围栏已经满了（每种最多 ${PER_KIND_LIMIT} 只）`, 'bad'); return; }
  state.coins -= def.price;
  state.animals.push(createAnimal(kind, `${def.name}${count + 1}`));
  Sound.play('levelup');
  UI.toast(`购入 ${def.name}！去围栏看看它`, 'good');
  save();
  openShop();
}

/* ---------------- 村民社交 ---------------- */

function openVillagerPanel(v: Villager, reaction?: string): void {
  const def = VILLAGER_DEFS[v.id];
  if (!def) return;
  const h = hearts(v.friendship);
  const heartsStr = '♥'.repeat(h) + '<span class="dim">' + '♡'.repeat(5 - h) + '</span>';
  const isBday = isBirthdayToday(v.id, state.day);

  // 生日当天：招呼语换成生日那句，而不是日常问候
  const greetLine = isBday ? def.birthdayLine : def.greet;
  const speech = reaction
    ? `<p class="v-reaction">“${reaction}”</p>`
    : `<p class="dim v-greet">“${greetLine}”</p>`;

  const bdayTag = isBday
    ? `<div class="bday-banner">🎂 今天是 ${def.name} 的生日！<span class="bday-sub">送礼好感 ×${BIRTHDAY_GIFT_MULT}</span></div>`
    : '';

  // 恋爱线：有心事 / 可告白
  const hasEvent = isRomanceable(v.id) && romancePending(v);
  const canLove = isRomanceable(v.id) && romanceConfessable(v);
  const loverTag = v.romanceLover
    ? `<div class="lover-banner">💗 你们在一起了</div>`
    : '';

  const body = `
    <div class="villager-head">
      <span class="v-icon">${def.icon}</span>
      <div class="v-info">
        <b>${def.name}</b> <span class="dim">${def.role}</span>
        <div class="v-hearts">${heartsStr}</div>
      </div>
    </div>
    ${loverTag}
    ${bdayTag}
    ${speech}
    <div class="animal-status">
      <div class="as-row"><span class="k">聊天</span><span class="v">${v.talkedToday ? '✓ 今天聊过了' : '✗ 还没聊'}</span></div>
      <div class="as-row"><span class="k">送礼</span><span class="v">${v.giftedToday ? '✓ 今天送过了' : isBday ? '✗ 还没送（今天翻倍）' : '✗ 还没送'}</span></div>
    </div>
    ${hasEvent ? '<p class="dim">她看起来有心事，好像想和你说点什么。</p>' : ''}
    ${canLove ? '<p class="dim">你们之间，好像只差一句话了。</p>' : ''}
    <p class="dim">打出${def.name}说的话就能聊起来。送礼时留意对方的反应，就知道送得对不对。</p>`;

  const actions: UI.ModalAction[] = [];
  if (hasEvent) {
    actions.push({ label: '听她说', cls: 'green', onClick: () => { UI.hideModal(); startRomanceEvent(v); } });
  }
  if (canLove) {
    actions.push({ label: '表明心意', cls: 'green', onClick: () => { UI.hideModal(); beginRomanceTyping(v, 'confess'); } });
  }
  actions.push({ label: v.talkedToday ? '已聊过' : '聊天', cls: v.talkedToday ? 'ghost' : hasEvent ? 'ghost' : 'green', onClick: () => { if (!v.talkedToday) { UI.hideModal(); startChat(v); } } });
  actions.push({ label: v.giftedToday ? '已送礼' : '送礼', cls: v.giftedToday ? 'ghost' : isBday ? 'green' : '', onClick: () => { if (!v.giftedToday) { UI.hideModal(); openGiftPanel(v); } } });
  actions.push({ label: '离开', cls: 'ghost', onClick: () => UI.hideModal() });

  UI.showModal(`${def.icon} ${def.name}`, body, actions);
}

function startChat(v: Villager): void {
  if (session.active) return;
  const def = VILLAGER_DEFS[v.id];
  // 优先用后台预生成好的 AI 台词；没有就退回预置台词（AI 不可用时永远走这条）
  const phrase = pickChatPhrase(def, state.day);
  const aiLine = takeCachedLine(v.id, state.day);
  const finalPhrase = aiLine ?? phrase;
  const isAi = !!aiLine;
  const cost = { stamina: 1, time: 10 };
  if (state.stamina < cost.stamina) {
    UI.toast('太累了，先歇歇吧', 'bad');
    openVillagerPanel(v);
    return;
  }
  pending = {
    kind: 'chat', tool: null, plots: [], nodeKey: null,
    villagerId: v.id, stamina: cost.stamina, time: cost.time, label: `和 ${def.name} 聊天`
  };
  currentLabel = isAi ? `和 ${def.name} 聊天 · AI` : `和 ${def.name} 聊天`;
  UI.resetTypingCache();
  const word: Word = { text: finalPhrase.en, zh: finalPhrase.zh, diff: difficulty(finalPhrase.en) };
  const dp = typingParams(0, 1);
  startTyping([word], dp.tolerance, dp.timeMult, performance.now());
}

function applyChat(p: Pending, perfect: boolean): void {
  const v = p.villagerId ? villagerById(state, p.villagerId) : null;
  if (!v) return;
  const def = VILLAGER_DEFS[v.id];
  addFriendship(v, perfect ? 10 : 6);
  v.talkedToday = true;
  state.stats.chats++;
  floatText(v.x, v.y - 52, perfect ? '聊得投机 ♥' : '聊了聊', '#f0a0b0');
  Sound.play('click');
  UI.toast(perfect ? `${def.name}：“和你聊天真有意思！”` : `${def.name} 和你聊了几句。`, 'good');
}

function openGiftPanel(v: Villager): void {
  const def = VILLAGER_DEFS[v.id];
  const items = state.bag.map((s, i) => ({ s, i })).filter((x) => x.s);
  if (items.length === 0) {
    UI.toast('背包空空的，没东西可送', 'bad');
    openVillagerPanel(v);
    return;
  }
  const rows = items.map(({ s, i }) => {
    const d = getDef(s!.id);
    const star = s!.quality ? ' ' + '★'.repeat(s!.quality) : '';
    return `<div class="gift-row" data-gift="${i}">
      <span class="ic">${d?.icon ?? '?'}</span>
      <span class="nm">${d?.name ?? s!.id}${star} ×${s!.qty}</span>
    </div>`;
  }).join('');
  UI.showModal(
    `送给 ${def.name}`,
    `<p class="dim">选一件礼物。对方喜不喜欢，送出去听听怎么说就知道了。</p>
     <div class="gift-list">${rows}</div>`,
    [{ label: '返回', cls: 'ghost', onClick: () => { UI.hideModal(); openVillagerPanel(v); } }]
  );
  document.querySelectorAll<HTMLElement>('[data-gift]').forEach((el) => {
    el.addEventListener('click', () => giveGift(v, Number(el.dataset.gift)));
  });
}

function giveGift(v: Villager, bagIndex: number): void {
  const s = state.bag[bagIndex];
  if (!s) return;
  const def = VILLAGER_DEFS[v.id];
  const reaction = giftReaction(def, s.id);
  const gain = giftGain(def, s.id, state.day);
  addFriendship(v, gain);
  Bag.removeFromBag(state.bag, s.id, 1, s.quality);
  v.giftedToday = true;
  state.stats.gifts++;
  Sound.play(reaction === 'dislike' ? 'error' : 'coin');
  const line = pickReaction(def, reaction);
  UI.hideModal();
  openVillagerPanel(v, line);
  UI.resetHotbarCache();
  save();
}

/* ---------------- 出货 ---------------- */

interface SellLine { stack: ItemStack; total: number }

function sellLines(): SellLine[] {
  const mult = festivalEffects(state.day).sellMult;
  const lines: SellLine[] = [];
  for (const s of state.bag) {
    if (!s || !isSellable(s)) continue;
    lines.push({ stack: s, total: Math.round(sellPrice(s) * s.qty * mult) });
  }
  return lines;
}

function openBin(): void {
  const lines = sellLines();
  if (lines.length === 0) {
    UI.toast('背包里没有可出售的东西');
    return;
  }
  const total = lines.reduce((n, l) => n + l.total, 0);
  const rows = lines.map((l) => {
    const def = getDef(l.stack.id);
    const q = l.stack.quality ?? 1;
    return `<div class="report-grid">
      <span class="k">${def?.icon ?? ''} ${def?.name ?? ''} ×${l.stack.qty} <span class="dim">${'★'.repeat(q)}</span></span>
      <span class="v">${l.total} G</span></div>`;
  }).join('');

  const fest = festivalEffects(state.day);
  const festNote = fest.sellMult > 1
    ? `<p class="season-note">${fest.festival?.icon ?? ''} <b>${fest.festival?.name ?? ''}</b>进行中 —— 今天出货价格 +${Math.round((fest.sellMult - 1) * 100)}%！</p>`
    : '';

  UI.showModal(
    '出货箱',
    `${rows}<hr class="report-hr">
     <div class="report-total"><span>合计</span><span>${total} G</span></div>
     ${festNote}
     <p class="dim">出货会卖掉背包里所有作物、鱼和动物产物。</p>`,
    [
      { label: '算了', cls: 'ghost', onClick: () => UI.hideModal() },
      { label: `全部出货 ${total}G`, cls: 'green', onClick: () => { UI.hideModal(); sellAll(); } }
    ]
  );
}

function sellAll(): void {
  const mult = festivalEffects(state.day).sellMult;
  let total = 0;
  let count = 0;
  for (const s of state.bag) {
    if (!s || !isSellable(s)) continue;
    total += Math.round(sellPrice(s) * s.qty * mult);
    count += s.qty;
  }
  if (count === 0) return;
  for (let i = 0; i < state.bag.length; i++) {
    const s = state.bag[i];
    if (s && isSellable(s)) state.bag[i] = null;
  }
  state.coins += total;
  state.todayEarned += total;
  state.stats.earned += total;
  state.stats.sold += count;
  Sound.play('coin');
  floatText(18 * TILE + 24, 8 * TILE - 10, `+${total}G`, '#ffe27a', 18);
  UI.toast(`出货 ${count} 件，收入 ${total} G`, 'good');
  UI.resetHotbarCache();
  save();
}

/* ---------------- 商店 ---------------- */

/** 种子实价（含播种祭半价 + 掌柜好感折扣） */
function seedPrice(id: CropId): number {
  const base = CROPS[id].seed * festivalEffects(state.day).seedMult * shopDiscount(state);
  return Math.max(1, Math.round(base));
}

function openShop(): void {
  const curSeason = seasonOfDay(state.day);
  const fest = festivalEffects(state.day);
  const seedRows = CROP_ORDER.map((id) => {
    const c = CROPS[id];
    const price = seedPrice(id);
    const cant = state.coins < price ? ' cant' : '';
    const stock = Bag.countInBag(state.bag, Bag.seedItemId(id));
    const inSeason = c.season === curSeason;
    const seasonTag = c.greenhouseOnly
      ? `<span class="season-tag off">❄️ 温室专属</span>`
      : inSeason
        ? `<span class="season-tag in">${SEASON_ICON[c.season]} 当季</span>`
        : `<span class="season-tag off">${SEASON_ICON[c.season]} ${seasonLabel(c.season)} · 慢一倍</span>`;
    const saleTag = fest.seedMult < 1 ? `<span class="season-tag in">半价</span>` : '';
    const oldPrice = fest.seedMult < 1 ? `<s class="dm">${c.seed}G</s> ` : '';
    const isFlower = c.kind === 'flower';
    const infoLine = isFlower
      ? `${c.days}天开花 · 卖只值 ${c.price}G，但送礼好感更高`
      : `${c.days}天成熟 · 售${c.price}G · 持有 ${stock}`;
    return `<div class="shop-row${cant}">
      <div>
        <div class="nm">${c.emoji} ${cropSeedName(id)} <span class="dm">${c.en}</span> ${seasonTag}${saleTag}</div>
        <div class="dt">${infoLine}</div>
      </div>
      <div class="pr">${oldPrice}${price}G</div>
      <div class="buy-group">
        <button class="btn small" data-seed="${id}" data-n="1" ${state.coins < price ? 'disabled' : ''}>1</button>
        <button class="btn small ghost" data-seed="${id}" data-n="5" ${state.coins < price * 5 ? 'disabled' : ''}>5</button>
      </div>
    </div>`;
  }).join('');

  const toolRows = (Object.keys(TOOLS) as ToolId[]).map((id) => {
    const def = TOOLS[id];
    const st = state.tools[id];
    if (!st.owned) {
      return `<div class="shop-row${state.coins < def.price ? ' cant' : ''}">
        <div><div class="nm">${def.icon} ${def.name}</div>
        <div class="dt">${def.actionLabel} · 体力 ${def.stamina} · 未持有</div></div>
        <div class="pr">${def.price}G</div>
        <div class="buy-group"><button class="btn small" data-tool="${id}" ${state.coins < def.price ? 'disabled' : ''}>购买</button></div>
      </div>`;
    }

    // 耐久
    const max = toolMaxDurability(st.tier);
    const ratio = durabilityRatio(st.durability, st.tier);
    const durText = st.durability <= 0 ? '已损坏' : `${Math.ceil(st.durability)}/${max}`;
    const durCls = ratio <= 0 ? 'bad' : ratio < DURABILITY_WARN ? 'warn' : 'ok';
    const rc = repairCost(st.tier);
    const needRepair = st.durability < max;
    const canRepair = needRepair && state.coins >= rc;
    const repairBtn = needRepair
      ? `<button class="btn small ${canRepair ? '' : 'ghost'}" data-repair="${id}" ${canRepair ? '' : 'disabled'}
           title="修理 ${rc}G">修 ${rc}G</button>`
      : '';

    if (st.tier >= 4) {
      return `<div class="shop-row done">
        <div><div class="nm">${def.icon} 秘银${def.name}</div>
        <div class="dt">已满级 · 耐久 <b class="dur ${durCls}">${durText}</b></div></div>
        <div class="pr">MAX</div>
        <div class="buy-group">${repairBtn}</div>
      </div>`;
    }

    const next = st.tier + 1;
    const info = tierInfo(next);
    const mat = upgradeMaterial(id, next);
    const wood = Bag.countInBag(state.bag, 'mat.wood');
    const stoneHave = Bag.countInBag(state.bag, 'mat.stone');
    const copperHave = Bag.countInBag(state.bag, 'mat.copper');
    const ironHave = Bag.countInBag(state.bag, 'mat.iron');
    const gemHave = Bag.countInBag(state.bag, 'mat.gem');
    const enough = state.coins >= mat.cost && wood >= mat.wood && stoneHave >= mat.stone
      && copperHave >= mat.copper && ironHave >= mat.iron && gemHave >= mat.gem;
    const need = [
      mat.cost > 0 ? `${mat.cost}G` : '',
      mat.wood > 0 ? `木${mat.wood}(${wood})` : '',
      mat.stone > 0 ? `石${mat.stone}(${stoneHave})` : '',
      mat.copper > 0 ? `<span class="ore">铜${mat.copper}(${copperHave})</span>` : '',
      mat.iron > 0 ? `<span class="ore">铁${mat.iron}(${ironHave})</span>` : '',
      mat.gem > 0 ? `<span class="ore">宝${mat.gem}(${gemHave})</span>` : ''
    ].filter(Boolean).join(' + ');
    return `<div class="shop-row">
      <div><div class="nm">${def.icon} ${['铜', '银', '金', '秘银'][st.tier - 1]}${def.name} → ${info.name}${def.name}</div>
      <div class="dt">耐久 <b class="dur ${durCls}">${durText}</b> · ${info.desc} · 需要 ${need}</div></div>
      <div class="pr">${info.name}</div>
      <div class="buy-group">${repairBtn}<button class="btn small" data-up="${id}" ${enough ? '' : 'disabled'}>升级</button></div>
    </div>`;
  }).join('');

  const animalRows = ANIMAL_ORDER.map((kind) => {
    const def = ANIMAL_DEFS[kind];
    const count = state.animals.filter((a) => a.kind === kind).length;
    const full = count >= PER_KIND_LIMIT;
    const cant = state.coins < def.price || full;
    return `<div class="shop-row${cant ? ' cant' : ''}">
      <div><div class="nm">${def.icon} ${def.name}</div>
      <div class="dt">产${def.productName}（${getDef(def.productId)?.price ?? 0}G/天）· 已养 ${count}/6</div></div>
      <div class="pr">${def.price}G</div>
      <div class="buy-group"><button class="btn small" data-animal="${kind}" ${cant ? 'disabled' : ''}>${full ? '满栏' : '购买'}</button></div>
    </div>`;
  }).join('');

  const bagRow = state.bagSize < 32
    ? `<div class="shop-row${state.coins < (state.bagSize === 16 ? 2000 : 5000) ? ' cant' : ''}">
        <div><div class="nm">🎒 背包扩容</div>
        <div class="dt">${state.bagSize} → ${state.bagSize === 16 ? 24 : 32} 格</div></div>
        <div class="pr">${state.bagSize === 16 ? 2000 : 5000}G</div>
        <div class="buy-group"><button class="btn small" id="btn-bagup"
          ${state.coins < (state.bagSize === 16 ? 2000 : 5000) ? 'disabled' : ''}>扩容</button></div>
      </div>`
    : '<p class="dim">背包已经是最大容量了。</p>';

  // 土地扩建已取消（B3：90 格全部初始可用）
  const landRow = '<p class="dim">农场 90 格耕地已全部开放，无需购买。</p>';
  const ropeDef = getDef('tool.rope');
  const ropeRow = `<div class="shop-row"><div><div class="nm">${ropeDef?.icon ?? '🪢'} 绳索 <span class="dm">矿洞任意层回地面，R 使用</span></div><div class="dt">持有 ${Bag.countInBag(state.bag, 'tool.rope')}</div></div><div class="pr">${ropeDef?.price ?? 300}G</div><div class="buy-group"><button class="btn small green" data-rope="1">买</button></div></div>`;

  UI.showModal(
    '订购箱',
    `<p class="dim">邮购直达。种子、工具、动物、背包扩容都在这儿。现在是 ${SEASON_ICON[curSeason]} <b>${seasonLabel(curSeason)}</b>，当季作物长得快。</p>
     <h3>种子</h3><div class="shop-list">${seedRows}</div>
     <h3>工具</h3><div class="shop-list">${toolRows}</div>
     <h3>动物</h3><div class="shop-list">${animalRows}</div>
     <h3>其他</h3><div class="shop-list">${landRow}${bagRow}${ropeRow}</div>
     <hr class="report-hr">
     <div class="report-total"><span>持有金币</span><span>${state.coins} G</span></div>
     <p class="dim">材料：🪵 木材 ${Bag.countInBag(state.bag, 'mat.wood')} · 🪨 石材 ${Bag.countInBag(state.bag, 'mat.stone')} · 🌿 纤维 ${Bag.countInBag(state.bag, 'mat.fiber')}</p>`,
    [{ label: '离开', cls: 'ghost', onClick: () => UI.hideModal() }],
    true
  );

  document.querySelectorAll<HTMLElement>('[data-seed]').forEach((el) => {
    el.addEventListener('click', () => {
      buySeed(el.dataset.seed as CropId, Number(el.dataset.n ?? '1'));
    });
  });
  document.querySelectorAll<HTMLElement>('[data-tool]').forEach((el) => {
    el.addEventListener('click', () => buyTool(el.dataset.tool as ToolId));
  });
  document.querySelectorAll<HTMLElement>('[data-rope]').forEach((el) => {
    el.addEventListener('click', () => {
      const price = getDef('tool.rope')?.price ?? 300;
      if (state.coins < price) { UI.toast('金币不够', 'bad'); return; }
      if (!Bag.canFit(state.bag, Bag.makeStack('tool.rope', 1))) { UI.toast('背包满了', 'bad'); return; }
      state.coins -= price;
      Bag.addToBag(state.bag, Bag.makeStack('tool.rope', 1));
      UI.toast('买了绳索（矿洞里按 R 回地面）', 'good');
      save();
      openShop();
    });
  });
  document.querySelectorAll<HTMLElement>('[data-up]').forEach((el) => {
    el.addEventListener('click', () => upgradeTool(el.dataset.up as ToolId));
  });
  document.querySelectorAll<HTMLElement>('[data-repair]').forEach((el) => {
    el.addEventListener('click', () => repairTool(el.dataset.repair as ToolId));
  });
  document.querySelectorAll<HTMLElement>('[data-animal]').forEach((el) => {
    el.addEventListener('click', () => buyAnimal(el.dataset.animal as AnimalKind));
  });
  document.getElementById('btn-bagup')?.addEventListener('click', () => upgradeBag());
}

function buySeed(id: CropId, n: number): void {
  const cost = seedPrice(id) * n;
  if (state.coins < cost) { UI.toast('金币不够', 'bad'); return; }
  const item = Bag.makeStack(Bag.seedItemId(id), n);
  if (!Bag.canFit(state.bag, item)) { UI.toast('背包放不下了', 'bad'); return; }

  state.coins -= cost;
  Bag.addToBag(state.bag, item);
  Sound.play('coin');
  UI.toast(tr('购入 {n} ×{c}', 'Bought {n} ×{c}', { n: cropSeedName(id), c: n }), 'good');
  UI.resetHotbarCache();
  save();
  openShop();
}

function buyTool(id: ToolId): void {
  const def = TOOLS[id];
  if (state.tools[id].owned) return;
  if (state.coins < def.price) { UI.toast('金币不够', 'bad'); return; }
  state.coins -= def.price;
  state.tools[id].owned = true;
  state.tools[id].tier = 1;
  state.tools[id].durability = toolMaxDurability(1);

  const slot = state.hotbar.findIndex((r) => r === null);
  if (slot >= 0) state.hotbar[slot] = { type: 'tool', id };

  Sound.play('levelup');
  UI.toast(`获得 ${def.name}！已放进快捷栏`, 'good');
  UI.resetHotbarCache();
  save();
  openShop();
}

function upgradeTool(id: ToolId): void {
  const st = state.tools[id];
  if (st.tier >= 4) return;
  const next = st.tier + 1;
  const mat = upgradeMaterial(id, next);

  if (state.coins < mat.cost) { UI.toast('金币不够', 'bad'); return; }
  if (Bag.countInBag(state.bag, 'mat.wood') < mat.wood) { UI.toast(`木材不够，需要 ${mat.wood}`, 'bad'); return; }
  if (Bag.countInBag(state.bag, 'mat.stone') < mat.stone) { UI.toast(`石材不够，需要 ${mat.stone}`, 'bad'); return; }
  if (Bag.countInBag(state.bag, 'mat.copper') < mat.copper) { UI.toast(`铜矿不够，需要 ${mat.copper}（去矿洞挖）`, 'bad'); return; }
  if (Bag.countInBag(state.bag, 'mat.iron') < mat.iron) { UI.toast(`铁矿不够，需要 ${mat.iron}（矿洞 3 层以下）`, 'bad'); return; }
  if (Bag.countInBag(state.bag, 'mat.gem') < mat.gem) { UI.toast(`宝石不够，需要 ${mat.gem}（矿洞最深处）`, 'bad'); return; }

  state.coins -= mat.cost;
  if (mat.wood) Bag.removeFromBag(state.bag, 'mat.wood', mat.wood);
  if (mat.stone) Bag.removeFromBag(state.bag, 'mat.stone', mat.stone);
  if (mat.copper) Bag.removeFromBag(state.bag, 'mat.copper', mat.copper);
  if (mat.iron) Bag.removeFromBag(state.bag, 'mat.iron', mat.iron);
  if (mat.gem) Bag.removeFromBag(state.bag, 'mat.gem', mat.gem);
  st.tier = next;
  // 升级等于换了把新工具，耐久修满到新等级上限
  st.durability = toolMaxDurability(next);

  Sound.play('levelup');
  UI.toast(`${TOOLS[id].name} 升级为 ${tierInfo(next).name}${TOOLS[id].name}！`, 'good');
  UI.resetHotbarCache();
  save();
  openShop();
}

/** 花钱把工具修满 */
function repairTool(id: ToolId): void {
  const st = state.tools[id];
  if (!st || !st.owned) return;
  const max = toolMaxDurability(st.tier);
  if (st.durability >= max) {
    UI.toast('这把工具还好好的', 'bad');
    return;
  }
  const rc = repairCost(st.tier);
  if (state.coins < rc) { UI.toast('金币不够', 'bad'); return; }

  state.coins -= rc;
  st.durability = max;

  Sound.play('levelup');
  UI.toast(`${TOOLS[id].name}修好了！`, 'good');
  UI.resetHotbarCache();
  save();
  openShop();
}

function upgradeBag(): void {
  if (state.bagSize >= 32) return;
  const cost = state.bagSize === 16 ? 2000 : 5000;
  if (state.coins < cost) { UI.toast('金币不够', 'bad'); return; }
  state.coins -= cost;
  const next = state.bagSize === 16 ? 24 : 32;
  const grown = Bag.emptyBag(next);
  for (let i = 0; i < state.bag.length; i++) grown[i] = state.bag[i];
  state.bag = grown;
  state.bagSize = next;
  Sound.play('levelup');
  UI.toast(`背包扩容到 ${next} 格`, 'good');
  save();
  openShop();
}

/* ---------------- 背包界面 ---------------- */

type BagFilter = 'all' | 'seed' | 'crop' | 'fish' | 'product' | 'material' | 'tool';
let bagFilter: BagFilter = 'all';
let bagSel = -1;

function openBag(): void {
  bagSel = -1;
  renderBag();
}

function renderBag(): void {
  const tabs: Array<{ id: BagFilter; label: string }> = [
    { id: 'all', label: '全部' },
    { id: 'seed', label: '种子' },
    { id: 'crop', label: '作物' },
    { id: 'fish', label: '鱼' },
    { id: 'product', label: '产物' },
    { id: 'material', label: '材料' },
    { id: 'tool', label: '工具' }
  ];
  const tabHtml = tabs.map((t) =>
    `<button class="tab${bagFilter === t.id ? ' on' : ''}" data-tab="${t.id}">${t.label}</button>`
  ).join('');

  let gridHtml = '';
  if (bagFilter === 'tool') {
    gridHtml = `<div class="bag-grid tools">${(Object.keys(TOOLS) as ToolId[]).map((id) => {
      const st = state.tools[id];
      const def = TOOLS[id];
      if (!st.owned) {
        return `<div class="bag-slot locked"><span class="ic">🔒</span><span class="nm">${def.name}</span></div>`;
      }
      return `<div class="bag-slot tool" data-toolid="${id}">
        <span class="ic">${def.icon}</span>
        <span class="nm">${['铜', '银', '金', '秘银'][st.tier - 1]}${def.name}</span></div>`;
    }).join('')}</div>`;
  } else {
    gridHtml = `<div class="bag-grid">${state.bag.map((s, i) => {
      if (!s) return `<div class="bag-slot empty" data-slot="${i}"></div>`;
      if (bagFilter !== 'all' && s.kind !== bagFilter) {
        return `<div class="bag-slot dimmed" data-slot="${i}"></div>`;
      }
      const def = getDef(s.id);
      const star = s.quality ? `<span class="st">${'★'.repeat(s.quality)}</span>` : '';
      return `<div class="bag-slot${bagSel === i ? ' sel' : ''}" data-slot="${i}">
        <span class="ic">${def?.icon ?? '?'}</span>
        <span class="ct">${s.qty}</span>
        ${star}
      </div>`;
    }).join('')}</div>`;
  }

  // 详情
  let detail = '<p class="dim">点击格子查看详情</p>';
  if (bagFilter === 'tool') {
    detail = '<p class="dim">点击工具放入快捷栏</p>';
  } else if (bagSel >= 0 && state.bag[bagSel]) {
    const s = state.bag[bagSel]!;
    const def = getDef(s.id);
    detail = `<div class="bag-detail">
      <div><b>${def?.name ?? s.id}</b>${s.quality ? ` <span class="st">${'★'.repeat(s.quality)}</span>` : ''} ×${s.qty}</div>
      <div class="dim">${def?.desc ?? ''}</div>
      <div class="det-actions">
        ${s.kind === 'seed' ? '<button class="btn small" id="d-hotbar">放入快捷栏</button>' : ''}
        <button class="btn small ghost" id="d-drop">丢弃 1 个</button>
      </div>
    </div>`;
  }

  UI.showModal(
    '背包',
    `<div class="tabs">${tabHtml}</div>
     ${gridHtml}
     <div class="bag-detail-wrap">${detail}</div>`,
    [{ label: '关闭', cls: 'ghost', onClick: () => UI.hideModal() }],
    true
  );

  document.querySelectorAll<HTMLElement>('[data-tab]').forEach((el) => {
    el.addEventListener('click', () => {
      bagFilter = el.dataset.tab as BagFilter;
      bagSel = -1;
      renderBag();
    });
  });
  document.querySelectorAll<HTMLElement>('[data-slot]').forEach((el) => {
    el.addEventListener('click', () => {
      const i = Number(el.dataset.slot);
      const s = state.bag[i];
      if (!s) {
        bagSel = -1;
        renderBag();
        return;
      }
      // 被当前筛选排除的格子不响应点击
      if (bagFilter !== 'all' && s.kind !== bagFilter) return;
      bagSel = i;
      renderBag();
    });
  });
  document.querySelectorAll<HTMLElement>('[data-toolid]').forEach((el) => {
    el.addEventListener('click', () => {
      putToolInHotbar(el.dataset.toolid as ToolId);
      renderBag();
    });
  });
  document.getElementById('d-hotbar')?.addEventListener('click', () => {
    const s = state.bag[bagSel];
    if (!s) return;
    putSeedInHotbar(s.id);
    renderBag();
  });
  document.getElementById('d-drop')?.addEventListener('click', () => {
    const s = state.bag[bagSel];
    if (!s) return;
    Bag.removeFromBag(state.bag, s.id, 1, s.quality);
    UI.toast(`丢弃了 1 个 ${getDef(s.id)?.name ?? ''}`);
    if (!state.bag[bagSel]) bagSel = -1;
    UI.resetHotbarCache();
    renderBag();
  });
}

function putToolInHotbar(id: ToolId): void {
  const existing = state.hotbar.findIndex((r) => r && r.type === 'tool' && r.id === id);
  if (existing >= 0) {
    state.equipSlot = existing;
    UI.toast(`${TOOLS[id].name}已在快捷栏 ${existing + 1}`);
    UI.resetHotbarCache();
    return;
  }
  const slot = state.hotbar.findIndex((r) => r === null);
  const target = slot >= 0 ? slot : state.equipSlot;
  state.hotbar[target] = { type: 'tool', id };
  state.equipSlot = target;
  UI.resetHotbarCache();
  UI.toast(`${TOOLS[id].name} 放入快捷栏 ${target + 1}`);
}

function putSeedInHotbar(itemId: string): void {
  const existing = state.hotbar.findIndex((r) => r && r.type === 'seed' && r.id === itemId);
  if (existing >= 0) {
    state.equipSlot = existing;
    UI.resetHotbarCache();
    UI.toast('已经在快捷栏里了');
    return;
  }
  const slot = state.hotbar.findIndex((r) => r === null);
  const target = slot >= 0 ? slot : state.equipSlot;
  state.hotbar[target] = { type: 'seed', id: itemId };
  state.equipSlot = target;
  UI.resetHotbarCache();
  UI.toast(`${getDef(itemId)?.name ?? '种子'} 放入快捷栏 ${target + 1}`);
}

/* ---------------- 词库界面 ---------------- */

let editingSet: CustomSet | null = null;
let editingChinese: ChineseSet | null = null;
/** 词库界面当前 tab：en=英文词库，zh=中文句子库 */
let wordsTab: 'en' | 'zh' = 'en';

function uid(): string {
  return 'ws' + Math.random().toString(36).slice(2, 8);
}

function catOptions(current: string): string {
  const opts: Array<[string, string]> = [
    ['all', '全部动作'],
    ...(Object.keys(CATEGORY_LABEL) as WordCategory[]).map((c) => [c, CATEGORY_LABEL[c]] as [string, string])
  ];
  return opts.map(([v, l]) => `<option value="${v}"${v === current ? ' selected' : ''}>${l}</option>`).join('');
}

function chineseCatOptions(current: string): string {
  const opts: Array<[string, string]> = [
    ['all', '全部场景'],
    ...CHINESE_CATS.map((c) => [c, CHINESE_CAT_LABEL[c]] as [string, string])
  ];
  return opts.map(([v, l]) => `<option value="${v}"${v === current ? ' selected' : ''}>${l}</option>`).join('');
}

function openWords(): void {
  editingSet = null;
  renderWords();
}

function renderWords(): void {
  if (wordsTab === 'zh') { renderChineseWords(); return; }
  renderEnglishWords();
}

/** 词库弹窗顶部的 英文 / 中文 tab */
function wordsTabs(): string {
  return `<div class="wtabs">
    <button class="wtab ${wordsTab === 'en' ? 'on' : ''}" id="wtab-en">英文单词</button>
    <button class="wtab ${wordsTab === 'zh' ? 'on' : ''}" id="wtab-zh">中文句子</button>
  </div>`;
}

/**
 * textarea 的内容走 innerHTML 注入：`<` `&` 必须转义，否则 MyBatis 的
 * `<select>` 这类词条在回显时会被当成标签吞掉。浏览器读回 .value 时会自动还原。
 */
function escapeTextarea(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
}

function renderEnglishWords(): void {
  const sets = getCustomSets();
  const cats = Object.keys(CATEGORY_LABEL) as WordCategory[];
  const stats = cats.map((c) => `${CATEGORY_LABEL[c]} ${totalWords(c)}`).join(' · ');

  // 档位覆盖表：每类 × 每档的词数，空档标红
  const covHead = BANDS.map((b) => `<th title="难度分 ${b.min} ~ ${b.max === 999 ? '∞' : b.max}">${b.label}</th>`).join('');
  const covRows = cats.map((c) => {
    const counts = bandStats(c);
    const cells = counts.map((n) => {
      const cls = n === 0 ? 'zero' : n <= 2 ? 'thin' : '';
      const tip = n === 0 ? '该档无词，会向邻近档借词' : `${n} 个词`;
      return `<td class="${cls}" title="${tip}">${n}</td>`;
    }).join('');
    return `<tr><td class="cat">${CATEGORY_LABEL[c]}</td>${cells}</tr>`;
  }).join('');
  const coverage = `<table class="cov"><thead><tr><th></th>${covHead}</tr></thead><tbody>${covRows}</tbody></table>
    <p class="dim cov-note">数字 = 该档可用词数。<span class="cov-zero">红色 0</span> 表示该档没有词，打到这里会向邻近档借词，价值曲线会稍微变形。</p>`;

  const listHtml = sets.length === 0
    ? '<p class="dim">还没有自定义词库。在下面新建一个，或者从别处导入。</p>'
    : `<div class="words-list">${sets.map((s) => `
        <div class="word-row">
          <div class="wr-main">
            <b>${s.name}</b>
            <span class="wr-meta">${s.bind === 'all' ? '全部动作' : CATEGORY_LABEL[s.bind as WordCategory]} · ${s.words.length} 词 · ${s.enabled ? '启用中' : '已停用'}</span>
          </div>
          <div class="wr-btns">
            <button class="btn tiny ${s.enabled ? '' : 'ghost'}" data-toggle="${s.id}">${s.enabled ? '停用' : '启用'}</button>
            <button class="btn tiny ghost" data-edit="${s.id}">编辑</button>
            <button class="btn tiny ghost" data-del="${s.id}">删除</button>
          </div>
        </div>`).join('')}</div>`;

  const form = editingSet
    ? `<div class="words-form">
        <div class="wf-row">
          <input id="ws-name" class="inp" maxlength="20" placeholder="词库名称" value="${editingSet.name.replace(/"/g, '&quot;')}">
          <select id="ws-bind" class="inp">${catOptions(editingSet.bind)}</select>
        </div>
        <textarea id="ws-text" class="inp ta" rows="5" placeholder="每行一个：abandon｜放弃&#10;含空格的命令必须用全角 ｜ 分隔：chmod 755 file｜改权限&#10;也支持纯单词列表：abandon absorb abstract">${editingSet.words.map((w) => escapeTextarea(formatEntry(w))).join('\n')}</textarea>
        <div id="ws-preview" class="ws-preview dim"></div>
        <div class="wf-row right">
          <button class="btn tiny ghost" id="ws-cancel">取消</button>
          <button class="btn tiny green" id="ws-save">保存</button>
        </div>
      </div>`
    : `<div class="wf-row"><button class="btn small" id="ws-new">＋ 新建词库</button></div>`;

  const ls = learnStats();
  const learnRow = `
    <div class="learn-bar">
      <div class="lb-item"><span class="lb-k">已学</span><b>${ls.seen}</b></div>
      <div class="lb-item"><span class="lb-k">已掌握</span><b class="ok">${ls.mastered}</b></div>
      <div class="lb-item"><span class="lb-k">今日新词</span><b>${ls.todayNew}<span class="lb-sub">/${ls.quota}</span></b></div>
    </div>
    <p class="dim cov-note">
      「掌握」= 在 <b>3 个不同天</b>各打对这个词。<b>同一天重复打只算一次</b>——
      所以一天连刷没用，得隔天再遇见几次才记得住。
      学过的词会被优先复习；每天最多引入 ${ls.quota} 个新词，睡一觉重置。
    </p>`;

  const cet4Row = `
    <div class="builtin-set ${isCet4Enabled() ? 'on' : ''}">
      <div class="bs-main">
        <b>📘 四级词汇</b>
        <span class="bs-meta">内置 ${cet4Count()} 词 · 带中文释义 · ${isCet4Enabled() ? '默认启用' : '已停用'}</span>
      </div>
      <button class="btn tiny ${isCet4Enabled() ? '' : 'ghost'}" id="cet4-toggle">${isCet4Enabled() ? '停用' : '启用'}</button>
    </div>
    <p class="dim cov-note">四级词汇作为补充混入（约 2 成），动作主题词仍占主导（耕作/砍树/挖矿/钓鱼各用各的词）；停用后只出主题词。自定义词库优先级最高。</p>`;

  UI.showModal(
    '词库',
    `${wordsTabs()}
     <p class="dim">
       打什么词，与做什么事是分开的：每个动作只决定「要一个多难的词」。
       价值越高、词越难。难度不只看长度——重复字符、左右手交替都算在内。
     </p>
     <p class="dim">当前可用词数：${stats}</p>
     ${learnRow}
     ${cet4Row}
     ${coverage}
     ${listHtml}
     <h3>${editingSet ? '编辑 / 新建' : '新建'}</h3>
     ${form}
     <h3>导入 / 导出</h3>
     <textarea id="ws-io" class="inp ta" rows="3" placeholder="导出后这里会出现 JSON；也可以粘贴 JSON，或者直接粘贴词条（含空格的命令用全角 ｜ 分隔）再点导入。"></textarea>
     <div class="wf-row right">
       <button class="btn tiny ghost" id="ws-export">导出全部</button>
       <button class="btn tiny ghost" id="ws-import">导入</button>
     </div>`,
    [{ label: '关闭', cls: 'ghost', onClick: () => UI.hideModal() }],
    true
  );

  // 保存前的难度分布预览
  const previewEl = document.getElementById('ws-preview');
  const textEl = document.getElementById('ws-text') as HTMLTextAreaElement | null;
  const updatePreview = (): void => {
    if (!previewEl || !textEl) return;
    const words = normalizeEntries(textEl.value);
    if (words.length === 0) {
      previewEl.textContent = '输入单词后，这里会显示难度分布';
      return;
    }
    const dist = distribution(words);
    const parts = BANDS.map((b, i) => dist[i] > 0 ? `${b.label}×${dist[i]}` : null).filter(Boolean);
    previewEl.textContent = `识别 ${words.length} 词 · ${parts.join(' ')}`;
  };
  textEl?.addEventListener('input', updatePreview);
  updatePreview();

  document.getElementById('ws-new')?.addEventListener('click', () => {
    editingSet = { id: uid(), name: '', bind: 'all', words: [], enabled: true };
    renderWords();
  });

  document.getElementById('cet4-toggle')?.addEventListener('click', () => {
    setCet4Enabled(!isCet4Enabled());
    renderWords();
  });

  document.querySelectorAll<HTMLElement>('[data-edit]').forEach((el) => {
    el.addEventListener('click', () => {
      const s = getCustomSets().find((x) => x.id === el.dataset.edit);
      if (s) {
        editingSet = { ...s, words: [...s.words] };
        renderWords();
      }
    });
  });

  document.querySelectorAll<HTMLElement>('[data-del]').forEach((el) => {
    el.addEventListener('click', () => {
      removeCustom(el.dataset.del as string);
      if (editingSet && editingSet.id === el.dataset.del) editingSet = null;
      UI.toast('已删除');
      renderWords();
    });
  });

  document.querySelectorAll<HTMLElement>('[data-toggle]').forEach((el) => {
    el.addEventListener('click', () => {
      toggleCustom(el.dataset.toggle as string);
      renderWords();
    });
  });

  document.getElementById('ws-save')?.addEventListener('click', () => {
    if (!editingSet) return;
    const nameEl = document.getElementById('ws-name') as HTMLInputElement | null;
    const bindEl = document.getElementById('ws-bind') as HTMLSelectElement | null;
    const textEl = document.getElementById('ws-text') as HTMLTextAreaElement | null;
    const name = (nameEl?.value ?? '').trim() || '未命名词库';
    const words = normalizeEntries(textEl?.value ?? '');
    if (words.length === 0) {
      UI.toast('没有识别到有效的英文单词', 'bad');
      return;
    }
    upsertCustom({
      id: editingSet.id,
      name,
      bind: (bindEl?.value ?? 'all') as CustomSet['bind'],
      words,
      enabled: true
    });
    editingSet = null;
    UI.toast(`保存 ${name}（${words.length} 词）`, 'good');
    renderWords();
  });

  document.getElementById('ws-cancel')?.addEventListener('click', () => {
    editingSet = null;
    renderWords();
  });

  document.getElementById('ws-export')?.addEventListener('click', () => {
    const io = document.getElementById('ws-io') as HTMLTextAreaElement | null;
    if (!io) return;
    io.value = JSON.stringify(getCustomSets(), null, 2);
    UI.toast('已导出到文本框，选中复制即可');
  });

  document.getElementById('ws-import')?.addEventListener('click', () => {
    const io = document.getElementById('ws-io') as HTMLTextAreaElement | null;
    if (!io) return;
    const raw = io.value.trim();
    if (!raw) return;

    let imported = 0;
    try {
      const data = JSON.parse(raw) as CustomSet | CustomSet[];
      const arr = Array.isArray(data) ? data : [data];
      for (const s of arr) {
        if (!s || !Array.isArray(s.words)) continue;
        // 兼容两种导入格式：字符串数组 / 带释义的条目数组
        const text = s.words
          .map((w: unknown) => {
            if (typeof w === 'string') return w;
            if (w && typeof w === 'object') {
              const o = w as { en?: string; zh?: string };
              // 用 ｜ 拼接：含空格的命令行如果是空格拼接，会被 normalizeEntries 拆碎
              return formatEntry({ en: o.en ?? '', zh: o.zh ?? '' });
            }
            return '';
          })
          .filter(Boolean)
          .join('\n');
        const entries = normalizeEntries(text);
        if (entries.length === 0) continue;
        upsertCustom({
          id: uid(),
          name: s.name || '导入的词库',
          bind: s.bind ?? 'all',
          words: entries,
          enabled: true
        });
        imported++;
      }
    } catch {
      const words = normalizeEntries(raw);
      if (words.length > 0) {
        upsertCustom({ id: uid(), name: '导入的词库', bind: 'all', words, enabled: true });
        imported = 1;
      }
    }

    if (imported > 0) {
      UI.toast(`导入 ${imported} 个词库`, 'good');
      renderWords();
    } else {
      UI.toast('没能解析出词库', 'bad');
    }
  });

  bindWordTabs();
}

/** 中文句子库界面（与英文词库同构，但不接学习统计） */
function renderChineseWords(): void {
  const sets = getChineseSets();
  const cats = CHINESE_CATS;

  // 覆盖表：8 类 × 3 档
  const covHead = CHINESE_BANDS.map((b) => `<th>${b.label}</th>`).join('');
  const covRows = cats.map((c) => {
    const counts = chineseBandStats(c);
    const cells = counts.map((n) => {
      const cls = n === 0 ? 'zero' : n <= 2 ? 'thin' : '';
      return `<td class="${cls}" title="${n} 句">${n}</td>`;
    }).join('');
    return `<tr><td class="cat">${CHINESE_CAT_LABEL[c]}</td>${cells}</tr>`;
  }).join('');
  const coverage = `<table class="cov"><thead><tr><th></th>${covHead}</tr></thead><tbody>${covRows}</tbody></table>
    <p class="dim cov-note">数字 = 该档可用句数。红色 0 会向邻近档借句。内置句子按场景分 8 类 × 3 档。</p>`;

  const listHtml = sets.length === 0
    ? '<p class="dim">还没有自定义中文词库。每行一句，可附提示，例如「春天来了该播种了 春天播种」。</p>'
    : `<div class="words-list">${sets.map((s) => `
        <div class="word-row">
          <div class="wr-main">
            <b>${s.name}</b>
            <span class="wr-meta">${s.bind === 'all' ? '全部场景' : CHINESE_CAT_LABEL[s.bind as ChineseCat]} · ${s.sentences.length} 句 · ${s.enabled ? '启用中' : '已停用'}</span>
          </div>
          <div class="wr-btns">
            <button class="btn tiny ${s.enabled ? '' : 'ghost'}" data-ctoggle="${s.id}">${s.enabled ? '停用' : '启用'}</button>
            <button class="btn tiny ghost" data-cedit="${s.id}">编辑</button>
            <button class="btn tiny ghost" data-cdel="${s.id}">删除</button>
          </div>
        </div>`).join('')}</div>`;

  const form = editingChinese
    ? `<div class="words-form">
        <div class="wf-row">
          <input id="cs-name" class="inp" maxlength="20" placeholder="词库名称" value="${editingChinese.name.replace(/"/g, '&quot;')}">
          <select id="cs-bind" class="inp">${chineseCatOptions(editingChinese.bind)}</select>
        </div>
        <textarea id="cs-text" class="inp ta" rows="5" placeholder="每行一句：春天来了该播种了 春天播种&#10;也可以只写句子，提示会自动取句子本身">${editingChinese.sentences.map((s) => s.hint && s.hint !== s.text ? `${s.text} ${s.hint}` : s.text).join('\n')}</textarea>
        <div id="cs-preview" class="ws-preview dim"></div>
        <div class="wf-row right">
          <button class="btn tiny ghost" id="cs-cancel">取消</button>
          <button class="btn tiny green" id="cs-save">保存</button>
        </div>
      </div>`
    : `<div class="wf-row"><button class="btn small" id="cs-new">＋ 新建中文词库</button></div>`;

  UI.showModal(
    '词库 · 中文句子',
    `${wordsTabs()}
     <p class="dim">中文模式：看汉字、用<b>中文输入法</b>打出整句。按字数分短/中/长 3 档，
       价值越高句子越长。自定义句子优先级最高；不支持标点（IME 体验差）。</p>
     ${coverage}
     ${listHtml}
     <h3>${editingChinese ? '编辑 / 新建' : '新建'}</h3>
     ${form}
     <h3>导入 / 导出</h3>
     <textarea id="cs-io" class="inp ta" rows="3" placeholder="导出后这里会出现 JSON；也可粘贴 JSON 或直接粘贴句子。"></textarea>
     <div class="wf-row right">
       <button class="btn tiny ghost" id="cs-export">导出全部</button>
       <button class="btn tiny ghost" id="cs-import">导入</button>
     </div>`,
    [{ label: '关闭', cls: 'ghost', onClick: () => UI.hideModal() }],
    true
  );

  // 保存前预览档位分布
  const previewEl = document.getElementById('cs-preview');
  const textEl = document.getElementById('cs-text') as HTMLTextAreaElement | null;
  const updatePreview = (): void => {
    if (!previewEl || !textEl) return;
    const sentences = normalizeChineseSentences(textEl.value.split('\n'));
    if (!sentences.length) { previewEl.textContent = '输入句子后这里显示档位分布'; return; }
    const dist = chineseDistribution(sentences);
    previewEl.textContent = `识别 ${sentences.length} 句 · ${CHINESE_BANDS.map((b, i) => dist[i] ? `${b.label}×${dist[i]}` : null).filter(Boolean).join(' ')}`;
  };
  textEl?.addEventListener('input', updatePreview);
  updatePreview();

  document.getElementById('cs-new')?.addEventListener('click', () => {
    editingChinese = { id: uid(), name: '', bind: 'all', sentences: [], enabled: true };
    renderWords();
  });
  document.getElementById('cs-cancel')?.addEventListener('click', () => {
    editingChinese = null; renderWords();
  });
  document.getElementById('cs-save')?.addEventListener('click', () => {
    if (!editingChinese) return;
    const name = (document.getElementById('cs-name') as HTMLInputElement | null)?.value.trim() || '未名词库';
    const bind = (document.getElementById('cs-bind') as HTMLSelectElement | null)?.value ?? 'all';
    const sentences = normalizeChineseSentences((textEl?.value ?? '').split('\n'));
    if (!sentences.length) { UI.toast('没有识别到有效句子（至少 2 个汉字）', 'bad'); return; }
    upsertChinese({
      id: editingChinese.id, name, bind: bind as ChineseSet['bind'], sentences, enabled: true
    });
    editingChinese = null;
    UI.toast(`保存 ${name}（${sentences.length} 句）`, 'good');
    renderWords();
  });
  document.querySelectorAll<HTMLElement>('[data-cedit]').forEach((el) => {
    el.addEventListener('click', () => {
      const s = getChineseSets().find((x) => x.id === el.dataset.cedit);
      if (s) { editingChinese = { ...s, sentences: [...s.sentences] }; renderWords(); }
    });
  });
  document.querySelectorAll<HTMLElement>('[data-cdel]').forEach((el) => {
    el.addEventListener('click', () => {
      removeChinese(el.dataset.cdel as string);
      if (editingChinese?.id === el.dataset.cdel) editingChinese = null;
      UI.toast('已删除'); renderWords();
    });
  });
  document.querySelectorAll<HTMLElement>('[data-ctoggle]').forEach((el) => {
    el.addEventListener('click', () => { toggleChinese(el.dataset.ctoggle as string); renderWords(); });
  });
  document.getElementById('cs-export')?.addEventListener('click', () => {
    const io = document.getElementById('cs-io') as HTMLTextAreaElement | null;
    if (io) { io.value = JSON.stringify(getChineseSets(), null, 2); UI.toast('已导出，选中复制即可'); }
  });
  document.getElementById('cs-import')?.addEventListener('click', () => {
    const io = document.getElementById('cs-io') as HTMLTextAreaElement | null;
    if (!io || !io.value.trim()) return;
    const raw = io.value.trim();
    let imported = 0;
    try {
      const data = JSON.parse(raw) as ChineseSet | ChineseSet[];
      for (const s of (Array.isArray(data) ? data : [data])) {
        const sentences = normalizeChineseSentences(s.sentences ?? []);
        if (!sentences.length) continue;
        upsertChinese({
          id: uid(), name: s.name || '导入的中文词库',
          bind: s.bind ?? 'all', sentences, enabled: true
        });
        imported++;
      }
    } catch {
      const sentences = normalizeChineseSentences(raw.split('\n'));
      if (sentences.length) {
        upsertChinese({ id: uid(), name: '导入的中文词库', bind: 'all', sentences, enabled: true });
        imported = 1;
      }
    }
    if (imported) { UI.toast(`导入 ${imported} 个中文词库`, 'good'); renderWords(); }
    else UI.toast('没能解析出中文词库', 'bad');
  });

  bindWordTabs();
}

/** 绑定词库 tab（两个渲染函数都会调用） */
function bindWordTabs(): void {
  document.getElementById('wtab-en')?.addEventListener('click', () => {
    if (wordsTab === 'en') return;
    wordsTab = 'en'; editingChinese = null; renderWords();
  });
  document.getElementById('wtab-zh')?.addEventListener('click', () => {
    if (wordsTab === 'zh') return;
    wordsTab = 'zh'; editingSet = null; renderWords();
  });
}

/* ---------------- 房屋 ---------------- */

function openDex(): void {
  const items = CROP_ORDER.map((id) => {
    const c = CROPS[id];
    const isFlower = c.kind === 'flower';
    const tail = isFlower
      ? `${c.days}天开花 · 送人好感高`
      : `${c.days}天 · ${c.price}G`;
    return `<div class="dex-item${isFlower ? ' flower' : ''}"><span class="em">${c.emoji}</span>
      <span class="info"><b>${cropName(id)}</b> <span class="en">${c.en}</span><br>
      ${tail} · ${SEASON_ICON[c.season]}${seasonLabel(c.season)}</span></div>`;
  }).join('');
  const toolsHtml = (Object.keys(TOOLS) as ToolId[]).map((id) => {
    const t = TOOLS[id];
    return `<div class="dex-item"><span class="em">${t.icon}</span>
      <span class="info"><b>${t.name}</b><br>${t.actionLabel} · 打 <span class="en">${t.flavor}</span></span></div>`;
  }).join('');
  const animalsHtml = ANIMAL_ORDER.map((kind) => {
    const a = ANIMAL_DEFS[kind];
    return `<div class="dex-item"><span class="em">${a.icon}</span>
      <span class="info"><b>${a.name}</b><br>产${a.productName} · ${a.price}G 购入</span></div>`;
  }).join('');
  UI.showModal(
    '农场图鉴',
    `<h3>作物</h3><div class="dex-grid">${items}</div>
     <h3>工具</h3><div class="dex-grid">${toolsHtml}</div>
     <h3>动物</h3><div class="dex-grid">${animalsHtml}</div>`,
    [{ label: '返回', cls: 'ghost', onClick: () => UI.hideModal() }],
    true
  );
}

/* ---------------- 一天的结算 ---------------- */

function sleep(fainted = false): void {
  const reportDay = state.day;
  const harvested = state.todayHarvest;
  const earned = state.todayEarned;
  const oldSeason = seasonOfDay(reportDay);

  // 作物生长：当季 1 倍速，反季 2 倍慢（生长累积，跨夜保留进度）
  for (const plot of state.plots) {
    if (plot.crop) {
      if (plot.watered) {
        const def = CROPS[plot.crop];
        const mult = growthMultiplier(def, oldSeason);
        plot.growth = (plot.growth ?? 0) + 1 / mult;
        while (plot.growth >= 1 && plot.stage < def.days) {
          plot.stage++;
          plot.growth -= 1;
        }
        if (plot.stage >= def.days) plot.growth = 0;
      }
      plot.watered = false;
    }
  }

  // 动物结算：喂了 → 明天有产物；没喂 → 掉心情
  settleAnimalsOvernight(state);

  // 村民结算：重置每日聊天 / 送礼次数
  settleVillagersOvernight(state);

  state.day++;
  startLearnDay(state.day);
  // 每天刷新委托（过期的撤下，补足到 2~3 条）
  state.requests = rollRequests(state.requests ?? [], state.day);
  // 新的一天：昨天的台词作废，后台重新生成
  scheduleAiPrefetch();

  // 有遗物刚好到了解锁日？提示一下
  const newRelic = newlyUnlocked(state.day, state.relics ?? []);
  if (newRelic) {
    window.setTimeout(() => UI.toast(`${newRelic.icon} 旧木箱里好像多了件东西…`, 'good'), 900);
  }
  state.stats.daysPlayed++;
  state.time = CFG.DAY_START;
  state.stamina = CFG.STAMINA_MAX;

  const newSeason = seasonOfDay(state.day);
  const changedSeason = newSeason !== oldSeason;
  state.weather = rollWeather(newSeason);
  if (changedSeason) applySeason(newSeason);

  // 节点恢复
  for (const n of state.nodes) {
    if (n.hp <= 0 && n.regrowDay > 0 && state.day >= n.regrowDay) {
      n.hp = n.maxHp;
      n.regrowDay = 0;
    }
  }
  // 清掉已消失的杂草
  state.nodes = state.nodes.filter((n) => n.kind !== 'weed' || n.hp > 0);

  // 只有雨会自动浇灌；雪不会
  if (weatherWaters(state.weather)) {
    for (const plot of state.plots) if (plot.crop) plot.watered = true;
  }

  spawnWeeds(state, 5 + Math.floor(Math.random() * 4));
  syncBlockers(state);

  state.todayHarvest = 0;
  state.todayEarned = 0;
  state.todayCleared = 0;
  state.combo = 0;
  pending = null;
  currentLabel = '走近田地，按空格开始劳作';
  UI.resetTypingCache();
  UI.resetHotbarCache();

  save();
  Sound.play('day');

  const weatherNote = state.weather === 'rain'
    ? '<p class="dim">🌧️ 外面下起了雨，作物今晚会自动喝饱水。</p>'
    : state.weather === 'snow'
      ? '<p class="dim">🌨️ 明天飘雪。雪不会浇灌作物，记得手动浇水。</p>'
      : '<p class="dim">☀️ 明天是个晴天，记得给作物浇水。</p>';

  const seasonNote = changedSeason
    ? `<p class="season-note">${SEASON_ICON[newSeason]} <b>${seasonLabel(newSeason)} has arrived!</b>当季作物正常生长，反季的会慢一倍。</p>`
    : '';

  // 明天是节日 → 预告；今天是节日 → 小结
  const festNext = festivalTomorrow(reportDay);
  const festToday = festivalOfDay(reportDay);
  const festNote = festNext
    ? `<p class="season-note">${festNext.icon} 明天是 <b>${festNext.name}</b>！${festNext.intro}（${festNext.effect}）</p>`
    : festToday
      ? `<p class="dim">${festToday.icon} 今天的${festToday.name}过去了，明年再见。</p>`
      : '';

  UI.showModal(
    fainted ? `第 ${reportDay} 天 · 累倒了` : `第 ${reportDay} 天 · 晚安`,
    `${fainted ? '<p style="color:#c0392b;font-weight:700">你在田里睡着了，邻居把你送回了家。</p>' : ''}
     <div class="report-grid">
       <span class="k">今日收获</span><span class="v">${harvested} 件</span>
       <span class="k">今日收入</span><span class="v">${earned} G</span>
       <span class="k">持有金币</span><span class="v">${state.coins} G</span>
       <span class="k">连击纪录</span><span class="v">×${state.stats.maxCombo}</span>
     </div>
     ${festNote}${seasonNote}${weatherNote}`,
    [{ label: `开始第 ${state.day} 天`, cls: 'green', onClick: () => UI.hideModal() }]
  );
}

function faint(): void {
  const fee = Math.min(state.coins, Math.round(state.coins * CFG.FAINT_FEE_RATE));
  state.coins -= fee;
  state.stamina = 0;
  save();
  sleep(true);
  if (fee > 0) UI.toast(`医药费 -${fee} G`, 'bad');
}

/* ---------------- 玩家移动 ---------------- */

/* ---------------- 点击移动 ---------------- */

/** 某一格能不能站人（供寻路用） */
function walkableTile(tx: number, ty: number): boolean {
  return !isBlockedTile(tx, ty);
}

/** 点地图 → 自动走过去 */
function moveToPointer(clientX: number, clientY: number): void {
  const cv = UI.$<HTMLCanvasElement>('cv');
  const rect = cv.getBoundingClientRect();
  // 屏幕像素 → 画布逻辑像素 → 世界坐标
  const scaleX = VIEW_W / rect.width;
  const scaleY = VIEW_H / rect.height;
  const sx = (clientX - rect.left) * scaleX;
  const sy = (clientY - rect.top) * scaleY;
  const cam = getCamera();
  const wx = sx + cam.x;
  const wy = sy + cam.y;

  const tx = Math.floor(wx / TILE);
  const ty = Math.floor(wy / TILE);

  const fromX = Math.floor(state.player.x / TILE);
  const fromY = Math.floor((state.player.y - 6) / TILE);

  // 点到不可走的地方（水、墙、树）就走它旁边
  const dest = nearestWalkable(tx, ty, walkableTile, 4);
  if (!dest) return;

  const raw = findPath(fromX, fromY, dest.tx, dest.ty, walkableTile);
  if (!raw || raw.length === 0) return;

  state.player.path = simplifyPath(raw);
  // 点击处的反馈：让玩家看得见「走到那儿去」
  burst(dest.tx * TILE + TILE / 2, dest.ty * TILE + TILE / 2, '#9ad0ff', 8, 0.8);
}

/** 沿路径走一步；返回是否还在走 */
function stepAlongPath(dt: number): boolean {
  const p = state.player;
  const path = p.path;
  if (!path || path.length === 0) { p.path = null; return false; }

  const next = path[0];
  const gx = next.tx * TILE + TILE / 2;
  const gy = next.ty * TILE + TILE / 2;
  const dx = gx - p.x;
  const dy = gy - p.y;
  const dist = Math.hypot(dx, dy);

  if (dist < 3) {
    path.shift();
    if (path.length === 0) { p.path = null; p.moving = false; return false; }
    return true;
  }

  // 走路略慢于手动，让"自动"显得从容
  const speed = 150;
  const step = Math.min(dist, speed * dt);
  p.x += (dx / dist) * step;
  p.y += (dy / dist) * step;
  p.moving = true;
  p.walkT += dt;
  p.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
  return true;
}

function updatePlayer(dt: number): void {
  const p = state.player;
  if (session.active || UI.isModalOpen() || fishing.phase !== 'idle') {
    p.moving = false;
    return;
  }

  // 有自动路径时优先走路径；任何移动键都会打断它
  const anyMoveKey = keys.has('KeyA') || keys.has('KeyD') || keys.has('KeyW') || keys.has('KeyS')
    || keys.has('ArrowLeft') || keys.has('ArrowRight') || keys.has('ArrowUp') || keys.has('ArrowDown');
  if (anyMoveKey && p.path) { p.path = null; }

  if (!anyMoveKey && p.path && p.path.length > 0) {
    if (stepAlongPath(dt)) return;
  }

  let dx = 0;
  let dy = 0;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) dx -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) dy -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) dy += 1;

  if (dx === 0 && dy === 0) {
    p.moving = false;
    return;
  }

  if (dx !== 0 && dy !== 0) {
    const inv = 1 / Math.SQRT2;
    dx *= inv;
    dy *= inv;
  }

  const run = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const speed = run ? 250 : 168;

  const nx = p.x + dx * speed * dt;
  const ny = p.y + dy * speed * dt;

  if (canStand(nx, p.y)) p.x = nx;
  if (canStand(p.x, ny)) p.y = ny;

  p.moving = true;
  p.walkT += dt;

  if (Math.abs(dx) > Math.abs(dy)) p.dir = dx > 0 ? 'right' : 'left';
  else if (dy !== 0) p.dir = dy > 0 ? 'down' : 'up';

  // 走到场景出口格就自动切场景（不必再按交互键）——最符合直觉的走法
  if (!isIndoor(state.scene)) {
    const tx = Math.floor(p.x / TILE);
    const ty = Math.floor((p.y - 6) / TILE);
    const ed = exitDirAt(tx, ty);
    if (ed) {
      const target = exitTarget(ed);
      if (target) { enterWorldScene(target.to, target.spawn); return; }
    }
  }
}

/* ---------------- 快捷栏 ---------------- */

function selectSlot(i: number): void {
  if (i < 0 || i >= state.hotbar.length) return;
  const ref = state.hotbar[i];
  if (!ref) {
    state.equipSlot = i;
    UI.resetHotbarCache();
    return;
  }
  if (ref.type === 'seed' && Bag.countInBag(state.bag, ref.id) <= 0) {
    UI.toast('这个种子用完了', 'bad');
    state.hotbar[i] = null;
    UI.resetHotbarCache();
    return;
  }
  state.equipSlot = i;
  Sound.play('click');
  UI.resetHotbarCache();
}

function cycleSlot(dir: number): void {
  const n = state.hotbar.length;
  let i = state.equipSlot;
  for (let k = 1; k <= n; k++) {
    const next = (i + dir * k + n * 2) % n;
    if (state.hotbar[next]) {
      selectSlot(next);
      return;
    }
  }
}

/* ---------------- 主循环 ---------------- */

function frame(ts: number): void {
  const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
  lastTs = ts;

  if (running) {
    tickFishing(ts);
    if (session.active) session.update(ts);
    updatePlayer(dt);
    if (!session.active && !UI.isModalOpen() && fishing.phase === 'idle') {
      updateAnimals(state, dt);
      updateVillagers(state, dt);
    }
  }

  render(state, dt, ts);

  if (running) {
    UI.syncHud(state);
    if (fishing.phase === 'wait') {
      UI.syncFishing('wait', 1, currentLabel);
    } else if (fishing.phase === 'bite') {
      UI.syncFishing('bite', (fishing.biteEnd - ts) / fishing.window, currentLabel);
    } else {
      UI.syncTyping(session, currentLabel, state.combo);
    }
    UI.renderHotbar(state, selectSlot);
  }

  scheduleNextFrame();
}

/**
 * 帧调度：正常浏览器走 rAF；某些内嵌浏览器会完全冻结 rAF（实测 1 秒 0 帧），
 * 此时用 setTimeout 兜底，保证主循环与画面仍然推进。
 * 启动时探测一次，之后固定用同一条路径，避免双调度。
 */
/**
 * 帧调度：rAF 为主，同时用 setTimeout 兜底。
 * 关键：**每次都做兜底**，不锁定驱动方式——某些内嵌浏览器会时有时无地冻结 rAF，
 * 一旦锁成 raf 模式就会彻底停摆（实测踩过）。
 */
function scheduleNextFrame(): void {
  let fired = false;
  const run = (ts: number) => {
    if (fired) return;
    fired = true;
    frame(ts);
  };
  requestAnimationFrame(run);
  // 40ms 内没有帧就跑一次兜底（正常浏览器 rAF 约 16ms，先到先得）
  setTimeout(() => {
    if (fired) return;
    run(performance.now());
  }, 40);
}

/** 设置面板：打开时把收纳的按钮移进弹窗，关闭时移回隐藏容器（保留事件监听） */
function openSettingsPanel(): void {
  UI.showModal(
    '⚙️ 设置',
    `<p class="dim"><b>打字模式</b>：英文打单词 / 中文打句子（需用中文输入法），点下面绿色按钮切换。</p>
     <p class="dim">词库、存档、AI、玩法、语言、音效也都在下面。</p>
     <div class="settings-grid" id="settings-grid"></div>`,
    [{ label: '关闭', cls: 'ghost', onClick: () => { restoreSettingsTools(); UI.hideModal(); } }]
  );
  const grid = document.getElementById('settings-grid');
  const tools = document.getElementById('settings-tools');
  if (grid && tools) {
    // 把按钮节点搬进弹窗（事件监听跟着节点走，不会丢）
    while (tools.firstChild) grid.appendChild(tools.firstChild);
  }
}

/** 把设置工具按钮搬回隐藏容器（每次打开设置或点其中按钮前调用） */
function restoreSettingsTools(): void {
  const tools = document.getElementById('settings-tools');
  const grid = document.getElementById('settings-grid');
  if (!tools || !grid) return;
  while (grid.firstChild) tools.appendChild(grid.firstChild);
  tools.classList.add('hidden');
}

/** 更新模式切换按钮的显示文字 */
function updateModeButton(): void {
  const btn = document.getElementById('btn-mode');
  if (!btn) return;
  const zh = state.typingMode === 'zh';
  btn.textContent = zh
    ? t('🀄 中文 · 点切英文', '🀄 Chinese · click for EN')
    : t('🔤 英文 · 点切中文', '🔤 English · click for 中文');
  btn.title = zh ? t('当前：中文打字（点切英文）', 'Chinese typing (click for English)')
                 : t('当前：英文打字（点切中文）', 'English typing (click for Chinese)');
}

/** 中文模式开始时把焦点交给隐藏输入框，让输入法能工作 */
function focusImeIfNeeded(): void {
  if (state.typingMode !== 'zh' || !session.active) return;
  const ime = document.getElementById('ime-input') as HTMLInputElement | null;
  if (ime) { ime.value = ''; ime.focus(); }
}

/** 打字结束/超时后把焦点还给画面，恢复方向键控制 */
function blurIme(): void {
  const ime = document.getElementById('ime-input') as HTMLInputElement | null;
  if (ime && document.activeElement === ime) ime.blur();
}

/* ---------------- 输入 ---------------- */

function onKeyDown(e: KeyboardEvent): void {
  if (!running) return;

  if (UI.isModalOpen()) {
    if (e.code === 'Escape') { restoreSettingsTools(); UI.hideModal(); }
    return;
  }

  // 咬钩瞬间：任意提交键都能提竿
  if (fishing.phase === 'bite') {
    if (e.code === 'Space' || e.code === 'KeyE' || e.code === 'Enter') {
      e.preventDefault();
      onReelPress(performance.now());
    }
    return;
  }

  if (fishing.phase === 'wait') {
    if (e.code === 'Space') {
      e.preventDefault();
      UI.toast('还早呢，别急着提竿');
    } else if (e.code === 'Escape') {
      e.preventDefault();
      cancelFishing();
    }
    return;
  }

  if (session.active) {
    if (session.handleKey(e.key, performance.now())) e.preventDefault();
    return;
  }

  if (e.repeat) return;

  keys.add(e.code);

  switch (e.code) {
    case 'Space':
    case 'KeyE':
    case 'Enter':
      e.preventDefault();
      UI.hideHint();
      tryInteract();
      break;
    case 'Tab':
    case 'KeyB':
      e.preventDefault();
      openBag();
      break;
    case 'KeyQ':
      e.preventDefault();
      cycleSlot(-1);
      break;
    case 'KeyR':
      // B11：矿洞中用绳索一次回地面
      if (state.scene === 'mine') {
        e.preventDefault();
        useRope();
      }
      break;
    case 'ArrowUp':
    case 'ArrowDown':
    case 'ArrowLeft':
    case 'ArrowRight':
      e.preventDefault();
      break;
    default:
      if (e.code.startsWith('Digit')) {
        const n = Number(e.code.slice(5)) - 1;
        if (n >= 0 && n < 8) selectSlot(n);
      }
  }
}

function onKeyUp(e: KeyboardEvent): void {
  keys.delete(e.code);
}

/* ---------------- 启动 ---------------- */

/** 游戏内切换难度 */
function openDifficulty(): void {
  const cur = state.difficulty;
  const rows = DIFFICULTY_ORDER.map((id) => {
    const d = difficultyOf(id);
    const on = id === cur ? ' on' : '';
    return `<div class="diff-row${on}" data-diff="${id}">
      <span class="dr-ico">${d.icon}</span>
      <span class="dr-main"><b>${difficultyName(id)}</b><span class="dr-desc">${difficultyDesc(id)}</span></span>
      ${on ? '<span class="dr-check">✓</span>' : ''}
    </div>`;
  }).join('');

  UI.showModal(
    t('难度', 'Difficulty'),
    `<p class="dim">${t('难度只影响打字手感（时限、容错、词长、失误惩罚），不影响收益。下次打字生效。', 'Difficulty only changes typing feel (time limit, tolerance, word length, miss penalty). It never affects profit. Applies from your next word.')}</p>
     <div class="diff-list">${rows}</div>`,
    [{ label: '关闭', cls: 'ghost', onClick: () => UI.hideModal() }]
  );

  document.querySelectorAll<HTMLElement>('[data-diff]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.diff as DifficultyId;
      state.difficulty = id;
      chosenDifficulty = id;
      save();
      UI.hideModal();
      UI.toast(tr('难度切换为「{n}」', 'Difficulty set to {n}', { n: difficultyName(id) }), 'good');
      UI.syncHud(state);
    });
  });
}

function startGame(fresh: boolean): void {
  if (fresh) {
    state = newState();
    // 用标题页选的难度（newState 会重置成 normal）
    state.difficulty = chosenDifficulty;
  }
  chosenDifficulty = state.difficulty;
  // 初始化学习进度到当前日期（每日新词配额按天重置）
  startLearnDay(state.day);
  // 开局或读档时补一次委托
  if (!state.requests || state.requests.length === 0) {
    state.requests = rollRequests(state.requests ?? [], state.day);
  }
  restoreScene();
  running = true;
  save();   // 立刻落一次盘，避免刚开局时导存档拿不到数据
  scheduleAiPrefetch();
  UI.hideHint();
  document.getElementById('title-screen')?.classList.add('hidden');
  Sound.init();
  Sound.startBGM();
  UI.resetHotbarCache();
  UI.syncHud(state);
  UI.resetTypingCache();

  // 读档/开工时若正逢节日，补一条提示（睡前预告过的话这里只是重申）
  const fest = festivalOfDay(state.day);
  if (fest) window.setTimeout(() => UI.toast(`${fest.icon} 今天是${fest.name}：${fest.effect}`, 'good'), 300);

  // 今天有谁过生日，也提一句
  const bday = birthdayVillager(state.day);
  if (bday) {
    window.setTimeout(() => UI.toast(`🎂 今天是 ${bday.name} 的生日，送礼好感翻倍`, 'good'), fest ? 1400 : 300);
  }

  if (fresh) showIntro();
}

/** 按当前存档的场景重建地形与底图（读档 / 开工时） */
function restoreScene(): void {
  buildScene(state.scene);

  rebuildSceneBase();
  if (state.scene === 'farm') {
    syncBlockers(state);
  }
  applySeason(seasonOfDay(state.day));
}

function showIntro(): void {
  UI.showModal(
    '爷爷的信',
    `<p>“这片地荒了很多年。但土是好的，水是好的。”</p>
     <p style="background:#efe2c8;border-left:4px solid #b08b57;padding:10px 14px;border-radius:6px">
       <b>hoe</b> 开垦 · <b>water</b> 浇水 · <b>turnip</b> 播种 · <b>harvest</b> 收获</p>
     <p class="dim">
       走到田边面朝土地按 <b>空格</b>，用当前工具完成农活。<br>
       工具会自动切换；斧头、镐、镰刀要去订购箱买。<br>
       砍树挖石得来的木材石材，是升级工具的必需品。
     </p>`,
    [{ label: '开始干活', cls: 'green', onClick: () => UI.hideModal() }]
  );
}

function setupTitle(): void {
  const btnNew = UI.$('btn-new');
  const btnCont = UI.$('btn-continue');

  if (hasSave()) btnCont.classList.remove('hidden');

  // 标题页难度选择
  const pick = (id: DifficultyId): void => {
    chosenDifficulty = id;
    state.difficulty = id;
    UI.renderDiffPicker(id, pick);
  };
  UI.renderDiffPicker(state.difficulty, pick);

  // 顶栏难度徽章 → 游戏内切换
  UI.$('hud-diff').addEventListener('click', () => {
    if (!running) return;
    openDifficulty();
  });

  btnNew.addEventListener('click', () => startGame(true));
  btnCont.addEventListener('click', () => {
    if (!loadSave()) { startGame(true); return; }
    startGame(false);
    UI.toast('回到农场', 'good');
  });

  UI.$('btn-bag').addEventListener('click', () => {
    if (running && !UI.isModalOpen() && !session.active) openBag();
  });

  UI.$('btn-words').addEventListener('click', () => {
    if (!running) return;
    if (session.active || fishing.phase !== 'idle') return;
    openWords();
  });

  UI.$('btn-help').addEventListener('click', () => {
    if (!running) return;
    UI.showModal(
      '怎么玩',
      `<h3>操作</h3>
       <ul>
         <li><b>WASD / 方向键</b> 移动，<b>Shift</b> 跑</li>
         <li><b>空格 / E</b> 使用手持物</li>
         <li><b>1~8</b> 选快捷栏，<b>Q</b> 循环，<b>Tab</b> 背包</li>
       </ul>
       <h3>工具</h3>
       <ul>
         <li>锄头 开垦 · 水壶 浇水 · 斧头 砍树 · 镐 挖石 · 镰刀 割草 · 钓竿 钓鱼</li>
         <li>拿错工具时，只要快捷栏里有对的，会自动换上</li>
         <li>斧头连砍三下放倒一棵树，镐要两下敲碎岩石</li>
         <li>升级工具需要 木材 / 石材，所以要先去砍树挖石</li>
          <li><b>耐久</b>：每次用工具干活会磨损，耐久见底就坏了。订购箱里点「修」花金币修满</li>
         <li>钓鱼：抛竿 → 等浮标动 → 咬钩瞬间按空格 → 打一个词收线，反应越快星级越高</li>
       </ul>
       <h3>动物</h3>
       <ul>
         <li>订购箱买鸡 / 牛 / 羊，走到围栏里面朝动物按空格照料</li>
         <li>喂食 → 第二天才有蛋 / 奶；抚摸涨心情</li>
         <li>心情决定蛋 / 奶品质，饿着会掉心情</li>
          <li>羊不产蛋奶，而是攒羊毛：喂食让毛长，长满 100% 就能剪</li>
          <li>繁殖：两只同类都成年、心情 ≥70、当天都喂过，就能配种；几天后生一只幼崽</li>
          <li>幼崽要养 4 天才长大，长大前不产出；每种最多 6 只</li>
          <li>动物可以改名，面板里有个「改名」按钮</li>
         <li>挤奶和剪毛都是三连短词，跟着节奏一下下按</li>
       </ul>
       <h3>土地扩建</h3>
        <ul>
          <li>一开始只有 24 块耕地；订购箱「其他」里可以花钱开垦新地</li>
          <li>开垦后多种 12 块，产量上限直接抬高</li>
        </ul>
        <h3>四季</h3>
       <ul>
         <li>一年 32 天，每季 8 天：春 🌸 夏 ☀️ 秋 🍂 冬 ❄️</li>
         <li>每种作物有适宜季节，当季正常长，<b>反季慢一倍</b></li>
         <li>春种萝卜/土豆/草莓，夏种番茄/玉米，秋种卷心菜/南瓜，冬种菠菜</li>
         <li>春雨多、冬飘雪；雨自动浇灌，雪不会，冬天要手动浇水</li>
       </ul>
       <h3>节日</h3>
       <ul>
         <li>每季最后一天（第 8 / 16 / 24 / 32 天）是节日，只看当天有效</li>
         <li>🌱 播种祭：种子半价 &nbsp; 🎆 夏日祭：体力消耗减半</li>
         <li>🌾 丰收祭：出货 +50% &nbsp; ✨ 星霜祭：所有产出品质 +1 星</li>
         <li>睡前会预告明天的节日，节日当天 HUD 上有徽章</li>
       </ul>
       <h3>小镇</h3>
        <ul>
          <li>沿农场东边的路一直走就到小镇，有 4 位村民</li>
          <li>面朝村民按空格 → <b>聊天</b>：打出他们说的英文涨好感</li>
          <li><b>送礼</b>：送出去后听对方怎么说，就知道送得对不对；每人每天限聊一次、送一次</li>
          <li>好感用心形表示；掌柜好感够高时种子打折</li>
        </ul>
        <h3>进屋</h3>
         <ul>
           <li>走到门前按空格就能进屋：住宅、鸡舍、牛棚都能进去</li>
           <li>屋里有床（走到床边按空格睡觉）、书架（看图鉴）</li>
           <li>鸡舍 / 牛棚里能直接照料那里的动物</li>
           <li>屋里的门在下方，走到门口按空格出去</li>
         </ul>
         <h3>一天的循环</h3>
       <ul>
         <li>每做一次农活消耗体力并推进时间，22:00 后体力消耗翻倍</li>
         <li>回屋睡觉 → 浇过水的作物生长；杂草每天重新长出来</li>
         <li>体力耗尽或凌晨 2 点会累倒，扣医药费</li>
       </ul>
       <h3>打字技巧</h3>
       <ul>
         <li>打错不中断，但会断连击、掉品质</li>
         <li>超时才算失败，只消耗一半体力</li>
         <li>连击 5/10/20/40 回复体力</li>
         <li>收获是两词连打</li>
       </ul>`,
      [{ label: '知道了', cls: 'green', onClick: () => UI.hideModal() }]
    );
  });

  UI.$('btn-sound').addEventListener('click', () => {
    const on = Sound.toggle();
    UI.$('btn-sound').textContent = on ? '🔊' : '🔇';
  });
}

export function boot(): void {
  buildScene('farm');

  const cv = UI.$<HTMLCanvasElement>('cv');
  initRenderer(cv, window.devicePixelRatio || 1);

  state = newState();
  UI.bindModalMask();

  // AI 设置：只有桌面版才有意义，浏览器版点开是一段说明
  document.getElementById('btn-ai')?.addEventListener('click', () => openAiSettings());
  document.getElementById('btn-save')?.addEventListener('click', () => openSaveFilePanel());

  // 语言切换：切换后整页重载，最省事也最不容易出现「一半中文一半英文」
  document.getElementById('btn-lang')?.addEventListener('click', () => {
    setLang(getLang() === 'en' ? 'zh' : 'en');
    window.location.reload();
  });
  applyStaticI18n();

  // 标题上显示版本号：线上出问题时，问一句「标题显示多少」就能确认是不是最新构建
  const subEl = document.getElementById('title-sub');
  if (subEl) subEl.textContent = `TYPING FARM · v${VERSION}`;

  // 点击画面自动走过去（打字游戏里，移动不该占用打字的手）
  cv.addEventListener('click', (e) => {
    if (!running || session.active || UI.isModalOpen() || fishing.phase !== 'idle') return;
    moveToPointer(e.clientX, e.clientY);
  });
  setupTitle();

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => keys.clear());

  /* ---------- 中文打字模式：IME 输入链路 ---------- */
  const ime = document.getElementById('ime-input') as HTMLInputElement | null;
  if (ime) {
    // 输入法把候选上屏时，compositionend 给出最终汉字
    ime.addEventListener('compositionend', (e) => {
      const text = (e as CompositionEvent).data ?? '';
      if (text && session.active && session.mode === 'zh') {
        session.handleText(text, performance.now());
      }
      ime.value = '';
    });
    // 无 IME 的情况（直接粘贴/输入）：input 事件兜底
    ime.addEventListener('input', () => {
      const text = ime.value;
      if (text && session.active && session.mode === 'zh') {
        session.handleText(text, performance.now());
      }
      ime.value = '';
    });
  }

  // 设置按钮：展开收纳的顶栏功能
  document.getElementById('btn-settings')?.addEventListener('click', () => openSettingsPanel());
  // 点设置面板里的工具按钮后，延迟把节点搬回容器：
  // 用 setTimeout 是为了让按钮自己的 click handler 先跑完（同步移除目标会中断事件传播）
  document.addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    if (el.closest('#settings-grid')) setTimeout(restoreSettingsTools, 0);
  });

  // 模式切换按钮：英文单词 ↔ 中文句子
  document.getElementById('btn-mode')?.addEventListener('click', () => {
    if (session.active) return; // 打字中不切，避免半途换题
    state.typingMode = state.typingMode === 'zh' ? 'en' : 'zh';
    UI.toast(
      state.typingMode === 'zh'
        ? t('中文模式：看汉字，用输入法打句子', 'Chinese mode: type the sentence')
        : t('英文模式：打英文单词', 'English mode: type words'),
      'good'
    );
    updateModeButton();
    save();
  });
  updateModeButton();
  window.addEventListener('beforeunload', () => {
    // 导入存档后会把 running 置 false，避免这里把旧状态写回去
    if (running) save();
  });

  lastTs = performance.now();
  scheduleNextFrame();

  (window as unknown as Record<string, unknown>).__farm = {
    get state() { return state; },
    get pending() { return pending; },
    get fishing() { return fishing; },
    /** 调试：主循环是否在跑（false 时所有按键/交互都会被 onKeyDown / tryInteract 挡掉） */
    get running() { return running; },
    session,
    interact: tryInteract,
    save,
    newState,
    debugCamera,
    debugSampleBase,
    /** 调试：按钓位抽 N 次鱼，用于验证鱼池权重（不消耗体力） */
    debugPickFish(spot: string, n = 20) {
      const out: Record<string, number> = {};
      for (let i = 0; i < n; i++) {
        const f = pickFish(1, { season: seasonOfDay(state.day), spot: spot as never, hour: Math.floor(state.time / 60), weather: state.weather });
        out[f.id] = (out[f.id] ?? 0) + 1;
      }
      return out;
    },
    /** 调试：查看当前朝向格解析出来的动作（排查"按空格没反应"） */
    debugTarget() {
      const { tx, ty } = facingTile(state.player);
      return {
        scene: state.scene,
        player: { tx: Math.floor(state.player.x / TILE), ty: Math.floor((state.player.y - 6) / TILE), dir: state.player.dir },
        facing: { tx, ty },
        resolved: resolveTarget(state, tx, ty),
        running,
        modalOpen: UI.isModalOpen(),
        sessionActive: session.active,
        seedlings: state.seedlings ?? []
      };
    }
  };
}
