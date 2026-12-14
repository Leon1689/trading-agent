# 条件与多腿规则的能力核验验收记录

## S239 · 条件与多腿规则的能力核验（2026-12-13）

对话的拟定订单增加独立本机演练。止损、止盈、参考股票价格触发、OCO 和 2 至 8 腿组合均有明确合约、有效期、会话声明、报价来源、时点、限价与总费用。组合买入按卖价、卖出按买价，整组按比例和乘数用整数分计算。OCO 在触发时停止另一分支，满足限价与触发分开。单次检查只使用本人提供的整批报价，不校验交易日历、持仓或外部合约，不生成订单、冻结资金、跟踪或执行。合成和本人声明的未验证报价分开展示。沿用本机仿真单腿条件预演原路径，新增演练只保存规则和核对证据。所有券商原生条件、OCO 和多腿都显示缺失能力，禁止拆分及降级。普通单腿确认卡披露有效期内可能继续成交和无自动追加订单的边界。

首轮静态检查暴露输入分支类型与翻译键问题，路由测试修正临时存储入口。390 像素下首次输入的股票比例由 3 变为 1，保留按 1 核算的两次记录并终止。改用严格十进制正整数文本框，新增保存前逐腿核对。重启服务后读取旧记录，重填两组每组卖出 3 股买入 2 张，改价使原确认失效。数量 6 股和 4 张，期权乘数 100，每组净付 102.00 USD 超限，100.00 USD 满足，扣除总费用 1.25 USD 后假设现金流 −201.25 USD。三语结果一致。另测止损触发但限价未满足，停止本地止盈分支。撤销私人读取后详情隐藏。普通单另有一次内存预览，打开再退出确认卡，状态 PREVIEWED，保留待确认凭据摘要，未发起确认或交易。未访问真实模型、行情或券商。

647 项专项和 2,299 项全量通过，新增 15 项，无跳过或取消。设计 v200 和两份镜像继续核对 114 项、29 条追溯及 70 项参考能力。84 VERIFIED、20 IN_PROGRESS、8 IMPLEMENTED、2 BLOCKED，剩余 30 项，非 BOBBY 为 G05、G08。F34 本地已实现，未启用或验证真实券商原生条件审批或后续触发。LIVE 未授权。

### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test -name '*.test.js' | grep -E '/(conditional-|integration-capabilities|broker-|human-|allocation-|account-activity|api\.test|strategy-|daily-|research-follow|research-allocation|language-|execution-|order-|orders\.|account-risk|schedule|rebalance|wheel-|task-runtime|portfolio-)')
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs scripts/check-feature-traces.test.mjs
```
