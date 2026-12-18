/* ============================================================
   typing.ts — 英文打字引擎
   ============================================================ */

import { CFG } from './config';
import { gameClock } from './clock';
import type { Word } from './types';

export interface TypingResult {
  perfect: boolean;
  errors: number;
  durationMs: number;
}

export interface TypingHandlers {
  onComplete: (r: TypingResult) => void;
  onFail: () => void;
  onKey: (ok: boolean) => void;
}

export type TypingMode = 'en' | 'zh';

/**
 * 英文模式允许输入的字符白名单：字母、数字、命令行/代码常用符号、空格。
 * 其余字符（中文、emoji、未列出的符号）忽略；中文模式走 handleText，不受影响。
 */
export const EN_ALLOWED: ReadonlySet<string> = new Set(
  'abcdefghijklmnopqrstuvwxyz0123456789@./_-:=+*#$(){}[]<>|~!?"\'\\ '
);

export class TypingSession {
  words: Word[] = [];
  index = 0;
  typed = '';
  errors = 0;
  tolerance = 0;
  active = false;
  /** 当前单词的失败闪烁 */
  shakeAt = 0;
  /** 打字模式：en=英文单词（原玩法），zh=看汉字打汉字（IME） */
  mode: TypingMode = 'en';

  private handlers: TypingHandlers;
  private limit = 0;
  private wordStart = 0;
  private totalStart = 0;

  constructor(handlers: TypingHandlers) {
    this.handlers = handlers;
  }

  start(
    words: Word[], tolerance: number, timeMult: number, now: number,
    mode: TypingMode = 'en'
  ): void {
    this.words = words;
    this.index = 0;
    this.typed = '';
    this.errors = 0;
    this.tolerance = tolerance;
    this.active = true;
    this.mode = mode;
    this.totalStart = now;
    this.beginWord(now, timeMult);
  }

  private timeMult = 1;

  private beginWord(now: number, mult?: number): void {
    if (mult != null) this.timeMult = mult;
    const w = this.words[this.index];
    const len = w.text.length;
    // 时限跟着难度分走：zzzz 这种重复词给更少时间，拗口词给更多
    const diff = w.diff ?? len;
    const ratio = Math.max(0.5, Math.min(1.6, diff / Math.max(1, len)));
    // 中文用 IME 输入，每字耗时远高于英文字符，给 2.2 倍每字时间
    const perChar = CFG.TIME_PER_CHAR * (this.mode === 'zh' ? 2.2 : 1);
    this.limit = (CFG.TIME_BASE + perChar * len * ratio) * this.timeMult;
    this.wordStart = now;
    this.typed = '';
  }

  get currentWord(): Word | null {
    return this.active ? this.words[this.index] ?? null : null;
  }

  get remaining(): number {
    const elapsed = gameClock.now() - this.wordStart;
    return Math.max(0, this.limit - elapsed);
  }

  get progress(): number {
    return this.limit <= 0 ? 0 : Math.max(0, Math.min(1, this.remaining / this.limit));
  }

  get chainDone(): number {
    return this.index;
  }

  get chainTotal(): number {
    return this.words.length;
  }

  /** 处理一次按键，返回是否消耗了该按键 */
  handleKey(key: string, now: number): boolean {
    if (!this.active) return false;
    // 中文模式：字母键是拼音输入过程，交给 composition/input 事件，不在这里处理
    if (this.mode === 'zh') return false;
    const word = this.currentWord;
    if (!word) return false;

    if (key.length !== 1) return false;
    // 忽略大小写：显示保留词库原样，比对统一转小写
    const ch = key.toLowerCase();
    if (!EN_ALLOWED.has(ch)) return false;

    const expected = word.text[this.typed.length]?.toLowerCase();
    if (expected == null) return false;

    if (ch === expected) {
      this.typed += ch;
      this.handlers.onKey(true);
      if (this.typed.length >= word.text.length) {
        this.index++;
        if (this.index >= this.words.length) {
          this.finish(now);
        } else {
          this.beginWord(now);
        }
      }
      return true;
    }

    // 打错
    this.errors++;
    this.shakeAt = now;
    this.handlers.onKey(false);
    return true;
  }

  /**
   * 中文模式：接收输入法提交的一段文本（compositionend/input），逐字比对。
   * 一次提交可能含多个字（如输入法一次上屏"今天"），循环处理；
   * 不支持的字（标点/多余字）计为错误并忽略。
   */
  handleText(text: string, now: number): boolean {
    if (!this.active || this.mode !== 'zh' || !text) return false;
    const word = this.currentWord;
    if (!word) return false;
    let consumed = false;
    for (const ch of Array.from(text)) {
      const expected = word.text[this.typed.length];
      if (expected == null) break;
      if (ch === expected) {
        this.typed += ch;
        this.handlers.onKey(true);
        consumed = true;
        if (this.typed.length >= word.text.length) {
          this.index++;
          if (this.index >= this.words.length) {
            this.finish(now);
            return consumed;
          }
          this.beginWord(now);
        }
      } else {
        this.errors++;
        this.shakeAt = now;
        this.handlers.onKey(false);
        consumed = true;
      }
    }
    return consumed;
  }

  private finish(now: number): void {
    this.active = false;
    this.handlers.onComplete({
      perfect: this.errors <= this.tolerance,
      errors: this.errors,
      durationMs: now - this.totalStart
    });
  }

  /** 每帧调用：检查超时 */
  update(now: number): void {
    if (!this.active) return;
    if (now - this.wordStart > this.limit) {
      this.active = false;
      this.handlers.onFail();
    }
  }

  cancel(): void {
    this.active = false;
  }
}
