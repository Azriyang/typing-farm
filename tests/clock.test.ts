import { test, eq, ok } from './harness';
import { PauseClock } from '../src/clock';

test('暂停时钟：暂停期间不前进，恢复后无缝继续', () => {
  const c = new PauseClock();
  eq(c.now(1000), 1000, '起步时间');
  c.pause(1000);
  eq(c.isPaused, true, 'pause 后应处于暂停');
  eq(c.now(5000), 1000, '暂停 4 秒后游戏时间不动');
  c.resume(5000);
  eq(c.isPaused, false, 'resume 后应恢复');
  eq(c.now(5000), 1000, '恢复瞬间时间接上，不跳');
  eq(c.now(6000), 2000, '暂停的 4 秒不计入游戏时间');
});

test('暂停时钟：重复 pause / resume 是幂等的', () => {
  const c = new PauseClock();
  c.pause(100);
  c.pause(500);
  eq(c.now(500), 100, '重复 pause 不应把冻结时间往后移');
  c.resume(900);
  c.resume(1200);
  eq(c.now(1200), 400, '重复 resume 不应重复扣减暂停段');
});

test('暂停时钟：第二次暂停仍只扣掉暂停时长', () => {
  const c = new PauseClock();
  c.pause(1000);
  c.resume(2000);        // 暂停 1 秒
  eq(c.now(3000), 2000, '第一次恢复后的时间');
  c.pause(3000);
  eq(c.now(10000), 2000, '第二次暂停期间冻结');
  c.resume(10000);       // 暂停 7 秒
  eq(c.now(12000), 4000, '两次暂停合计 8 秒，只计主动时间 4 秒');
  ok(c.now(12000) < 12000, '虚拟时间落后于真实时间');
});