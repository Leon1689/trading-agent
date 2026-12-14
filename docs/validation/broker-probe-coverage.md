# 四家券商分别核对与部分失败提示验收记录

## S262 · 四家券商分别核对与部分失败提示（2026-12-13）

优先补验 G05。F56、F57 继续为 IMPLEMENTED。持仓简报的本次读取与设置中上次人工检查分别显示。统计仅列出已配置来源的白名单数量、核对数量和结果。按全部匹配、部分匹配、未匹配、未能读取区分，失败只保留授权、身份、格式和一般读取故障。无效结果不提供账户，任务取消与超时不得改写为部分成功。全部来源不可用时明确显示错误，保存的历史快照仍然保留。

逐家先验证来源、只读标记和白名单。即使账户号位于其他券商的允许范围内，本家也不能使用。汇总和持久化时核对匹配数量、来源、配置指纹以及原始账户列表，禁止合成数据声明真实券商核对结果。旧记录缺少分项时不补造。人工重连继续使用原来的会话、权限、版本、事务及审计。部分成功时明确披露缺项。断开、重启或当次查询失败不会把历史统计当成当前连接。

两轮独立应用共 24 个 390 像素状态。合成请求 57 次，5 个白名单账户最初匹配 2 个，覆盖 IBKR 部分匹配、moomoo 未匹配、Webull 匹配和 RockFlow 身份不符。人工选择的账户随后掉线，重试清空授权并阻止读取新快照。四家同时拒绝授权后，列表明确失败。恢复后共匹配 5 个，私人读取许可仍未勾选。不同语言界面、断开后重启、失败重连及再次核对均通过。无外部账户、模型、持仓快照、订单和报告。仅测试应用行为，没有登录任何券商。

新增 12 项，专项 1,864 项和全量 2,753 项通过。设计 v223 保留 114 项、29 条追溯和 70 项功能对照。98 VERIFIED、14 IMPLEMENTED、2 BLOCKED。剩余 16 项含非 BOBBY 的 G05 和 G08。授权行情与账户、实际部署和严格完成检查仍未通过。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(rockflow|moomoo|webull|broker-|read-|funding-|paper-|execution-|allocation-|wheel-|ibkr-|trade-|collateral-|us-option|taifex|option|public-options|historical-options|alpaca-|desktop-|notification|personal-workspace|bootstrap\.|server-maintenance\.|compatibility-|http-|api-|public-alert|alert-|market-alert|daily-market|public-event|opportunit|watchlist-input\.|render\.|provider|trading-library\.|strategy-|composition\.|research-allocation|library-monitoring|conversation-|personal-workspace|workspace-|account-selection|scope-|chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
