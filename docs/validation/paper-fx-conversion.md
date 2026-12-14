# 模拟换汇与逐次审批验收记录

## S260 · 模拟换汇与逐次审批（2026-12-13）

优先补 G05 的行为与异常证据，F35 从 IN_PROGRESS 更新为 IMPLEMENTED。模拟提交、查单、撤单、原单改价及替代、换汇、个人资金跟踪都有本人审批与状态契约。实际 IBKR PAPER 尚未联调。收件箱操作默认关闭，独立白名单只支持美元支出，按明确配置核对 EUR、GBP、AUD 或 NZD 对美元的直接币种对。仅有同一网关的独立只读权限和选中 DU 账户才能进入，LIVE、资金转账、普通市价订单均未开放。

配置为 execution.ibkr.conversionLimits 数组，每个账户最多一行，明确 accountId、source 为 USD、targets、maxDailyDebitMinor、feeReserveMinor 和 keepCashMinor。三个金额用非负整数美分字符串，滚动上限须大于费用预留。没有默认授权或投资金额。只支持能完整核对的空仓或少于 100 行的美元股票多头，存在共享交易额度、策略资金、未决委托、未知来源或缺少原始时点时阻止新兑换。支出和整笔费用预留计入滚动 24 小时额度。部分成交不提前释放占用。检查已结算现金、同币种余额和可用资金，按卖价向下估算到分，试算费用向上取整。市价成交可能偏离报价，费用预留也不能保证实际收费。

依据 [IBKR 换汇示例](https://www.interactivebrokers.com/campus/?p=106106) 与[提交接口](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/orders/place-order)使用 isCcyConv 和 fxQty 指定换出金额。后者说明与样例存在大小写差异，采用示例中的 fxQty，禁止猜测字段重试。按[币种对](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/contract/currency-pairs)、[报价字段](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/market-data/market-data-fields)和[试算接口](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/orders/preview-order-what-if-order)核对合约、实时报价与佣金。改单和换汇试算都先读行情。账户检查参考[分币种余额](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/portfolio/portfolio-ledger)与[账户摘要](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/portfolio/portfolio-summary)。[警告](https://www.interactivebrokers.com/docs/web-api/trading/orders/order-reply-messages)和[撤单](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/orders/cancel-order)逐次确认。实际字段、时效、权限、佣金、换汇成交和结算没有外部账户验证，数据不足时停止。

换汇卡绑定选中账户、本人会话、只读连接和记录版本。报价有效期上限 30 秒，余额和摘要 60 秒，接受警告自原请求时起最多 120 秒。切换账户、断开重连、资金变化、过时及排队结束前的再检查均可阻断。客户端丢失响应保留未决，使用原客户标识独立查询，禁止自动重试。查回后仅展示券商原始成交数量与均价，结算未核实。通过原始权限和 CSRF 检查，模型工具目录不增加确认操作。

三轮独立应用、两次重启、64 个宽 390 像素状态和 62 次换汇接口响应通过。16 张确认卡中主动释放 6 张，过期作废 1 张，价格变化阻止 1 张，成功处理 8 张。本机合成服务收到 4 次模拟兑换、3 次独立警告答复与 1 次撤单，21 条记录连续。测试包含撤权、重连、金额超限、预估缺失、账户切换、丢失回执及错误订单身份。独立账本未变，没有外部券商、划款、实盘或模型调用。首次回归发现现金不足提示被一般变化覆盖、读取中断错误和空报价预热识别问题，修正后原检查全部通过。

新增 39 项，专项 1,794 项和全量 2,721 项通过。设计 v221 保留 114 项、29 条追溯和 70 项功能对照。98 VERIFIED、13 IMPLEMENTED、1 IN_PROGRESS、2 BLOCKED。未完整验收 16 项，非 BOBBY 为 G05、G08。已授权外部账户、数据、部署及全量严格检查仍待通过。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(funding-|paper-|execution-|allocation-|wheel-|ibkr-|trade-|collateral-|us-option|taifex|option|public-options|historical-options|alpaca-|desktop-|notification|personal-workspace|bootstrap\.|server-maintenance\.|compatibility-|http-|api-|public-alert|alert-|market-alert|daily-market|public-event|opportunit|watchlist-input\.|render\.|provider|trading-library\.|strategy-|composition\.|research-allocation|library-monitoring|conversation-|personal-workspace|workspace-|account-selection|scope-|chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
