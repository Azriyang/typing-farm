import { test, ok, eq } from './harness';
import { TypingSession, EN_ALLOWED } from '../src/typing';
import type { TypingResult } from '../src/typing';
import { normalizeEntries, difficulty, formatEntry, makeWords } from '../src/words';

function session() {
  let result: TypingResult | null = null;
  let failed = false;
  const s = new TypingSession({
    onComplete: (r) => { result = r; },
    onFail: () => { failed = true; },
    onKey: () => {}
  });
  return { s, getResult: () => result, failed: () => failed };
}

test('符号白名单：命令行符号都放行，非法字符拒绝', () => {
  for (const ch of '@./_-:=+*#$(){}[]<>|~!?"\'\\0123456789 ') {
    ok(EN_ALLOWED.has(ch), `放行 ${ch}`);
  }
  ok(!EN_ALLOWED.has('中'), '中文不放行');
  ok(!EN_ALLOWED.has('☃'), 'emoji 不放行');
});

test('大小写忽略：显示原样，输入小写算对', () => {
  const { s, getResult } = session();
  s.start([{ text: '@RestController', zh: '注解' }], 0, 1, 0, 'en');
  for (const ch of '@restcontroller') s.handleKey(ch, 100);
  ok(getResult() !== null, '小写输入完成原样大小写的词');
  eq((getResult() as TypingResult).errors, 0, '无误');
});

test('命令行逐字输入：chmod 755 file', () => {
  const { s, getResult } = session();
  s.start([{ text: 'chmod 755 file', zh: '改权限' }], 0, 1, 0, 'en');
  for (const ch of 'chmod 755 file') s.handleKey(ch, 100);
  ok(getResult() !== null, '命令行打完完成');
});

test('难度评分：数字与符号加分', () => {
  ok(difficulty('chmod 755') > difficulty('chmod'), '数字加分');
  ok(difficulty('ls -la') > difficulty('lsla'), '符号加分');
  ok(difficulty('@RestController') > difficulty('RestController'), '@ 加分');
});

test('词库解析：全角 ｜ 分隔含空格命令', () => {
  const a = normalizeEntries('chmod 755 file｜改权限');
  eq(a.length, 1, '一条');
  eq(a[0].en, 'chmod 755 file', '命令含空格完整保留');
  eq(a[0].zh, '改权限', '释义正确');
  const b = normalizeEntries('ls -la｜列出文件');
  eq(b[0].en, 'ls -la', '短命令含符号');
});

test('词库解析：保留原样大小写，旧格式兼容', () => {
  const a = normalizeEntries('@RestController｜Spring 注解');
  eq(a[0].en, '@RestController', '原样大小写');
  eq(a[0].zh, 'Spring 注解', '释义');
  const old = normalizeEntries('abandon 放弃');
  eq(old[0].en, 'abandon', '旧单词格式仍可用');
  eq(old[0].zh, '放弃', '旧释义仍可用');
});

test('词库解析：长度上限 128，长命令行可存', () => {
  const long = normalizeEntries('springbootapplication｜长标识符');
  eq(long.length, 1, '21 字符词可存');
  eq(long[0].en, 'springbootapplication', '完整保留');
  const cmd = normalizeEntries('tar -zcvf archive.tar.gz dir｜打包');
  eq(cmd.length, 1, '完整命令行可存');
  eq(cmd[0].en, 'tar -zcvf archive.tar.gz dir', '命令行不被截断');
  const tooLong = normalizeEntries('a'.repeat(129) + '｜超长');
  eq(tooLong.length, 0, '超过 128 被拒');
});

test('词库解析：emoji 过滤，去重按小写', () => {
  const a = normalizeEntries('bad☃｜非法');
  eq(a[0].en, 'bad', 'emoji 被过滤');
  const b = normalizeEntries('RestController｜一\nrestcontroller｜二');
  eq(b.length, 1, '大小写重复只留一个');
});

test('词库存取往返：编辑回显后再保存，命令不被拆碎', () => {
  // 词库界面的回显与 JSON 导入都走 formatEntry；用空格拼接会把
  // chmod 755 file 拆成 chmod + file（755 直接丢失），这里锁死这个回归。
  const first = normalizeEntries('chmod 755 file｜改权限');
  eq(first.length, 1, '首次解析一条');

  const back = normalizeEntries(first.map(formatEntry).join('\n'));
  eq(back.length, 1, '往返后仍是一条');
  eq(back[0].en, 'chmod 755 file', '命令含空格完整');
  eq(back[0].zh, '改权限', '释义完整');

  const angular = normalizeEntries('<select>｜查询语句');
  const again = normalizeEntries(angular.map(formatEntry).join('\n'));
  eq(again[0].en, '<select>', '尖括号词条往返不丢');
});

// 2026-12-03：收获/多词动作要求连打 n 个词。以前 makeWords 是独立随机抽取，
// 可能出现 ["blast","blast"] 这种连打同一个词。改为同组内去重。
test('makeWords：同一组内的词不重复', () => {
  for (const band of [0, 1, 2, 3]) {
    for (let round = 0; round < 30; round++) {
      const ws = makeWords('farm', band, '农活', 3).map((w) => w.text);
      eq(new Set(ws).size, ws.length, `band ${band} 第 ${round} 轮无重复：${ws.join('/')}`);
    }
  }
});
