# 跨账户资产与汇率日变化验收记录

## S231 跨账户资产与汇率日变化

2026-12-13 按 F58 的跨券商资产合并条件核对。固定快照路径在既有持仓简报中独立授权计算，各期固定同一组账户，先核对来源、环境、原子时点、现金及持仓覆盖，再逐行按账户内合约和明确的统一资产标识归组。不同券商的相同证券形成一条合并记录，保留原币金额、数量、托管归属、快照、时间、映射依据和账户清单。同名异物分开。重复托管、同账户多合约撞号、合约条款或交割物冲突保留问题和原始明细，停算受影响合计。来源提供的身份有误时手工映射不能覆盖。原币集中度沿用按来源代码展示的说明。

现金取已报余额，持仓取带符号净市值。每个非基准币种要求同一时点的正向直接汇率。支持原币和数量最多 8 位小数、汇率最多 12 位，换算按 20 位定点数保留。未提供的余额、时点、汇率或持仓不按零处理。按明确时区，相邻日期的相同时刻显示日变化，否则按区间显示。两期账户、环境或来源改变，或上期不早于本期时，不给出差额。持仓清零及新出现资产从两期完整清单核算。变化包含资金流及汇率影响，不能用于代替 F11 的收益归因。

当前券商读取不能保证现金与持仓均来自同一时点。没有用接收时间或本地时间代替。另提供本人声明的完整对账单分析入口，独立解析两至二十个账户，不需要连接券商。声明材料只送本地服务作当次计算，和券商快照的权限、来源分开，不生成账本、订单、审批或模拟成交。示例不自动输入。实际连接、来源提供的完整性和外汇订阅仍需单独联调，手工汇率不作为可成交报价。

用两个合成来源实际采集四份快照，经独立应用、Hono、临时 SQLite、Ego 浏览器和重启后复算。两账户的 ALPHA 与 BETA 映射至 GLOBAL-A，合并净量 3.1，市值 374 USD。上期 350.5、本期 381.6，现金 −2.9、持仓 +34、总变化 +31.1 USD。纽约夏令时切换相隔 23 小时，仍为当地相邻日相同时刻。换到 UTC 则为区间。精度测试保留 0.00000000000000000001。缺汇率、重复托管、权限撤销、切换账户及编辑清空旧结果均复验。退出后没有新增账本、快照、订单或成交。三语组件测试通过。首次窄屏截屏发现标识挤压，改为按字段展示后复测。一次切换视口即时测量仍带原桌面宽度，等重排完成和另一次从手机宽度打开时均为 390 像素，无页面横向溢出。静态初查发现两处合并声明，已拆开复查。

本批新增 15 项行为测试，348 项专项、2,192 项全量通过，零跳过和取消。F58 按固定记录汇总和日变化的软件条件提升为 VERIFIED。保留设计 v192、114 项原始验收、29 条追溯、70 项 BOBBY，80 VERIFIED、29 IN_PROGRESS、3 IMPLEMENTED、2 BLOCKED。剩余 34 项，其中非 BOBBY 两项 G05、G08。未读取真实账户、凭据或付费报价，未发送真实订单，严格完成检查仍应阻断。

### 复核命令

```sh
node --test --test-concurrency=4 packages/trading/test/{account-*,accounts-boundary,portfolio-*,snapshot-consolidation,broker-read-connection,holdings-contribution,wheel-brief,trading-tasks,chat-task-results,task-*,rebalance-workflow}.test.js apps/api/test/{account-comparison,holdings-*,api,composition,typed-composition,chat-stream,*-accounts}.test.js apps/web/test/{account-comparison,consolidation-*,portfolio-exposure,task-*,language*,holdings-report,render}.test.js
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs scripts/check-feature-traces.test.mjs
```
