# 历史期权链与供应商六项指标核对验收记录

## S263 · 历史期权链与供应商六项指标核对（2026-12-13）

优先补验 G05。F14 和 F15 保留 IMPLEMENTED。新增可选只读来源，沿用市场研究任务和当次行情授权。剩余天数、流动性及按量排序还需确定性计算授权。个人模式只认专用密钥引用，不回退公开演示。默认关闭。按[官方历史期权说明](https://www.alphavantage.co/documentation/#historical-options)区分默认报告与指定交易日。应用的公开示例限 IBM 且日期留空。个人权限及[数据使用范围](https://www.alphavantage.co/terms_of_service/)须单独核对。

按原根、到期日、方向和千分之一行权价重建代码，核对同日、无重复、整表可用后再分页。报价与指标保留原值，零与未知分开，乘数和细分时刻不能从交易日推算。保留来源 IV、Delta、Gamma、Theta、Vega、Rho 与未平仓量。未验证指标倍率，不做百分比转换。快照绑定请求标的、交易日和密钥，15 分钟过期。禁止用历史日表推断实时性、交易资格或订阅。

独立应用真实读取一次官方 IBM 公开演示，与独立获取的响应逐字节相同。2026-12-11 表共 1,550,897 字节，SHA-256 为 `0149eecac8937fdcdf0b2ff45bc1628907a8da48a4ca574ea175d394a0dd7e74`。本地独立复算 2,318 个合约、20 个到期日、18 组条件和四种全表排序，249 页合计 11,644 行次全部一致。只读原表留在本机，不将供应商全文纳入仓库。

390 像素实测 23 个状态、16 个研究任务和 48 行可见数据。首批真实查询后另用受控回放验证 48 条命中取 13 条，按 5、5、3 分页。复验无匹配、远月、日期与代码限制、无行情或计算许可、响应超限、上游拒绝、取消、恢复、撤权与三语展示。无模型、账户、审批、订单或账本变化。初次专项中三个长耗时沙箱用例失败，保留日志，未调整超时和断言，按原配置重跑通过。

12 月 14 日完成回归复核。新增 16 项，专项 1,880 项和全量 2,769 项通过。设计 v224 保留 114 项、29 条追溯和 70 项功能对照。98 VERIFIED、14 IMPLEMENTED、2 BLOCKED。剩余 16 项含非 BOBBY 的 G05 和 G08。授权行情与账户、实际部署和严格完成检查仍未通过。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(alpha-|us-history|historical-us|rockflow|moomoo|webull|broker-|read-|funding-|paper-|execution-|allocation-|wheel-|ibkr-|trade-|collateral-|us-option|taifex|option|public-options|historical-options|alpaca-|desktop-|notification|personal-workspace|bootstrap\.|server-maintenance\.|compatibility-|http-|api-|public-alert|alert-|market-alert|daily-market|public-event|opportunit|watchlist-input\.|render\.|provider|trading-library\.|strategy-|composition\.|research-allocation|library-monitoring|conversation-|personal-workspace|workspace-|account-selection|scope-|chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
