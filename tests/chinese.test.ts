import { test, ok, eq } from './harness';
import { TypingSession } from '../src/typing';
import type { TypingResult } from '../src/typing';

function makeSession(mode: 'en' | 'zh') {
  let result: TypingResult | null = null;
  let failed = false;
  const s = new TypingSession({
    onComplete: (r) => { result = r; },
    onFail: () => { failed = true; },
    onKey: () => {}
  });
  return { s, getResult: () => result, getFailed: () => failed, mode };
}

test('中文模式：逐字比对整句', () => {
  const { s, getResult } = makeSession('zh');
  s.start([{ text: '今天天气真好', zh: '问候' }], 0, 1, 0, 'zh');
  eq(s.mode, 'zh', '模式为中文');
  // 一次上屏两个字
  ok(s.handleText('今天', 100), '消费了输入');
  eq(s.typed, '今天', '已输入两字');
  s.handleText('天气', 200);
  s.handleText('真好', 300);
  ok(getResult() !== null, '整句打完触发完成');
  eq((getResult() as TypingResult).errors, 0, '无错字');
  ok(!s.active, '完成后不再活跃');
});

test('中文模式：错字计错但不中断', () => {
  const { s, getResult } = makeSession('zh');
  s.start([{ text: '春天来了', zh: '季节' }], 2, 1, 0, 'zh');
  s.handleText('错', 100);        // 错字
  eq(s.errors, 1, '错字被记录');
  s.handleText('春天来了', 200);  // 继续打对
  ok(getResult() !== null, '仍能完成');
  eq((getResult() as TypingResult).errors, 1, '保留 1 个错字');
});

test('中文模式：英文按键不算输入（拼音过程交给 IME）', () => {
  const { s } = makeSession('zh');
  s.start([{ text: '你好', zh: '问候' }], 0, 1, 0, 'zh');
  ok(!s.handleKey('n', 100), '中文模式不处理字母键');
  eq(s.typed, '', '字母键不改变输入');
  eq(s.errors, 0, '字母键不计错');
});

test('英文模式：行为保持原样', () => {
  const { s, getResult } = makeSession('en');
  s.start([{ text: 'farm', zh: '农场' }], 0, 1, 0, 'en');
  eq(s.mode, 'en', '模式为英文');
  for (const ch of 'farm') s.handleKey(ch, 100);
  ok(getResult() !== null, '英文单词打完完成');
  // 中文模式的方法在英文模式下不生效
  s.start([{ text: 'farm', zh: '农场' }], 0, 1, 0, 'en');
  ok(!s.handleText('农', 200), '英文模式不处理中文文本');
});

test('中文模式时限比英文长（IME 输入更慢）', () => {
  const en = makeSession('en');
  const zh = makeSession('zh');
  const words = [{ text: '春天来了该播种了', zh: '' }];
  en.s.start(words, 0, 1, 0, 'en');
  zh.s.start(words, 0, 1, 0, 'zh');
  ok(zh.s.remaining > en.s.remaining, '中文时限更长');
});

/* ---------------- 中文词库 ---------------- */

import {
  chineseDifficulty, chineseBandOf, chineseTierOf, chineseDistribution,
  normalizeChineseSentences, pickChinese, getChineseSets, upsertChinese,
  removeChinese, toggleChinese, CHINESE_CATS, CHINESE_CAT_LABEL
} from '../src/chinese';

test('中文难度评分：字数主导，易字减分', () => {
  const short = chineseDifficulty('春天来了');
  const long = chineseDifficulty('清晨的阳光照在刚翻好的泥土上');
  ok(long > short, '长句难度高于短句');
  const easy = chineseDifficulty('的一是在了');
  const hard = chineseDifficulty('曦光乍现磅礴');
  ok(hard > easy, '生僻字难度高于高频字');
  eq(chineseBandOf('春天来了'), 0, '4 字落在短句档');
  eq(chineseBandOf('清晨的阳光照在刚翻好的泥土上'), 2, '长句落在长句档');
  eq(chineseTierOf('春天来了'), 1, 'tier 是 1');
});

test('中文档位分布统计', () => {
  const dist = chineseDistribution(['春天来了', '我把菜地翻了一遍', '清晨的阳光照在刚翻好的泥土上']);
  eq(dist.length, 3, '3 个档位');
  ok(dist[0] > 0 && dist[1] > 0 && dist[2] > 0, '三档各有句子');
});

test('中文句子规范化：过滤标点、去重、自动分档', () => {
  const out = normalizeChineseSentences([
    '春天来了，该播种了！ 春天播种',   // 去标点
    '春天来了该播种了',                 // 重复（去标点后相同）
    'x',                                // 太短，过滤
    { text: '爷爷留下遗物藏着小镇的秘密', hint: '主线', cat: 'story', tier: 3 as const }
  ]);
  eq(out.length, 2, '去重与过滤后剩 2 句');
  ok(!/[，。！]/.test(out[0].text), '句子不含标点');
  eq(out[1].cat, 'story', '保留分类');
  eq(out[1].tier, 3, '保留档位');
});

test('中文分类扩展：8 类含 life/story', () => {
  eq(CHINESE_CATS.length, 8, '共 8 类');
  ok(CHINESE_CATS.includes('life') && CHINESE_CATS.includes('story'), '含生活/剧情');
  for (const c of CHINESE_CATS) ok(!!CHINESE_CAT_LABEL[c], `${c} 有中文标签`);
});

test('中文自定义词库 CRUD 与取词', () => {
  const before = getChineseSets().length;
  const set = {
    id: 'test-zh', name: '测试句库', bind: 'all' as const,
    sentences: normalizeChineseSentences(['我家门前有一条小河 家门口的河']),
    enabled: true
  };
  upsertChinese(set);
  eq(getChineseSets().length, before + 1, '新增词库');
  // 取词：自定义优先，应能取到这句
  const picked = pickChinese('farm', 1);
  ok(!!picked.text && picked.text.length >= 2, '取到有效句子');
  toggleChinese('test-zh');
  eq(getChineseSets().find((s) => s.id === 'test-zh')?.enabled, false, '可停用');
  removeChinese('test-zh');
  eq(getChineseSets().length, before, '删除后恢复');
});

test('洗牌袋一轮内不重复', () => {
  const seen = new Set<string>();
  // 内置 farm tier1 有 4 句，连续取 4 次应各不相同
  for (let i = 0; i < 4; i++) seen.add(pickChinese('farm', 1).text);
  eq(seen.size, 4, '一轮 4 次取到 4 句不同句子');
});
