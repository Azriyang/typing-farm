# 施工日志（build-order.md 交付要求）

格式：批次 / 提交号 / 验收命令 / 实测值 / 与设计是否一致 / 备注

| 批次 | 提交号 | 验收命令 | 实测值 | 与设计是否一致 | 备注 |
| --- | --- | --- | --- | --- | --- |
| B1 | 0a04c92 | `grep CFG.TOOLS src` + `tierInfo(3)` + `node scripts/test.mjs` | 无 CFG.TOOLS 引用；tierInfo(3)=1800/0.85/1.25；34/34 | 一致 | 删除 config.ts 中与 tools.ts 矛盾的死代码表；全项目走 tierInfo() |
| B2 | f65da21 | `node scripts/test.mjs` + `tools.test.ts` | 39/39；multiTarget 四档 1/3/3/9；90格浇水 铜180/银162/金153/秘银144 | 一致（见备注） | 体力按格数保留1位小数，扩格不省体力；耐久按格扣。**银/金按 tier 倍率为 162/153，施工单只点了铜180与秘银144，两档为推算值** |


