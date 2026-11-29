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
