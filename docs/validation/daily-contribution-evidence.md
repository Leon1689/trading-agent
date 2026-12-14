# 每日简报收益贡献与来源核对验收记录

## S233 每日简报收益贡献与来源核对

2026-12-13 按 F11 复核授权账户、固定快照、日程、日收益、相关事件和待办。沿用单账户只读简报、每天指定时区及时间、固定间隔、手动生成、重启合并漏跑和暂停。保存或回读要核对账户，回读再次要求券商、持仓及市场范围。本人补充材料另需资料范围，编辑后重新授权。通知不含持仓和损益明细。用户没有授予真实账户、模型或交易权限，本轮均未连接或操作。

完整的同刻快照可带 dailyPnl 原始数据。本人也可在原简报的收益材料附 dailyDetails 凭证，形成新版本。人工材料按内容指纹、原报告和快照修订复核，继续标为本人提供且未独立核实。原有最多 31 天的期间材料功能保留。单日核对限同一时区相邻自然日的相同时刻，终点必须等于固定快照时点。成交时间落在左开右闭区间，估值时点和来源观察时点单独校验，运行时间不代表核算日期。

以有符号数量乘单价和乘数核算期初与期末市值。买入现金为负，卖出为正。每个标的的期末市值减期初市值，加成交净现金与收入，减费用，须等于来源报告的含费净损益。已平仓需有成交且最终数量为零。每种币别独立核对合计与其他净损益。期初现金、成交、收入、费用、其他净损益及外部净流入须能重建期末现金。外部入金和出金不计入收益。数量和价格最多 8 位小数，金额必须精确到分。来源、日期、覆盖、持仓、价格、乘数、现金或损益依据不足时不给完整日收益。现有未提供同刻完整数据的实际适配器仍显示缺项。

合成样本覆盖纽约夏令时切换的 23 小时自然日。ALPHA 原持有 10 股，单价从 10 到 11，期间以 10.50 买入 2 股，收入 1、费用 0.50，净贡献 +11.50 USD。OLD 全部平仓贡献 −1.10 USD，其他 +0.05 USD，合计 +10.45 USD。外部入金 24 USD 单列，期末现金 72.45 USD。BETA 为 −2 EUR。简报列出股票与 ETF 的同期间来源、时间及待核查项目。已平仓标的无匹配新闻时明确提示，不能凭先后推断因果。

独立浏览器经 React、Hono 和临时 SQLite 建立纽约 16 点日程并手动运行。实际验证默认隐藏、按次授权、逐笔展开、现金不符拒绝、另存版本、撤销读取、暂停、重启后再次授权且不重取账户。390 像素模拟视口无横向溢出。调度器自动到期、合并漏跑及重放保护由隔离行为测试覆盖。使用合成账户与事件，未连接真实券商和授权行情，无审批、下单或账本变更。

新增 12 项测试，359 项专项和 2,215 项全量通过，无跳过或取消。F11 按原软件验收条件升为 VERIFIED。设计 v194 保留 114 项原始验收、29 条追溯和 70 项 BOBBY 能力，82 VERIFIED、27 IN_PROGRESS、3 IMPLEMENTED、2 BLOCKED，剩余 32 项，非 BOBBY 仍为 G05、G08。严格完成检查保持阻断。
### 复核命令

```sh
node --test --test-concurrency=4 packages/trading/test/{personal-assistant,*accounts*,*holdings*,daily-attribution,account-*,research-*,*notification*,*schedule*,*job*,wheel-brief,portfolio-*}.test.js apps/api/test/{daily-*,holdings-*,api,composition,typed-composition,worker-*,*-accounts,account-*}.test.js apps/web/test/{language*,holdings-report,render,account-comparison}.test.js
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs scripts/check-feature-traces.test.mjs
```
