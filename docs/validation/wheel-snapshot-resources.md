# Wheel 固定快照与股份现金预留验收记录

## S223 Wheel 固定快照与股份现金预留

2026-12-12 开始，2026-12-13 按原文逐项复核 W03 和 W04。只读采集服务保存独立来源、账户、版本和时点。持仓简报及收件箱读取同一账户的固定快照。每次生成卡片、处理后续券商警告和预留资源时重新核对最新证据。审批使用 SQLite 同一写事务检查本地订单版本、账户占用与来源授权，网络操作在事务外。候选先冻结，不自动审批。未提交草案不占用股份或现金。

### W03 股份

持仓和挂单按合约 ID、标准实物交割、币种、乘数、方向、到期日及执行价交叉核对。卖股以剩余量匹配预留，已有义务与本批新增候选分开。未在快照出现的本地订单必须另行关联，不能借用已有编号。部分成交计入持仓，挂单只计剩余量。缺少完整成交后快照时保留已成交的卖出开仓量，撤单只释放未成交部分。另一笔卖股也要检查已承诺的备兑股份。

合成样例有 240 股，已持有与挂单各 1 张，乘数 50。已有覆盖 100 股，卖股预留 25 股，其他预留 15 股。剩余 100 股，本次 1 张乘数 100 恰好占用 100 股。多候选按合计核对，交割未知、同编号异合约或部分成交与持仓矛盾均须人工复核。

### W04 现金

只认定核实的同币种已结算资金，先扣其他预留。可用口径逐项匹配已扣的已有 Put 担保。新增义务不享受旧扣款。预计总费用包含活动 Put 已知的预览费下限，费用和缓冲分别计算一次。未核实汇率、未来权利金、未结算资金及融资不能补足缺口。普通买单也要核对尚存的现金担保。

合成样例已结算 9,651 美元，其他预留 50 美元，可供核对 9,601 美元。已有 OTHER 标的 Put 义务 4,000 美元，新增 TEST 义务 5,500 美元，费用 1 美元，缓冲 100 美元。已扣 3,000 美元后可用 6,601 美元，两种口径核对后都恰余 0 美元。差 0.000001 美元时拒绝。并发竞争、反向订单、重启后复用、换版和停用后重新授权均有独立验证。

### 联合验证与边界

独立应用在两个会话中合计完成 4 次合成预览。股数填为 241 或可用现金填为 6,602 均收到 WHEEL_SNAPSHOT_MISMATCH。重启后两单、账本、绑定与快照一致。主动移除交割股数后页面要求核实，补齐新来源后会显示两种冻结卡的金额和数量。宽 390 像素时无横向溢出，隐藏模式和退出后检查私密字段。未点击最终交易确认，未发单、改账或访问外部账户。

首次全量发现旧时区正例将空账户与账本 200 股视为一致。保留原冲突为反例，补全正例的持仓、挂单与预留，UTC 和带偏移时点都通过。最终 307 项专项、2,046 项全量通过，零失败、零跳过。原 114 项验收文本和 29 项追溯不变，70 项 BOBBY 状态保持。71 项 VERIFIED、40 项 IN_PROGRESS、3 项 IMPLEMENTED，余 43 项，其中非 BOBBY 9 项。

本次验收范围为本地确定性资源核对及采集、持久化、HTTP、界面与审批事务的集成。合成来源仅供显式注入的测试网关。现有 IBKR 只读多请求快照未证明账户原子性、统一时点、完整挂单及预留，不能据此放行。未完成真实模型、行情或券商联调。W07 继续核查事件与账本对账，G05 单独记录外部联调缺口。

### 复核命令

```sh
node --test --test-concurrency=4 packages/trading/test/{wheel-order-resources,wheel-cash-reserves,execution-budget,trade-flow,order-state,quant}.test.js apps/api/test/order-flow.test.js apps/web/test/wheel-evidence-policy.test.js packages/trading/test/{wheel-collateral,wheel-brief,trading-tasks,task-composition}.test.js apps/api/test/wheel-collateral.test.js packages/trading/test/wheel-collateral-tasks.test.js apps/web/test/wheel-collateral.test.js apps/web/test/language*.test.js packages/trading/test/task-freshness.test.js
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs
```
