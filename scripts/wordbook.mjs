/* ============================================================
   wordbook.mjs — 由 data/wordbook/*.txt 生成可导入的 JSON 与分布报告
   ------------------------------------------------------------
   源文件就是「游戏能直接解析」的格式：每行 `英文｜中文释义`。
   这样做的好处是同一份文件既能当人读清单，也能原样粘进「新建词库」。

   难度分与分档用 src/words.ts 里的真实实现算，不在这里重写一遍逻辑，
   否则词库界面显示的分档会和这里对不上。

   用法（先用 pnpm test 或 tsc 生成 .test-build）：
     node scripts/wordbook.mjs
   ============================================================ */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const compiled = join(ROOT, '.test-build', 'src', 'words.js');
if (!existsSync(compiled)) {
  console.error('[wordbook] 缺少 .test-build/src/words.js，先跑 node scripts/test.mjs');
  process.exit(1);
}
const { normalizeEntries, difficulty, BANDS } = require(compiled);

/** 文件 → 词库名，顺序即导入后的展示顺序 */
const MANIFEST = [
  ['1-java.txt', 'Java 语言与并发'],
  ['2-jvm.txt', 'JVM 与构建工具'],
  ['3-springboot.txt', 'Spring Boot 注解与配置'],
  ['4-mybatis.txt', 'MyBatis'],
  ['5-mybatisplus.txt', 'MyBatis-Plus'],
  ['6-linux.txt', 'Linux 命令']
];

const bandOf = (en) => {
  const s = difficulty(en);
  const i = BANDS.findIndex((b) => s >= b.min && s < b.max);
  return i < 0 ? BANDS.length - 1 : i;
};

const sets = [];
const totals = BANDS.map(() => 0);
const owner = new Map();
const dupes = [];
const stripped = [];

for (const [file, name] of MANIFEST) {
  const path = join(ROOT, 'data', 'wordbook', file);
  const raw = readFileSync(path, 'utf8');
  const entries = normalizeEntries(raw);

  // 守卫：白名单外的字符（如 , % & ;）会被静默剥掉，导致题库里的命令变成残句。
  // 逐行比对「源文件写的」与「实际入库的」，不一致就报出来。
  const parsed = new Map(entries.map((e) => [e.en.toLowerCase(), e.en]));
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const bar = line.indexOf('｜');
    const want = bar >= 0 ? line.slice(0, bar) : line.trim();
    const got = normalizeEntries(line)[0]?.en;
    if (got != null && got.toLowerCase() !== want.toLowerCase()) {
      stripped.push(`${name}：${want} → ${got}`);
    }
    void parsed;
  }
  for (const e of entries) {
    const key = e.en.toLowerCase();
    if (owner.has(key)) {
      dupes.push(`${e.en}（${owner.get(key)} / ${name}）`);
    } else {
      owner.set(key, name);
    }
  }
  const dist = BANDS.map(() => 0);
  for (const e of entries) {
    const i = bandOf(e.en);
    dist[i]++;
    totals[i]++;
  }
  sets.push({ id: file.replace(/\.txt$/, ''), name, bind: 'all', enabled: true, words: entries });
  console.log(`${name}：${entries.length} 词  ${dist.join(' / ')}`);
}

const sum = totals.reduce((a, b) => a + b, 0);
console.log('');
console.log(`合计 ${sum} 词`);
console.log(`分档 ${BANDS.map((b, i) => `${b.label} ${totals[i]}`).join(' · ')}`);
if (dupes.length > 0) {
  console.log(`\n重复条目 ${dupes.length} 个（后出现的会被同池抽取，建议去掉）：`);
  for (const d of dupes) console.log(`  ${d}`);
}
if (stripped.length > 0) {
  console.log(`\n含白名单外字符、已被剥字 ${stripped.length} 条（需改写）：`);
  for (const d of stripped) console.log(`  ${d}`);
}

const out = join(ROOT, 'data', 'dev-wordbook.json');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(sets, null, 2), 'utf8');
console.log(`\n已写出 ${out}`);

/* 硬门禁：以下三种情况会让玩法曲线变形，必须退出非零 */
const problems = [];
if (dupes.length > 0) problems.push(`${dupes.length} 条重复（同池抽取会偏置）`);
if (stripped.length > 0) problems.push(`${stripped.length} 条被白名单剥字`);
for (const [i, s] of sets.entries()) {
  const empty = BANDS.filter((_, bi) => s.words.every((e) => bandOf(e.en) !== bi));
  if (empty.length > 0) problems.push(`${s.name} 的「${empty.map((b) => b.label).join('/')}」档没有词`);
}

if (problems.length > 0) {
  console.error(`\n[wordbook] 检查未通过：\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log('[wordbook] 检查通过：无重复、无剥字、每库七档非空');

/** 简介：给 docs 报告用的分档明细，按「词｜难度分｜档位」排列 */
if (process.argv.includes('--table')) {
  const rows = [];
  for (const s of sets) {
    for (const e of s.words) {
      const d = difficulty(e.en);
      rows.push(`${s.name}\t${e.en}\t${d}\t${BANDS[bandOf(e.en)].label}`);
    }
  }
  writeFileSync(join(ROOT, 'data', 'dev-wordbook.tsv'), rows.join('\n') + '\n', 'utf8');
  console.log('已写出 data/dev-wordbook.tsv');
}
