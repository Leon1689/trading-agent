# 固定快照对账与差异复核验收记录

## S225 固定快照对账与差异复核

2026-12-13 按 W07 原验收条件核对本地产品行为。本人确认的实际来源记录和券商只读投影沿用原流程。验收采用临时 SQLite、合成回执和合成 CSV，没有读取真实账户。G05 继续负责真实外部配置验证。

### 来源与范围

实际开仓、买回和交割使用账户与原始事件编号去重。复验 S218 至 S221 的持久事件历史、同记录重导、删除和撤销后的重复拒绝。期初净额范围按日历截止日含当日，拒绝用持仓日期或零余额推断覆盖。旧账本缺声明时显示未知。重新核对 S159 后的期初冲突、账本更正差异预览、保留旧事件和专用撤销，普通报告复核只保存意见。

固定报告保留快照、账本、归属、账户订单的版本与投影摘要。复核前重新读取，即使版本未变但内容变化、原快照缺失或原始观测已更新，旧报告也只供回看。SHA-256 用于发现内容变化，不承担外部署名认证。股票缺失仅在完整持仓清单且无同名冲突时按零处理。订单按券商编号及客户引用交叉检查，重复、矛盾、草案、缺失窗口和身份不全分别处理。未关联本地委托的有效外部成交可以由本人另行指定账本事件，原委托缺口仍显示。

### 金额、冲突和复核

关联限定同账户、原始事件编号、合约、单位及独立现金编号，每条证据在同一报告限用一次，不按金额或日期猜测。账本 USD 以分读取，成交及独立入账现金按最多八位小数比较。开仓收入减费用，买回支出和费用取负，部分平仓不重复计入原始开仓收入。CC 股票交割按出售收入减股票费用，CSP 按购买价款与费用的负数，交割现金不加入期权净额。按币种分别核对期初余额和已入账的流水，现金与已结算现金分列，时点、完整性、单位或币种未核实时不宣称一致。外部对账单、关联与单位由本人核实，不推断完整公司行为、税务成本、可下单金额或未提交的流水。

跨报告现金登记单独勾选。来源、账户、环境、币种和原始编号共同限定身份。等价小数和时区写法合并，同号异值保留每版原文。通知可定位冲突报告，读取仍须勾选本人授权。选择或撤销须预览、填写依据与手动确认，绑定当次会话和版本，旧报告不覆盖，新版本出现后旧选择失效。保存、通知和历史登记失败时事务回滚。服务没有向账本或券商提交的端口。

### 本地验证

首轮合成订单将成交终态误用为订单流程状态，收件箱拒绝该记录。修正夹具并保留应有的拒绝行为，列表不可用时显示状态。实际 React 与 Hono 两次会话验证两个币种、四份报告、一条通知。99.99 USD 与 100.01 USD 的同号冲突使该币种暂停汇总，400.25 EUR 仍独立核对。选择、撤销、普通复核、通知定位、关闭授权及重启回读通过。最终移动宽度 390 CSS 像素，稳定布局无页面横向溢出。账本版本 2，合成订单版本 1，均未改变。模型、真实上游和订单请求均为 0。测试中的手机尺寸由桌面浏览器模拟。

新增 25 项测试，专项 411 项及全量 2,096 项通过，无跳过或取消。完整保留原始 114 项、29 条追溯和 70 项 BOBBY 来源。设计 v186 共 74 VERIFIED、37 IN_PROGRESS、3 IMPLEMENTED，尚余 40 项，其中非 BOBBY 6 项，BOBBY 34 项。严格整体完成检查仍应拒绝。未提交或推送。

### 复核命令

```sh
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*{reconciliation,execution,ledger,order,broker}*.test.js apps/api/test/{ledger-*,reconciliation-workspace,composition,order-flow}.test.js apps/web/test/{*ledger*,*order*,*reconciliation*,execution-*}.test.js
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs
```
