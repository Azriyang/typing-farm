# 施工日志（build-order.md 交付要求）

格式：批次 / 提交号 / 验收命令 / 实测值 / 与设计是否一致 / 备注

| 批次 | 提交号 | 验收命令 | 实测值 | 与设计是否一致 | 备注 |
| --- | --- | --- | --- | --- | --- |
| B1 | 0a04c92 | `grep CFG.TOOLS src` + `tierInfo(3)` + `node scripts/test.mjs` | 无 CFG.TOOLS 引用；tierInfo(3)=1800/0.85/1.25；34/34 | 一致 | 删除 config.ts 中与 tools.ts 矛盾的死代码表；全项目走 tierInfo() |
| B2 | 5cf2250 | `node scripts/test.mjs` + `tools.test.ts` | 39/39；multiTarget 四档 1/3/3/9；90格浇水 铜180/银162/金153/秘银144 | 一致（见备注） | 体力按格数保留1位小数，扩格不省体力；耐久按格扣。**银/金按 tier 倍率为 162/153，施工单只点了铜180与秘银144，两档为推算值** |
| B3（旧编号） | 3cc02b1 | `node scripts/test.mjs` + `farmland.test.ts` | 40/40；PLOT_COUNT=90、3块18/36/36、90格往返一致无重复、不压门、畜栏通道畅通 | 一致（坐标待复核） | 删买地入口/locked 分支；farmUnlocked 恒3；areaUnlocked 恒true；测试从硬编码99改为0..89全量。**施工单 v2 重排：此卡现为 B4，坐标按旧70×22图放置，须在 B3 拆图后于新 B4 重摆** |
| — | — | 编号变更（施工单 v2 / §0.1） | 旧B2(工具扩格)→新B7；旧B3(耕地)→新B4；旧B4(室内)→新B5；旧B5(冬季)→新B8；旧B6(作物)→新B9；旧B7(拆图)→新B3 | — | 施工单 2026-11-30 重排为"地图优先"；Phase1=B2/B3，Phase2=B4/B5/B6 |



| B2 | 113a060 | `node scripts/_compare_world.cjs`（逐格哈希对比） + `node scripts/test.mjs` | 9场景逐格哈希/可走数全部一致（ALL MATCH）；40/40 | 一致 | 纯重构：terrain 改每场景独立数组、idx/tileAt/isBlockedTile 读当前场景 w/h、dynamicBlocked 按场景隔离。当前 SCENE_SIZE 全为70×22，旧图行为不变 |


| B3 | （本轮工作区） | `node scripts/test.mjs` + 浏览器实测 `__farm.interact()` | 41/41；farm 733 / town 667 / forest 208 可走=可达、孤立 0；浏览器实测 farm(19,27)↓→town(19,29)、town(19,28)↓→farm(19,28)、town(19,1)↑→forest(11,17)、forest(11,16)↓→town(19,0) 四向切换落点正确 | 一致 | ASCII 地图（farm/town/forest）落地；渲染/相机/小地图改读 sceneSize；矿洞入口迁至山林 (13,1)(14,1)，农场不设；存档无需迁移（用户要求）：未知场景一律回农场 |
| B4 | （本轮工作区） | `node scripts/test.mjs` + `farmland.test.ts` | 41/41；PLOT_COUNT=90、3 块 18/36/36 坐标 (13,12)6×3 / (5,13)6×6 / (25,13)6×6，与 farm-40x30.txt 的 90 个 f 格逐格吻合，往返一致、不压门 | 一致 | 旧 70×22 坐标重摆到新农场；四扇农场门仍是 DOOR |

| B5 | （本轮工作区） | `node scripts/test.mjs` + `tests/rooms.test.ts` + 浏览器实测 | 43/43；12 间房 25×15 全部「可走=可达、死角 0」，门 (12,14)/落点 (12,13) 合法；浏览器实测 farm(19,6)↓→house(12,13)，相机 (0,0) 固定不跟随 | 一致 | 12 间室内（含新增 store/church/elder/house2-4）统一 25×15；相机室内锁定；新增房间连通测试 |

| B8+B9 | （本轮工作区） | `node scripts/test.mjs` + `tests/crops.test.ts` | 47/47；SEASON_LEN=28（112天/年）；15 作物 G/天 与 D13 表一致（洋葱实测 41.67，设计稿四舍五入写 41.2）；复收仅草莓+5/番茄+4/玉米+5、售价×0.6；canPlantAt 4季×2场景矩阵全过 | 一致 | 冬季露天禁播；5 种温室专属作物加 greenhouseOnly；商店标"温室专属"；委托有效期 5 天 |

| B13 | （本轮工作区） | `node scripts/test.mjs` + `tests/facilities.test.ts` + 浏览器实测 | 51/51；13 配方倍率全 ≥1.20（番茄意面 2040/1695=1.20）；合法 2×2 草地放置点实测 188/断图 16（设计稿 147/6 为另一口径，见备注）；浏览器实测工作台 (21,12) 存在、面朝它打开加工面板 | 不一致（见备注） | 放置数与设计稿 147/6 口径不同：本实现按"全草地 2×2 + BFS 连通"统计得 188/16，设计稿 147/6 未说明排除项。**按施工单铁律"对不上写不一致"，待设计侧确认口径**；功能本身（预检拒绝断图点）正确 |

| B6 | （本轮工作区） | `node scripts/test.mjs` + `tests/spots.test.ts` + 浏览器实测 | 52/52；18 个功能位（住宅6/杂货5/学校4/教堂3）站格可站、正前方是家具；浏览器实测进屋后面朝床触发打字框（session.active=true） | 一致 | 每日一次打卡（祈祷/上课）记在 spotUses；纯查看位（黑板/料理台/长椅/书架）不打字；其余功能位打一次词后派发产出 |
