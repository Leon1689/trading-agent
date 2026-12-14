# 账户重复敞口与再平衡研究验收记录

## S232 账户重复敞口与再平衡研究

2026-12-13 按 F12 复核重复底层、集中度、风险和再平衡建议。原有按市值的手工材料分析及有价格的单币种股票再平衡研究保留。现可选择一至二十个固定账户，在明确同意持仓分析与计算后指定基准币、来源、逐个资产身份及本期风险假设。独立对账单入口也能使用同一计算，材料保持本人声明身份。使用已有任务与只读路由，不新增模型可执行操作。

本期逐户取固定快照实际数量和市值，按已核对的统一标识、相同估值时点和明确的正向 FX 汇集。同一底层的不同账户、ETF 成分及期权腿保留各自的账户、快照、工具标识、依据和金额。股票按有符号市值，ETF 限单层无杠杆多头股票权重且合计为 1。标准期权以有符号整张数 × 乘数 × 每单位 Delta × 标的价格 × 汇率计算方向性敞口。合约、币种和交割物需一致，期权权利金市值留在账户资产报告。未提供手工值时仅读合约自身的同刻标准化观测。手工 Delta 标明情景，不能替换实际持仓或快照。

每笔先取绝对值得到集中度分母，净额另算。风险限额比较使用定点整数，权重展示截至 12 位小数。暴露金额保留最多 28 位小数，目标差额与冲击保留最多 36 位。每个底层给出来源重复、多空抵消、超限与否及固定汇率下统一价格变动的一阶估算。该估算没有计入凸性、波动率、费用及流动性变化。可选目标须逐项符合上限、底层集合相同且合计为 1。按当前绝对敞口预算的目标差额只表明研究方向，可能涉及同一基金的多个成分，不提供可执行交易。缺少 ETF、期权、FX、覆盖或关联依据，超过 5,000 条明细及零敞口均不给出完整占比和调仓差额。历史手工输入金额格式错误时安全拒绝。

合成双账户示例用 132 USD、220 EUR 的同一资产，ETF 100 USD 按 60% 和 40% 拆分。卖出一张 Call 的市值 −5 EUR，乘数 50、每份 Delta 0.02、标的价 110 EUR、汇率 1.2，对应风险敞口 −132 USD。已报现金加持仓 497.6，绝对敞口 628、净敞口 364，−10% 线性情景结果 −36.4。底层 A 绝对敞口 588、净额 324，按 60% 与 40% 的输入目标对应 −211.2、+211.2。单户绝对敞口 232。独立浏览器实际检查四笔展开、手填情景、成分不完整、价格错一秒、目标超额和未填写、撤回分析、隐藏金额、账户切换及重启复算。390 像素模拟视口无横向溢出。Hono 实测撤权与 SQLite 状态，零订单或持仓写入。没有真实券商、行情或投资收益验证。

新增 11 项测试，386 项专项与 2,203 项全量通过，无跳过或取消。F12 按原软件验收条件升为 VERIFIED。设计 v193 保留 114 项原始验收、29 条追溯和 70 项 BOBBY 能力，81 VERIFIED、28 IN_PROGRESS、3 IMPLEMENTED、2 BLOCKED，剩余 33 项，非 BOBBY 仍为 G05、G08。严格完成门槛仍需保持阻断。

### 复核命令

```sh
node --test --test-concurrency=4 packages/trading/test/{account-*,accounts-boundary,portfolio-*,snapshot-consolidation,broker-read-connection,holdings-contribution,wheel-brief,trading-tasks,chat-task-results,task-*,rebalance-workflow,wheel-delta,research-features}.test.js apps/api/test/{account-comparison,holdings-*,api,composition,typed-composition,chat-stream,*-accounts}.test.js apps/web/test/{account-comparison,consolidation-*,portfolio-exposure,rebalance-input,task-*,language*,holdings-report,render}.test.js
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs scripts/check-feature-traces.test.mjs
```
