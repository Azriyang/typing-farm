# 开发者英文词库（Java / Spring Boot / MyBatis / Linux）

状态：**已生成，待验收**。用户 2026-11-29 要求整理一套面向后端开发的英文词库，
覆盖 Java 词汇、Spring Boot 注解、MyBatis / MyBatis-Plus 的注解与 API、Linux 命令。

## 一、怎么用

三条路，任选：

1. **导入 JSON（一次六个库）**：游戏内 词库 → 英文 → 导入/导出 → 粘贴
   `data/dev-wordbook.json` → 导入。会得到 6 个独立词库，每个都可在列表里单独停用。
2. **只导入一个专题**：新建词库 → 把 `data/wordbook/6-linux.txt` 整个粘进文本框 → 保存。
   文件本身就是游戏格式（每行 `英文｜中文释义`），不用改。
3. **自己看/打印**：`data/wordbook/*.txt` 就是分类清单，
   `data/dev-wordbook.tsv` 是「词库 / 词条 / 难度分 / 档位」四列表，方便排序核对。

> 导入后**自定义词库优先级高于内置四级词汇**，所以启用即接管取词。
> 只开 Linux 那个库就是纯练命令；六个全开则合并成一个池子轮流抽。

## 二、六个词库与实测分档

难度分由 `src/words.ts` 的 `difficulty()` 现算（长度 + 同手连击 + 数字 ×0.2 + 符号 ×0.4），
不是手填的。下表左起为「入门 / 轻松 / 中等 / 进阶 / 困难 / 高手 / 极限」。

| 词库 | 词量 | 入门 | 轻松 | 中等 | 进阶 | 困难 | 高手 | 极限 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Java 语言与并发 | 142 | 5 | 10 | 10 | 20 | 16 | 19 | 62 |
| JVM 与构建工具 | 93 | 6 | 10 | 7 | 10 | 9 | 16 | 35 |
| Spring Boot 注解与配置 | 134 | 7 | 5 | 7 | 8 | 8 | 12 | 87 |
| MyBatis | 96 | 4 | 3 | 8 | 4 | 8 | 13 | 56 |
| MyBatis-Plus | 85 | 9 | 1 | 6 | 5 | 7 | 7 | 50 |
| Linux 命令 | 111 | 26 | 8 | 18 | 13 | 15 | 13 | 18 |
| **合计** | **661** | **57** | **37** | **56** | **60** | **63** | **80** | **308** |

覆盖情况：**每一档在每个词库里都非空**（MyBatis-Plus 的「轻松」只有 1 个，会显示黄色偏薄，
但不至于去邻档借词）。这一条是硬要求：某档为 0 时 `pickByProgress()` 会向邻近档借，
低价值的农活就会突然弹出长命令行，价值曲线会失真。

## 三、词条写法约定

| 约定 | 说明 |
| --- | --- |
| 分隔符 | 必须用全角 `｜`（U+FF5C），不用空格。`chmod 755 file｜改权限` 才能整条入库 |
| 大小写 | 保留原样（`@RestController`、`selectList`），输入时忽略大小写，打小写算对 |
| 长度 | 引擎上限 128 字符，本词库最长 67 字符（`@SpringBootApplication(exclude = ...)`） |
| 释义 | 控制在 12 字内，显示在题目下方一行 |

**白名单外字符**：`%` `&` `;` `,` `^` 和反引号打不出来（见 `src/typing.ts` 的 `EN_ALLOWED`）。
所以这些真实写法要改写或放弃：

- `date +%F` → 收 `date`
- `cmd1 && cmd2`、`2>&1` → 不收
- `chmod 755 a; ls` → 不收
- `queryWrapper.eq("status", 1)` → 改为不含逗号的 `wrappers.lambdaQuery(User.class)`

`scripts/wordbook.mjs` 带守卫：逐行比对「源文件写的」与「实际入库的」，
被白名单剥字会直接报错列出，防止命令悄悄变成残句（本轮就靠它抓到 4 条）。

## 四、顺带修的两个问题

### 4.1 `｜` 往返被拆碎（会毁词库）

词库编辑框回显和 JSON 导入原来都用空格拼 `${en} ${zh}`，再交给 `normalizeEntries` 解析。
含空格的命令会被当成「词 + 释义」切开：

```
normalizeEntries('chmod 755 file 改权限')
→ [{en:"chmod", zh:""}, {en:"file", zh:""}]     // 755 直接丢失
```

改法：新增 `formatEntry()`（`src/words.ts`），回显与导入统一输出 `en｜zh`；
`tests/engine.test.ts` 增加往返断言锁死。

### 4.2 长命令在打字卡上被裁掉

`.t-en` 原来是 `white-space: pre` 且卡片 `overflow: hidden`，30px 字号下超过约 18 字符
就会被裁掉——玩家看不到词，也就打不出来。改为 `pre-wrap` + `word-break`，
并按长度分三档缩字号（`long` / `longer` / `longest`，见 `src/ui.ts` 的 `syncTyping`）。

## 五、怎么重建

```bash
node scripts/test.mjs        # 先编译出 .test-build（词库脚本复用里面的 difficulty）
node scripts/wordbook.mjs    # 生成 data/dev-wordbook.json，并打印分档与告警
node scripts/wordbook.mjs --table   # 额外生成 data/dev-wordbook.tsv
```

源文件是 `data/wordbook/1-java.txt` ～ `6-linux.txt`，改词只改 txt，JSON 由脚本重新生成，
**不要手改 JSON**。

## 六、已知代价

- **极限档占 46.6%（308/661）**：注解带 `@`（每个符号 +0.4）且多数在 10 字符以上，
  天然落进 9 分以上的档。这一档只有价值 ≥650 的农活才抽到，所以前期见到的都是短词、
  后期才会上长命令。属预期，不是配比失误。
- **不练严格大小写**：打 `@restcontroller` 也算对，这是引擎既定口径（显示原样、输入忽略大小写）。
- **显示改动未做像素验收**：本会话没有浏览器工具，`long/longer/longest` 三档只是按
  「折行 + 缩字号」推的，需要本地刷一次确认长命令行确实完整可见、且没有挤掉计时条。
- **不含 SQL 语法本身**：`select ... from` 这类按用户所列范围未收，需要的话可以再加第 7 个库。
