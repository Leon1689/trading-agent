# 跨策略资金占用与周期调仓验收记录

## S237 · 跨策略资金占用与周期调仓（2026-12-13）

按交接第 7 节第 5 组核验 F68 并推进 F66。固定多个策略版本，两层基点权重按证券合并。同一 DU 账户使用同一份 USD 快照，整股股票、ETF 与标准未调整实物期权分开计量。期权代码由标的、日期、方向和行权价核对，净值按净张数、每股报价及 100 倍乘数核算。多头目标按权利金市值，空头保留担保。每笔挂单预留含费现金或可售股数，全部现有及待开仓合约独立按实物交割预留。待平仓不能释放，未成交买单不能补足持仓。新清单另扣买入本金、费用及新增行权担保。每日、每周、每月使用 IANA 时区，跳过不存在的日期和当地时刻，回拨取第一次。手工运行不挪用周期时点，重启只补最近一次，过期阻断。

浏览器从空库的两份合成策略创建计划，99 股不能覆盖 100 股交割，改为 130 股后只拟卖 30 股。两个策略合并买 60 股 ETF 和 1 张期权。净值 11,125.00 USD，含期权净市值 −275.00 USD。挂单占用 119.75 USD，已有及待开仓交割 4,000.00 USD，计划保留 100.00 USD。买入两笔合计 1,550.00 USD，费用 2.00 USD，新增交割 2,000.00 USD，最终可分配 2,228.25 USD。三个转交按钮初始禁用。本人授权后重启前后同一条转交三次仅一份 NEEDS_INPUT 草稿，暂停后下一时点清除。金额隐藏后不恢复授权，三语 390 像素无整页横溢。

初次类型检查补正原股票挂单分支的收窄和确认控件识别，未放宽契约。新增 12 项测试，559 项专项和 2,271 项全量通过。F68 通过已声明本地范围。F66 的外部资金、真实执行联调依旧未验收。未启动实际交易调度、连接外部接口、调用模型、批准或提交订单。设计 v198 保留 114 项验收、29 项追溯及 70 项参考能力。84 VERIFIED、22 IN_PROGRESS、6 IMPLEMENTED、2 BLOCKED，剩余 30 项，含非 BOBBY 的 G05、G08。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test -name '*.test.js' | grep -E '/(api\.test|strategy-|daily-|research-follow|research-allocation|language-|execution-|order-|orders\.|account-risk|schedule|rebalance|wheel-|task-runtime|portfolio-)')
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs scripts/check-feature-traces.test.mjs
```
