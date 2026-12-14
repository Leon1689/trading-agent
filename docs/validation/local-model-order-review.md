# 真实本地模型拟单与已有订单状态核对验收记录

## S264 · 真实本地模型拟单与已有订单状态核对（2026-12-14）

本批优先验证 G05，关联 F32、F57。以合成 DU1 账户和独立数据库运行实际应用、Hono、官方 Pi AgentSession 和回环 Qwen3-4B-Q4_K_M。沿用 S244 核验的 llama.cpp b13171。仅授予本轮交易需求范围，保留 10 个任务工具。以合成网关提供固定预览与三笔历史订单，无外部交易或个人凭据。

早期模型混入交易条件或更改标识时，系统拒绝请求。部分查单曾被误写为待提交，模型也把股数说成笔数。现在明确的单笔查询以唯一有效的当轮结果为准，校验所选账户、草案编号、订单编号、版本、合约、来源和数量。界面在这类查询中只展示核验后的答复及结构化结果。保留原生会话及审计，普通问答继续流式显示。多笔、附件或混合请求仍需按实际回执复核。

共核对 7 轮浏览器记录、13 次对话和 26 次回环模型调用。58 份页面记录均为 390 像素宽，未发生横向溢出。最后一轮 4 个独立会话实测部分成交 1 股余 2 股、未查到仅保留旧记录、全部成交 3 股余 0 股，以及 TEST 股票买入开仓 3 股、每股 12.34 美元、合约 1001、DAY、常规时段的一份未提交预览。确认卡打开后提交按钮初始禁用。仅退出复核，版本从 2 变为 3 再变为 4。历史消息可回看，重新授予订单权限后恢复详细任务卡。回放未重新查单。

另在同一回环模型进程调用项目的 runOrderScenario 验证器，使用独立临时目录复跑预览、部分成交和未匹配，共 6 次推理。模型自由文本和核验摘要分别保存。没有提交、改撤、审批通过、持仓记账或模拟成交写入。浏览器与模型进程均已关闭，临时下载的模型和引擎已清理，版本及哈希保留在证据中。

首次专项与本机推理并行，原生工具组合用例在 30 秒超时。保留失败日志，待推理服务退出后按相同参数复跑通过，超时和断言均未修改。 新增 43 项，专项 1,923 项和全量 2,812 项通过。设计 v225 保持 114 项原验收条件、29 条追溯、70 项功能对照。98 VERIFIED、14 IMPLEMENTED、2 BLOCKED。剩余 16 项，其中非 BOBBY 为 G05 和 G08。真实外部行情和授权账户、实际多券商环境、本人确认后的 IBKR PAPER 回执与对账及严格完成检查仍待。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(alpha-|us-history|historical-us|rockflow|moomoo|webull|broker-|read-|funding-|paper-|execution-|allocation-|wheel-|ibkr-|trade-|collateral-|us-option|taifex|option|public-options|historical-options|alpaca-|desktop-|notification|personal-workspace|bootstrap\.|server-maintenance\.|compatibility-|http-|api-|public-alert|alert-|market-alert|daily-market|public-event|opportunit|watchlist-input\.|render\.|provider|trading-library\.|strategy-|composition\.|research-allocation|library-monitoring|conversation-|personal-workspace|workspace-|account-selection|scope-|chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
