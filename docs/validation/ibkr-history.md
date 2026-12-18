# 待核实原单的独立历史

2026-12-18 · S283 / S285 · v238 · [IBKR PAPER 订单](ibkr-paper-orders.md) · [近期成交核对](ibkr-paper-local.md) · [其余验收条件](remaining-verification.md)

## 从哪里使用

本人在单账户 IBKR PAPER 订单工作台选定账户。收件箱里的股票原单若已有券商编号、只读查单后仍未在列表核实，才出现「只读核对近 7 天活动」。点一次查询。界面显示独立来源所覆盖的时间，以及是否缺少实时数据。切换账户、订单版本或离页会清掉本次结果。

| 显示 | 能得出的结论 |
| --- | --- |
| 同合约有同方向交易 | 可能来自其他订单。无法按这条活动认定原单成交。 |
| 只见相反方向或没有活动 | 不能判定原单被拒、撤销或失效。 |
| HTTP 4xx 或 5xx | 服务返回错误。查看状态码和下一次可手动查询的时间。 |
| 历史字段、时段或账户不一致 | 整组不显示成交线索。核实原始回单。 |
| 稍后复查 | 同一工作台保留统一查询间隔，重新启动也继续生效。到时由本人手动发起。 |

[IBKR 交易历史](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/portfolio-analyst/transaction-history)按账户和合约查询，日期可能表示整天。结果不提供可依赖的订单归属。原单未核实前，继续保留风险占用，不能重发或改撤。需要独立报表时可参阅[IBKR 模拟账户活动报表](https://www.interactivebrokers.com/support/faq/content/download-paper-account-activity-statements-83248035)。活动报表不能替代原单状态。

## 区分三种响应

[IBKR 交易历史接口](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/portfolio-analyst/transaction-history)把 `days` 的类型列为字符串，两份请求示例都传入数字。本实现跟随请求示例，发送数字 `7`。单次失败不足以判断是哪一项参数导致错误，不自动换类型或重试。

1. 服务返回 HTTP 4xx 或 5xx 时，只允许显示数字状态码，不把报错正文带入页面。断线或其他无法核实的状态不补造状态码。
2. HTTP 200 仍须核对来源、成功码、币种、实时标记、时间范围和交易明细。缺字段或明细为 `null` 都属于未核实。若来源和币种有效但确认字段缺失，页面只列出固定的返回码、实时标记和交易清单中缺少的项目。来源错误、币种冲突或存在错误状态时显示未通过校验，不展示网关原文。
3. 通过全部校验且 `transactions` 是空数组时，才可显示该区间没有活动。不能据此推定某笔订单未成交。

失败后继续执行[官方查询间隔](https://www.interactivebrokers.com/campus/ibkr-api-page/webapi-doc/)。时间由本机记录提供，跨日时显示日期。到时不会自动请求。

## 读取范围

- 仅电脑本人会话，可读范围与执行配置须同时指向同一已选择的单一 PAPER 账户及本机 HTTPS 网关。读前、读后分别核实连接、选择与原单版本。手机、模型、任务和后台均没有新增入口。
- Hono 接受原单版本、账户选择和本操作的读取许可。服务器从已保存的原单取得合约和方向，发往网关的交易历史查询仅含账户、单一合约、USD 与 7 天。不接受自选地址、订单字段或历史天数。
- [官方限频](https://www.interactivebrokers.com/campus/ibkr-api-page/webapi-doc/)为每 15 分钟一次。同一工作台先在事务内保留下一次可查询时间。请求报错、断开或取消后不立即重试。其他工作台实例和外部应用的请求不在本机记录范围内。
- 本机仅保存限频截止时间和常规记录版本。历史明细、金额、公司说明及原始回报不进入订单、成本、策略、模型或通知。活动结果只在当前视图使用。读操作没有确认凭据，不能改变订单状态、释放占用或生成新单。
- 只取方向线索。对不明交易类型、混合账户或合约、异常日期、时间范围不明、缺项、方向与数量不符等情况，均保留未核实。时间检查按服务端 UTC 毫秒范围与明确的活动日期处理。七天范围对报告日边界预留容差，过宽及过旧的窗口不显示结论。

## 复现

- 核对 400、401、403、429、500 和 503，确保服务错误与不完整的 200 响应均不会显示为空记录。核对失败只有一次上游请求，且错误正文和上游给出的复查时间不会被转发。
- 运行 `node --test packages/trading/test/ibkr-history.test.js apps/api/test/api.test.js apps/api/test/order-flow.test.js`，覆盖独立活动、重启限频、页面选择变化和接口返回范围。
- 运行 `npm run build:web` 和 `npm run check:ibkr-orders`。使用隔离的本地模拟响应和合成账户。未决原单下，同向活动不会解锁改撤。第二次手动请求没有再次查询上游。重新进入收件箱只保留原单的核对缺口。
- [实现](../../packages/application/src/ibkr-history.ts) · [受限读取](../../packages/infrastructure/src/ibkr-history.ts) · [桌面入口](../../apps/web/src/features/inbox/ActivityCheck.tsx) · [行为测试](../../packages/trading/test/ibkr-history.test.js)。

已验证范围只包括上述隔离行为。个人网关结果单独核对。真实非空记录、订单终态与真实改撤不自动达标。
