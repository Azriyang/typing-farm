/* ============================================================
   clock.ts — 可冻结的游戏时钟
   ------------------------------------------------------------
   `performance.now()` 是真实流逝的时间，窗口失去焦点时它并不会停。
   所有游戏计时（打字时限、钓鱼咬钩、帧间隔）都从这里的 now() 取，
   失焦暂停时时钟冻结，回来时从同一点继续，不会白白扣血或超时。
   ============================================================ */

export class PauseClock {
  private offset = 0;
  private frozen = 0;
  private paused = false;

  /** 当前“游戏时间”。raw 默认是 performance.now()；暂停时返回冻结值。 */
  now(raw: number = performance.now()): number {
    return this.paused ? this.frozen : raw - this.offset;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  /** 冻结时钟；重复调用无副作用。 */
  pause(raw: number = performance.now()): void {
    if (this.paused) return;
    this.frozen = this.now(raw);
    this.paused = true;
  }

  /** 解冻：把真实时间里的暂停段剪掉，游戏时间无缝接上。 */
  resume(raw: number = performance.now()): void {
    if (!this.paused) return;
    this.offset = raw - this.frozen;
    this.paused = false;
  }
}

/** 游戏全局唯一的时钟。测试里直接 new PauseClock() 用假时间。 */
export const gameClock = new PauseClock();