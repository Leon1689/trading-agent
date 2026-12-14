# RockFlow受限只读接入与能力核对验收记录

## S261 · RockFlow受限只读接入与能力核对（2026-12-13）

本批优先补 G05 的多券商行为验收，F56 从 IN_PROGRESS 更新到 IMPLEMENTED。IBKR、moomoo、Webull 和 RockFlow 都有实际传输与只读路由。未连接时为 BLOCKED，配置存在仅为 CONFIGURED_UNVERIFIED。合成模式四家均不得声明已配置。实际地区、账户和授权尚未逐家验收。

[RockFlow 官方 MCP 说明](https://rockflow.ai/zh-Hans/mcp)列出资料、持仓、资产以及交易工具，并说明 OAuth 授权同时包含写入能力。本批只通过无凭证 GET 读取[公开受保护资源元数据](https://mcp.rockflow.ai/.well-known/oauth-protected-resource)，HTTP 200，资源地址为 https://mcp.rockflow.ai/。未申请 OAuth、登录、注册或调用真实工具。公开文档没有证实本应用需要的账户及持仓字段，因此没有填入可自动启用的默认映射。

专用传输与普通只读 GET、Pi 原生 MCP 和模拟执行分离。参照 MCP 的[生命周期](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle)、[传输](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)、[工具](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)和[授权](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)规范。固定 HTTPS POST，拒绝重定向、额外方法与可变参数。接受有界 JSON 或闭合的单事件 SSE。每次新建会话，核对初始化、工具目录、响应编号及会话，限制总时间和回包大小。仅调用 get_profile、get_positions、get_assets，参数均为空对象。快照开始和结束都核对资料，每份响应要求同一账户和 PAPER。未知现金结算、估值、可用资金、时点、合约单位和完整性均保留缺口。

### 部署核对

默认省略 providers.rockflow。仅允许环境 PAPER、单一 accountId 和 acknowledgeAllToolsGrant 为 true，accessTokenEnv 必须是 TRADING_AGENT_ROCKFLOW_PAPER_TOKEN。令牌不写入配置、模型或客户端。部署方应先独立核对实际工具定义、字段结构与地区权限。由 packages/infrastructure/src/rockflow-mcp.ts 的 rockflowCatalogDigest 对完整 tools/list 的 result 离线计算 reviewedCatalogSha256。三项工具按上述顺序排列，对每项全部对象字段递归按键排序，保留数组顺序，以紧凑 JSON 的 UTF-8 字节计算 SHA-256。摘要变化须重新核对，不自动信任首次连接。

bindings.profile 使用 account、environment 两条路径，positions 和 assets 另有 rows 路径。单项 position 需要 id、symbol、currency、assetClass、quantity，cash 需要 currency、amount。每个路径为 1 到 6 个字段名组成的数组，不接受脚本、URL 或模板。仅在受信宿主确认真实结构及字段含义后使用。packages/trading/test/rockflow-fixture.js 提供自编输入以复现本地行为，不可当作券商真实字段。工具需参数、身份不足、受保护数据不可用或字段超出上述支持范围时停止。

两轮独立应用与一次重启，共 24 个 390 像素页面状态、57 次本机合成协议请求、1 份固定快照。核对简繁英、金额隐藏、错误脱敏、拒绝 LIVE、目录变更、跨账户结果、重连和持久断开。首次扩大回归时，原两项接口测试暴露了合成状态校验依赖旧规划标志。已将约束落实到四家输入模式，保留原失败测试并增加逐家反例。没有真实会话、模型调用、订单或账本更新。

新增 20 项，专项 1,852 项和全量 2,741 项通过。设计 v222 保留 114 项、29 条追溯和 70 项功能对照。98 VERIFIED、14 IMPLEMENTED、2 BLOCKED。未完整验收 16 项，非 BOBBY 为 G05、G08。真实部署、已授权外部行情与券商及严格完成门槛仍未通过。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(rockflow|moomoo|webull|broker-|read-|funding-|paper-|execution-|allocation-|wheel-|ibkr-|trade-|collateral-|us-option|taifex|option|public-options|historical-options|alpaca-|desktop-|notification|personal-workspace|bootstrap\.|server-maintenance\.|compatibility-|http-|api-|public-alert|alert-|market-alert|daily-market|public-event|opportunit|watchlist-input\.|render\.|provider|trading-library\.|strategy-|composition\.|research-allocation|library-monitoring|conversation-|personal-workspace|workspace-|account-selection|scope-|chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
