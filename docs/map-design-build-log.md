# 施工日志（build-order.md 交付要求）

格式：批次 / 提交号 / 验收命令 / 实测值 / 与设计是否一致 / 备注

| 批次 | 提交号 | 验收命令 | 实测值 | 与设计是否一致 | 备注 |
| --- | --- | --- | --- | --- | --- |
| B1 | bca39f0 | `grep CFG.TOOLS src` + `tierInfo(3)` + `node scripts/test.mjs` | 无 CFG.TOOLS 引用；tierInfo(3)=1800/0.85/1.25；34/34 | 一致 | 删除 config.ts 中与 tools.ts 矛盾的死代码表；全项目走 tierInfo() |

