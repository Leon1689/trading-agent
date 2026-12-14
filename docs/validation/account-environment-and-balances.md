# 逐账户环境权限与只读资金明细验收记录

## S234 逐账户环境权限与只读资金明细

2026-12-13 核对 F13、F57，关联 F56 和真实行为验收 G05。新入口位于持仓简报，选择账户后勾选本次券商及持仓读取，即可按既有快照或新采集的固定快照查看资金、持仓、委托和成交。接口绑定非空账户选择、选择修订号和当前白名单。切换、切回、撤销及请求迟到时丢弃原结果。隐藏金额移除明细，恢复需再次读取。保留已有审批卡在切换时失效的约束。此次不新增模型工具、批准能力或真实账户默认设置。

应用配置与当次券商会话分开。IBKR 只读适配器在委托查询前执行 GET /iserver/accounts，校验账户集合、当前选中身份和布尔 isPaper。只有被列出且选中时显示当时的 PAPER 或 LIVE，选中其他账户、无有效会话、环境缺失或冲突时保留 UNKNOWN。不会切换外部会话。LOCAL_SIM 只用于明确声明的本地模拟。接口读取模式、DU 前缀、Webull 沙箱或本地执行配置均不能证明实际交易环境。即便账户在券商给出的可交易集合中，本页仍只读，LIVE 写入关闭，PAPER 执行另行检查、本人逐笔确认。旧记录不证明当前权限。

保留各币种现金、已结算金额、明确提供的可用现金、来源汇总可用资金和购买力。金额和大编号按原有十进制文本传递。汇总金额有缺失标记或未声明币种时不给可用金额。按来源保留估值、获取、会话和活动时间，独立请求不拼成同一时点，不推算期权担保金。明细中不输出未经筛选的上游对象。IBKR 只保留归属明确的委托和成交，未显示不代表没有。moomoo 资金摘要与分币别现金分开，Webull 保留币种购买力。两者此次仍不查询委托和成交。RockFlow 当前未连接，不计为完成。

本轮核对公开文档的账户、资金字段与授权范围，未登录、申请授权或发起真实查询。IBKR 使用[交易会话](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/accounts/receive-brokerage-accounts)、[账户资产](https://www.interactivebrokers.com/campus/ibkr-api-page/web-api-trading/)及[账户摘要](https://www.interactivebrokers.com/campus/trading-lessons/account-management/)。另核对 [moomoo 资金](https://open.moomoo.com/api/trading/account/get-funds)、[Webull 余额](https://developer.webull.com/apis/docs/reference/account-balance/)与 [RockFlow 公开 MCP 权限说明](https://rockflow.ai/mcp)。以上为字段映射及权限限制的整理说明，文档不证明个人账户支持。

隔离 React、Hono 和 SQLite 验收使用三组合成数据，两个模拟 HTTP 响应经实际只读适配器，另一个显式本地模拟。检查大额 12345678901234567.89 USD、双币种、13 笔委托分页、成交、按次授权、隐藏及清除、切换账户和三种历史环境。重启回读不再查询模拟网关。首轮浏览器后改进了来源文字和缺项翻译，最终构建重启实查。390 像素模拟视口无横向溢出。无真实用户配置、外部账户请求、下单或审批。另同步 F11、F12、F13、F16、F57、F58 的路径，70 项静态索引复核通过。

新增 14 项测试，406 项专项与 2,229 项全量通过，无跳过或取消。F13、F57 按已有实现、真实验证待补的口径改为 IMPLEMENTED。v195 保留 114 项原始验收、29 条追溯和 70 项 BOBBY 能力，82 VERIFIED、25 IN_PROGRESS、5 IMPLEMENTED、2 BLOCKED。剩余 32 项含非 BOBBY 的 G05、G08。真实多账户的环境、资金及订单成交核对未通过外部验收，严格完成检查保持阻断。
### 复核命令

```sh
node --test --test-concurrency=4 packages/trading/test/{account-*,accounts-boundary,broker-*,ibkr*,moomoo*,webull*,read-transport,provider*,snapshot-consolidation,trade-flow,task-*,daily-*,assistant-jobs-boundary}.test.js apps/api/test/{account-*,*-accounts,api,composition,typed-composition,order-flow,broker-*,holdings-*,daily-*,worker-*}.test.js apps/web/test/{account-*,broker-*,language*,render,holdings-report,consolidation-*}.test.js
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs scripts/check-feature-traces.test.mjs
```
