# 策略监控与模拟环境核验验收记录

## S257 · 策略监控与模拟环境核验（2026-12-13）

本地研究只提醒，PAPER 模式在本机生成草案。可见占用计数不包含未授权记录，服务端配额对全部活动监控生效，等待数据和错误重试也占名额。暂停及结束释放名额。服务端在开始、恢复、检查前后及实际拟单前复查授权。撤回独立 DU 授权后，评估暂停并通知。新快照不能恢复暂停的监控，恢复权限后仍需人工恢复。结束保留历史。

本人可在策略版本下单独核验网关。按 [IBKR 账户列表与当前选择](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/accounts/receive-brokerage-accounts) 的 accounts、selectedAccount、isPaper 字段核对。只允许同一只读和执行网关、两份独立白名单与匹配的账户选择，拒绝重复身份。只查询会话，不请求余额、不切换券商账户、不改变审批。仅返回目标账户结果和读取时刻，不向前端转发其他账户、会话标识及别名。页面一分钟后、页面隐藏、刷新或连接变化时清除。每张草案仍需补齐、预览及本人逐笔确认。

三轮独立应用共 47 个 390 像素可核对状态，2 次重启。16 次本人查看，其中 14 次走本地 HTTP 模拟网关的会话接口（含 1 次取消），1 次已断开被拒，1 次直接识别纯合成模式。另有 10 次合成账户列表 GET。覆盖账户未列出、未选中、非 PAPER、重复身份、断线、取消及配额。初轮发现通用提示和草案编号不足，复测简繁英提示与收件箱编号。两条信号仅保留 1 张待补充草案，结束后仍能按同一编号查到。没有真实券商请求、成交、确认或账本变化。

新增 17 项，专项 1,693 项、全量 2,626 项通过。设计 v218 保留 114 条原验收、29 条追溯和 70 项对照。F52 推进到 IMPLEMENTED。98 VERIFIED、12 IMPLEMENTED、2 IN_PROGRESS、2 BLOCKED，剩余 16 项，非 BOBBY 为 G05、G08。真实部署、订阅和券商待验，严格完成门槛保留。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(execution-|allocation-|wheel-|ibkr-|trade-|collateral-|us-option|taifex|option|public-options|historical-options|alpaca-|desktop-|notification|personal-workspace|bootstrap\.|server-maintenance\.|compatibility-|http-|api-|public-alert|alert-|market-alert|daily-market|public-event|opportunit|watchlist-input\.|render\.|provider|trading-library\.|strategy-|composition\.|research-allocation|library-monitoring|conversation-|personal-workspace|workspace-|account-selection|scope-|chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
