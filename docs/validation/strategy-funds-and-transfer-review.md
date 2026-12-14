# 策略资金核对与执行复核验收记录

## S238 · 策略资金核对与执行复核（2026-12-13）

在 S237 的混合清单后增加 F66 本人复核。读取当前选定账户最新固定快照、完整计划、预览与其他已提交记录。不调用外部账户刷新，明确显示只读及分次获取限制。本人只读授权和交易资料读取独立，选中账户、选择版本、策略状态、报告、持仓数量、挂单、预览与费用分别核对。总现金与已结算现金取较低值，扣除既有挂单和交割占用后以报告可用资金为上限，最后再扣计划保留。购买力不计入现金。整份清单的新买入、买卖费用和新增交割独立计入。合约或数量不明、资金不够、预览过期、佣金口径不明或超出、跨账户和旧来源阻断。IBKR 挂单仅覆盖当前可见会话，不声明完整或原子快照。

保存的本人核对记录仅绑定当前计划、预览、账户资金、订单、连接策略和快照。不赋予交易授权。新转交草稿在原始事务记录来源，生成确认卡、本人确认事务及继续回复前复查，保留撤销或拒绝警告能力。内存网关单测验证独立人工流程、状态变更和重放保护，真实账户、模型、实盘与真实 PAPER 未参与。历史无此来源记录的独立草稿保持原有边界。

首次专项将切到其他账户误断言为 409。依原会话权限契约明确为 403 ACCOUNT_SELECTION_MISMATCH，切回后的旧选择版本仍拒绝为 409。更新测试后 586 项专项、2,284 项全量通过，新增 13 项，无跳过或取消。三语 390 像素及真实进程重启核验中，只读净值较计划多 13.00 USD，重算可用上限 5,400.00 USD，全清单新增需求 3,553.00 USD。调低可用资金至 3,652.99 USD 后，另保留 100.00 USD，余量 −0.01 USD，原复核失效。浏览器共一份预览、一条核对记录，无批准或提交。设计 v199 保留 114 项验收、29 项追溯与 70 项参考能力。84 VERIFIED、21 IN_PROGRESS、7 IMPLEMENTED、2 BLOCKED，剩余 30 项，含非 BOBBY 的 G05、G08。F66 仍待真实 IBKR PAPER 验收，LIVE 保持未授权。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test -name '*.test.js' | grep -E '/(allocation-|account-activity|api\.test|strategy-|daily-|research-follow|research-allocation|language-|execution-|order-|orders\.|account-risk|schedule|rebalance|wheel-|task-runtime|portfolio-)')
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs scripts/check-feature-traces.test.mjs
```
