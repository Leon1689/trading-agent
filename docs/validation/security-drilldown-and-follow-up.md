# 个股详情与研究上下文续接验收记录

## S241 · 个股详情与研究上下文续接（2026-12-13）

F08 从对话的证券卡进入五栏详情。现有 research_market 任务按单标的读取报价、公司资料、复权历史、新闻、利润表、资产负债表、现金流量表与财务比率。每类单列来源、时点、获取时间、范围完整性和限制。财务记录按报告期末、周期、币种分组，保留原精度和披露行，冲突不取任一版本。报价不改写历史估值，亏损和零利润提示另行判断。按相邻观测计算区间涨跌幅、最低相邻变动、样本标准差、最大回撤与起止日，显示 SMA、EMA、RSI、MACD 的实际可用值。缺样本不补零。事件区分发生、发布和修订时间。关联仅限最近新闻页，风险指标不能证明未来损失或收益。

核对权限和单一目的后才允许读取。检查 BLOCKED 返回值及零读写，拒绝错标的、伪造时点和不一致来源。来源条目按原行索引，附带资料只含当前标的、栏目、来源标识和可核对值。未带新闻原文、链接参数和私人账户。预览可以移除，需手动输入问题再发送。切换会话、证券、读取范围、栏目或条件即清空。隔离 Hono 与 React 用合成 AAA、BBB 与 EMPTY 检查年报、季度、缺项、三语和 390 像素。AAA 的 40 条价格给出 SMA 5 为 137、最大回撤为 -32.773%。延迟 AAA 的请求 2.4 秒，前后均为 BBB 收盘 89、SMA 5 为 87。撤销计算权限清理资料且保留本人问题。仅向固定回复测试桩发送一次 BBB 风险追问，来源为历史和比率。八条既有行情 GET 映射使用离线响应，无真实模型、订阅、账户、提交或审批。F08 导航与续接完成，真实联调仍由 G05 及相关来源项记录。

新增 15 项，492 项专项与 2,327 项全量通过，未跳过或取消。设计 v202 保留 114 项验收、29 条追溯与 70 项参考能力。85 VERIFIED、18 IN_PROGRESS、9 IMPLEMENTED、2 BLOCKED，剩余 29 项，其中非 BOBBY 为 G05 与 G08。LIVE 保持关闭。

### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test -name '*.test.js' | grep -E '/(chat-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-)')
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs scripts/check-feature-traces.test.mjs
```
