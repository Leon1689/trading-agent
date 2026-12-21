# 条件与多腿规则的能力核验验收记录

## S295 · 冻结条款与只读结果（2026-12-21）

[电脑端路径](ibkr-desktop.md)对已保存规则核对原条款摘要、版本、生效区间与截止时间。同一标的的底层合约和上市地须一致。每腿与参考股票的查询身份及时间顺序须可核实。缺月份或行权价、异常乘数、重复结果或条款发生变化时整组失效。旧卡缺少绑定依据时重新读取，过期后仍可查看历史或结束演练。核对不会发起原生触发或分腿执行。

## S284 · 触发参考、组合身份和执行限制（2026-12-18）

在桌面「对话 → 拟定订单 → 条件与多腿演练」读取本人保存的演练。选定同一个 PAPER 账户，允许私人研究、拟单查询、市场、计算和券商只读。选择「只读核对合约和参考股票」或「只读查询各腿的 IBKR 规则」。折叠前只显示阻断状态和当前规则的主要差异。展开「查看执行限制」可读全部原因。

| 场景 | 对照结果与边界 |
| --- | --- |
| 止损限价 | 演练依据最后成交价，触发后还要比较限价。单腿只核对是否报告 `stop_limit`。实际交易时段、触发口径和审批仍未验证。见 [IBKR Stop Limit](https://www.interactivebrokers.com/docs/web-api/order-types/stop-limit)。 |
| 止盈限价 | 使用 [Limit If Touched](https://www.interactivebrokers.com/docs/web-api/order-types/limit-if-touched) 作为类型线索。普通限价不能证明触价能力。 |
| 价格条件 | 交易合约和触发参考单列。不同股票额外查询一次代码，只取可唯一核实的美国上市期权标的身份。既有查询无法确认普通股票或其他证券时，不展示部分结果。 |
| 互斥 | 本地 OCO 触发即停另一分支。IBKR 默认 OCA 按成交联动，还存在部分成交等其他行为。不能直接替换。见 [IBKR OCA](https://www.interactivebrokers.com/campus/glossary-terms/one-cancels-all-oca-order/)。 |
| 组合 | 演练要求整体成交。[IBKR Combo Limit](https://www.interactivebrokers.com/docs/web-api/order-types/combo-limit)明确了股票腿与智能路由的关系，也提示各腿可能分别执行。单腿规则不能证明整组路由与成交原子性。 |

同一股票代码应对应同一个底层合约。底层不能与期权合约混用。查回的来源、方向、乘数、日期或身份有一项不符，整组停止。取消、切换或撤销读取许可后不使用迟到结果。报告与生效期分开，候选类型出现不代表适配器能提交。以上只读核对及演练没有新增审批能力，亦没有实际原生券商委托。

[行为测试](../../packages/trading/test/ibkr-option-research.test.js)新增五项。四组修复前反例暴露参考缺失、标的不一致与来源冲突。修复后专项 42 项通过。[浏览器流程](../../scripts/strategy-paper.smoke.mjs)在隔离网关中分别检查组合、OCO 和另一只股票作为触发条件，包含取消授权和无委托写入。合成测试不作为真实订单证明。

## S239 · 条件与多腿规则的能力核验（2026-12-13）

对话的拟定订单增加独立本机演练。止损、止盈、参考股票价格触发、OCO 和 2 至 8 腿组合均有明确合约、有效期、会话声明、报价来源、时点、限价与总费用。组合买入按卖价、卖出按买价，整组按比例和乘数用整数分计算。OCO 在触发时停止另一分支，满足限价与触发分开。单次检查只使用本人提供的整批报价，不校验交易日历、持仓或外部合约，不生成订单、冻结资金、跟踪或执行。合成和本人声明的未验证报价分开展示。沿用本机仿真单腿条件预演原路径，新增演练只保存规则和核对证据。所有券商原生条件、OCO 和多腿都显示缺失能力，禁止拆分及降级。普通单腿确认卡披露有效期内可能继续成交和无自动追加订单的边界。

首轮静态检查暴露输入分支类型与翻译键问题，路由测试修正临时存储入口。390 像素下首次输入的股票比例由 3 变为 1，保留按 1 核算的两次记录并终止。改用严格十进制正整数文本框，新增保存前逐腿核对。重启服务后读取旧记录，重填两组每组卖出 3 股买入 2 张，改价使原确认失效。数量 6 股和 4 张，期权乘数 100，每组净付 102.00 USD 超限，100.00 USD 满足，扣除总费用 1.25 USD 后假设现金流 −201.25 USD。三语结果一致。另测止损触发但限价未满足，停止本地止盈分支。撤销私人读取后详情隐藏。普通单另有一次内存预览，打开再退出确认卡，状态 PREVIEWED，保留待确认凭据摘要，未发起确认或交易。未访问真实模型、行情或券商。

647 项专项和 2,299 项全量通过，新增 15 项，无跳过或取消。设计 v200 和两份镜像继续核对 114 项、29 条追溯及 70 项参考能力。84 VERIFIED、20 IN_PROGRESS、8 IMPLEMENTED、2 BLOCKED，剩余 30 项，非 BOBBY 为 G05、G08。F34 本地已实现，未启用或验证真实券商原生条件审批或后续触发。LIVE 未授权。

### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test -name '*.test.js' | grep -E '/(conditional-|integration-capabilities|broker-|human-|allocation-|account-activity|api\.test|strategy-|daily-|research-follow|research-allocation|language-|execution-|order-|orders\.|account-risk|schedule|rebalance|wheel-|task-runtime|portfolio-)')
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs scripts/check-feature-traces.test.mjs
```
