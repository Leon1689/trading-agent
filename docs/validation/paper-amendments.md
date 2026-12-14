# 模拟改单与逐次审批验收记录

## S259 · 模拟改单与逐次审批（2026-12-13）

优先处理 G05，补 F35。收件箱的“原单改价”只在模拟环境及独立配置的账户子集内可用，默认关闭。范围为无关联计划、未成交、常规时段的美元股票限价单，买入开仓仅调低，卖出平仓仅调高。需要改数量、处理部分成交等情况仍走撤单核实和另行审批替代单的流程。个人资金跟踪、模型、监控和自动任务都不能代替人工审批。

按 [IBKR 修改委托](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/orders/modify-order) 区分原单修改和新委托，结合[订单列表](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/order-monitoring/live-orders)与[订单状态](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/order-monitoring/order-status)核对账户、委托号、客户标识、合约、方向、限价、数量和可编辑性。公开样例不保证每次都给出结构化限价、完整试算佣金和全部互证字段，信息不足会阻止操作。这里使用本机回环服务的合成报文，没有外部券商兼容性结论。

逐次核对限价、按分向上取整的金额、佣金和原单仍可能成交的风险。单次确认最长 120 秒，排队结束后复核权限、预算、其他订单版本和时效。拒绝警告只针对改价。接收和失联保留原价及占用，只在独立读取同一原单后核实，禁止重发。订单标记、逐次历史和私有警告编号在同一事务落盘。对比前序摘要与版本，丢弃过期或跨会话审批。

三轮隔离启动、两次重启、38 个 390 像素页面状态和 43 次改价接口响应通过。10 张卡放弃 3 张，7 次确认对应 4 次本机改价和 3 次警告答复，保留 16 条连续记录。模拟原单 3 股，从 100.00 到 99.99 再到 97.97 美元，两次均独立核实，未新建或撤销订单。验证缺费、非 PAPER、无价格、部分成交、标识冲突、连续警告、拒绝、丢失响应和三语显示。没有外部交易、划款、换汇或模型调用。

新增 30 项，专项 1,755 项、全量 2,682 项通过。设计 v220 保留 114 项、29 条追溯和 70 项对照，98 VERIFIED、12 IMPLEMENTED、2 IN_PROGRESS、2 BLOCKED。剩余 16 项，非 BOBBY 为 G05、G08。换汇、真实部署、已授权行情、真实 IBKR PAPER 和其他券商尚未验收，LIVE 拒绝。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(funding-|paper-|execution-|allocation-|wheel-|ibkr-|trade-|collateral-|us-option|taifex|option|public-options|historical-options|alpaca-|desktop-|notification|personal-workspace|bootstrap\.|server-maintenance\.|compatibility-|http-|api-|public-alert|alert-|market-alert|daily-market|public-event|opportunit|watchlist-input\.|render\.|provider|trading-library\.|strategy-|composition\.|research-allocation|library-monitoring|conversation-|personal-workspace|workspace-|account-selection|scope-|chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
