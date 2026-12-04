/* ============================================================
   类型定义（v2：物品 / 工具 / 背包 / 资源节点）
   ============================================================ */

export type CropId =
  | 'turnip'
  | 'potato'
  | 'cabbage'
  | 'tomato'
  | 'corn'
  | 'pumpkin'
  | 'strawberry'
  | 'spinach'
  /* 新增 7 种：重点补冬夏两季 */
  | 'onion'
  | 'carrot'
  | 'radish'
  | 'pepper'
  | 'eggplant'
  | 'broccoli'
  | 'melon'
  /* 花卉：四季各一种 */
  | 'tulip'
  | 'lily'
  | 'daisy'
  | 'camellia'
  | 'wheat';   // B15：春播小麦，磨粉→面粉→面包/蛋糕

export type ToolId = 'hoe' | 'can' | 'axe' | 'pick' | 'sickle' | 'rod';

export type Dir = 'down' | 'up' | 'left' | 'right';
export type Weather = 'sunny' | 'rain' | 'snow';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
/** 场景：室外（farm/town/forest/pasture）/ 矿洞 / 14 间室内 */
export type SceneId = 'farm' | 'town' | 'forest' | 'pasture' | 'mill'
  | 'house' | 'coop' | 'barn' | 'mine' | 'tavern' | 'smith' | 'clinic' | 'school'
  | 'store' | 'church' | 'elder' | 'house2' | 'house3' | 'house4' | 'greenhouse';
export type FruitShape = 'round' | 'long' | 'berry' | 'gourd' | 'root' | 'leafy' | 'flower';

export interface CropDef {
  id: CropId;
  zh: string;
  en: string;
  days: number;
  price: number;
  seed: number;
  leaf: string;
  fruit: string;
  shape: FruitShape;
  emoji: string;
  /** 适宜季节；反季生长 ×2 慢 */
  season: Season;
  /**
   * 普通作物 or 花卉。
   * 花卉卖不了几个钱，但送礼好感加成更高——定位是社交筹码。
   */
  kind?: 'crop' | 'flower';
  /** B8：只能种在温室（冬季 5 种专属作物）；露天一律拒绝 */
  greenhouseOnly?: boolean;
  /** B9：复收天数（收获后不清作物，只重置生长）；单次产量 1、单价 ×0.6 */
  regrow?: number;
  /** B15：单次收获产量（默认 1；小麦为 2） */
  yield?: number;
}

export interface Word {
  text: string;
  zh: string;
  /** 打字难度分（长度 + 手感修正），用于时限计算 */
  diff?: number;
}

/* ---------------- 物品 ---------------- */

export type ItemKind = 'seed' | 'crop' | 'material' | 'tool' | 'fish' | 'product' | 'flower' | 'food';

export interface ItemDef {
  id: string;
  kind: ItemKind;
  name: string;
  icon: string;
  /** 单格堆叠上限 */
  max: number;
  /** 中文说明 */
  desc: string;
  /** 1 星基础售价（作物 / 鱼有，素材为 0） */
  price?: number;
}

export interface ItemStack {
  /** 物品定义 id，例如 seed.turnip / crop.corn / mat.wood */
  id: string;
  kind: ItemKind;
  qty: number;
  /** 仅作物：品质 1~5 */
  quality?: number;
  /** B9：复收产物，售价固定 ×0.6（不吃品质加成） */
  regrow?: boolean;
}

/* ---------------- B13：可放置加工设施 ---------------- */

export type FacilityKind = 'workbench' | 'cheeseVat' | 'spinningWheel' | 'furnace';

/** 一台 2×2 加工设施，槽位独立 */
export interface Facility {
  id: string;
  kind: FacilityKind;
  tx: number;
  ty: number;
  /** 当前加工任务（兼容旧 crafting 字段） */
  job?: CraftingJob | null;
}

/* ---------------- 工具栏 ---------------- */

export type HotbarRef =
  | { type: 'tool'; id: ToolId }
  | { type: 'seed'; id: string };

/* ---------------- 工具 ---------------- */

export interface ToolState {
  id: ToolId;
  owned: boolean;
  /** 1~4：铜 / 银 / 金 / 秘银 */
  tier: number;
  /** 剩余耐久；0 表示损坏，必须修理才能用 */
  durability: number;
}

/* ---------------- 资源节点 ---------------- */

export type NodeKind = 'tree' | 'sapling' | 'shrub' | 'stump' | 'rock' | 'weed' | 'oreCopper' | 'oreIron' | 'oreGem' | 'oreCrystal';

/** 四种木材来源（斧头砍）：灌木 / 小树 / 大树 / 树桩 */
export const WOOD_KINDS: NodeKind[] = ['shrub', 'sapling', 'tree', 'stump'];

export function isWoodKind(kind: NodeKind): boolean {
  return kind === 'shrub' || kind === 'sapling' || kind === 'tree' || kind === 'stump';
}

export interface ResNode {
  key: string;
  kind: NodeKind;
  tx: number;
  ty: number;
  hp: number;
  maxHp: number;
  /** 重新长好的日子；0 表示已消失（杂草） */
  regrowDay: number;
}

/* ---------------- 动物 ---------------- */

export type AnimalKind = 'chicken' | 'cow' | 'sheep';

export interface Animal {
  id: string;
  kind: AnimalKind;
  /** 玩家起的名字（可空） */
  name?: string;
  /** 心情 0~100，决定产物品质 */
  happiness: number;
  fedToday: boolean;
  pettedToday: boolean;
  /** D5：今天是否在草场放牧（当晚产出 +1、好感 +1） */
  grazed?: boolean;
  /** 蛋 / 奶是否可收 */
  productReady: boolean;
  /** 羊专用：羊毛生长度 0~100，满 100 可剪 */
  wool: number;
  /** 是否成年（幼崽 false，不产出也不能配种） */
  adult: boolean;
  /** 幼崽还要几天长大（成年后为 0） */
  growDays: number;
  /** 怀孕剩余天数（0 = 没怀孕） */
  pregnantDays: number;
  x: number;
  y: number;
  dir: Dir;
  moving: boolean;
  /** 游走计时与目标 */
  wanderT: number;
  tx: number;
  ty: number;
}

/* ---------------- 村民 ---------------- */

export interface DialoguePhrase {
  en: string;
  zh: string;
}

export interface Villager {
  id: string;
  /** 好感 0~100，每 20 点心 */
  friendship: number;
  talkedToday: boolean;
  giftedToday: boolean;
  x: number;
  y: number;
  dir: Dir;
  moving: boolean;
  wanderT: number;
  tx: number;
  ty: number;
  /** 此刻是否出门（按日程；深夜在家则 false） */
  active?: boolean;
  /** 正在做什么（"钓鱼""看店"…），用于头顶提示 */
  doing?: string;
  /** 到了目标点之后站定，偶尔环顾 */
  lookT?: number;
  /** 当前目标点标识；换了地方且距离很远时直接到场（视为从别处赶来） */
  spotKey?: string;
  /** 恋爱进度：看过几个事件 / 是否已告白 */
  romanceSeen?: number;
  romanceLover?: boolean;
  /** 寻路得到的路径点 */
  path?: Array<{ tx: number; ty: number }> | null;
}

/* ---------------- 地块 ---------------- */

export interface Plot {
  tilled: boolean;
  crop: CropId | null;
  stage: number;
  watered: boolean;
  quality: number;
  /** 当前阶段的生长累积 0~1；反季每晚 +0.5，当季 +1。旧存档缺省按 0 */
  growth?: number;
  /** B9：已收获次数（复收作物用，首收后为 1）；旧存档缺省 0 */
  harvests?: number;
}

export interface Player {
  x: number;
  y: number;
  dir: Dir;
  moving: boolean;
  walkT: number;
  /** 点击移动的路径点（tile 坐标）；空表示没有自动移动 */
  path?: Array<{ tx: number; ty: number }> | null;
}

export interface Request {
  id: string;
  giver: string;
  itemId: string;
  qty: number;
  reward: number;
  friendship: number;
  day: number;
  expireDay: number;
}

export interface Stats {
  harvested: number;
  sold: number;
  earned: number;
  actions: number;
  maxCombo: number;
  daysPlayed: number;
  chopped: number;
  mined: number;
  fishCaught: number;
  animalsTended: number;
  productsCollected: number;
  chats: number;
  gifts: number;
}

/** 加工中的任务（加工台一次只能做一样） */
export interface CraftingJob {
  recipeId: string;
  /** 品质：取原料品质的平均 */
  quality: number;
  /** 完成时刻（day * 1440 + time） */
  doneAt: number;
  /** 开始那天 */
  startDay: number;
}

export interface GameState {
  version: number;
  day: number;
  time: number;
  weather: Weather;
  stamina: number;
  coins: number;
  plots: Plot[];
  combo: number;
  player: Player;
  stats: Stats;
  todayHarvest: number;
  todayEarned: number;

  /* v2 新增 */
  bag: (ItemStack | null)[];
  bagSize: number;
  hotbar: (HotbarRef | null)[];
  equipSlot: number;
  tools: Record<ToolId, ToolState>;
  nodes: ResNode[];
  animals: Animal[];
  villagers: Villager[];
  /** 已解锁的耕地区域数（1 起） */
  farmUnlocked: number;
  /** 当前所在场景 */
  scene: SceneId;
  /** 全局难度 */
  difficulty: 'easy' | 'normal' | 'hard';
  /** 加工台当前在做的活；null 表示空闲（保留兼容读法，实际槽位在 facilities） */
  crafting?: CraftingJob | null;
  /** B13：可放置的 2×2 加工设施；旧档无此字段时赠送一台工作台 */
  facilities?: Facility[];
  /** B6：功能位当日使用记录（scene:tx,ty → 最后使用天数） */
  spotUses?: Record<string, number>;
  /** B11：矿洞每层最近结算日（层 → 天数），防止同日反复刷矿 */
  mineLoot?: Record<number, number>;
  /** 未做项：已解锁的竖井层（10/20）；单向向下 */
  shaftUnlocked?: number[];
  /** B14：温室 24 个种植位（独立于农场 90 格） */
  greenhousePlots?: Plot[];
  /** 未做项：温室建造进度（0=未开工，1..3=施工天数，4=完工） */
  greenhouseBuild?: number;
  /** 育苗台：种子 → 2 天 → 苗（最多 3 株，不占种植槽） */
  seedlings?: Array<{ seed: string; doneAt: number }>;
  /** 草场放牧区闸门是否打开（关着时 (7,9) 阻挡，防止动物跑出/玩家乱入） */
  pastureGateOpen?: boolean;
  /** 当前可接的委托 */
  requests?: Request[];
  /** 已经看过的爷爷遗物 id */
  relics?: string[];
  autoSwitch: boolean;
  /** 今日已割草数量（用于统计） */
  todayCleared: number;
  /** 打字模式：en=英文单词，zh=中文句子（IME）。缺省按 en 处理 */
  typingMode?: 'en' | 'zh';
}
