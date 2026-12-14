# Wheel个人成本与持仓净Delta验收记录

## S230 Wheel 个人成本与持仓净 Delta

2026-12-13 按 F16 原始条件核对 W01–W10 的本地确定性实现。个人账本须有唯一有效的账户映射，固定快照逐行核对账户。W01、W02 的 C=(N−P)/Q 和 K>C 继续按已确认金额计算，Q=0 保留 P 并将 C 留空。W03、W04 的担保计算与当前敞口分开。W05、W06、W07 复核交割、清仓、来源和版本。HTTP 合成交割后旧绑定失效，重新核对后 C 为 51，重复交割拒绝。W08 分别显示实际成本及假设买回后的成本，旧仓与实持短 Call 身份、币种、行权价、乘数、张数或日期不符时不进行滚仓估算。测试中原有股票 ID 冒充短 Call 能算出 102 买回支出的反例已复现并修正。

W09 的净 Delta 用股票实际有符号持股加上所有期权腿的有符号整张数 × 已核实乘数 × 每份 Delta。使用八位定点数，分账户、标的和币种，确认实际交割物，区分快照、接收和逐腿来源时点。没有完整证据时合计留空，挂单、现金、权利金和股份预留不改变当前敞口。单独的逐腿情景要求账户及快照 ID，仓位身份与方向由服务端核验。未经核实的原始 Greeks 不当作每份 Delta。W10 规则输出、已知阻断、缺项及不操作方案独立于模型文本。三类任务的固定持仓报告和持仓简报复用同一计算，拟单核对只能由用户另行允许后只读查看，不填入人工证据、不生成确认。

使用临时 Hono、SQLite 和独立本地应用实测。合成持仓为 240 股，1 张卖出 Call，乘数 50，每份 Delta 为 0.38765432，结果 220.617284 股，扣除占用后可覆盖 100 股。个人成本 49.58333333，券商原始值 57.5。手填的不同假设分别得到 200、204、225、224.375 股。输入负 Call、缺项以及重复合约均未形成有效情景。合成对话替身传入虚假账本数并故意输出错误文字，不能替换确定性结果。结构化卡片随权限移除，原消息依会话规则保留。重启后重新授权读回历史卡，零次重跑，拟单页重读同一预览。390 像素模拟视口没有横向溢出。三语静态测试与独立浏览器均覆盖隐私隐藏。

首个滚仓测试误传不允许的拟收权利金，改为单测明确拒绝并用合法参数验证等价门槛。联合回归发现旧测试未提供账户名单，快照被拒后仍依赖返回账本。新增拒绝后无账本断言，原有绑定版本断言改用明确授权的合成来源。绑定失效时只保留状态和版本，不返回未归属金额。保留修复前失败记录，最终 584 项联合专项、2,177 项全量通过，新增 16 项，无跳过或取消。浏览器首次采用显示两种精度的版本，收尾构建已去重并在重启历史卡复验。真实模型、原始供应商 Greeks 的单位与时间、行情授权、真实券商和本人确认的 PAPER 联调没有在本批完成，继续由 G05 及相关外部验收跟踪。没有实盘或真实订单。

设计 v191 保留 114 条原始验收、29 条追溯和 70 项 BOBBY 能力。F16 变更为 VERIFIED，79 VERIFIED、30 IN_PROGRESS、3 IMPLEMENTED、2 BLOCKED，余 35 项，其中非 BOBBY 余 G05、G08。严格完成门槛继续阻断。

### 复核命令

```sh
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/wheel-*.test.js packages/trading/test/{ledger-bindings,fixed-reconciliation,cash-reconciliation,execution-budget,trade-flow,order-state,quant,trading-tasks,task-composition,task-freshness,account-selection}.test.js apps/api/test/{wheel-*,ledger-*,order-flow,chat-stream,composition}.test.js apps/web/test/{wheel-*,language*,render,turn-projection}.test.js
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs scripts/check-feature-traces.test.mjs
```
