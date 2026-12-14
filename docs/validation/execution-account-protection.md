# 跨策略账户仓位与净值保护验收记录

## S256 · 跨策略账户仓位与净值保护（2026-12-13）

先补 G05 的同账户风险检查和反例。持仓简报的策略资金计划继续按原规则核对。在「收件箱 → 账户共享交易额度」新增可选整户保护，金额、比例和时效由本人输入，不预设投资参数。启用后覆盖该账户所有新提交和继续警告的路径。保留原有 USD 分配、股份、频率以及 Wheel、单笔审核和独立只读授权。暂停可撤单及拒绝警告。

当前仅计算单一 USD 账户。按美元现金与有方向的持仓市值合计观察净值。总仓位按股票市值及每种期权的市值绝对额与行权名义金额中较大者累计。新开仓计入限价支出或期权金额，平仓没有提前释放。现金和已结算现金取较低者，扣未覆盖的卖出看跌担保后再与来源可用资金取低，最后比较本次需求和保留额。卖出看涨的股票担保单独扣减。佣金上取整到分，确认前检查费用预留与净值边界。整户保护不使用购买力补现金，未知预留或交割、跨币种、未结委托、成交身份或时点无法核对均阻断。已有成交须在较新的来源快照找到同账户、同方向、同标识和数量的终态订单。当前持仓净值由独立记录复算，未声称完成税务或结算对账。

[IBKR 现金账项](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/portfolio/portfolio-ledger)、[持仓](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/portfolio/positions)和[订单](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/order-monitoring/live-orders)按独立时间与可见范围处理。未获得持仓估值时间、美元净值或可以复核的最新订单时停止放行。不把接收时刻当持仓估值时刻。IBKR 形状的测试为合成数据，订单可见性限当前券商会话。真实来源字段与订阅另验。

停用条件为观察净值小于等于暂停线，或相对已复核峰值的损失达到设定基点（100 基点等于 1%）。只有本人显式刷新并复核才更新峰值。展示为观察值，入出金会影响比较，不代表投资收益或连续止损。达到阈值后保留停止状态。先保存暂停，再本人单独确认重置或移除保护，恢复另行保存。更新前旧快照即失效。失败、断连、重新选择、被晚到数据覆盖或网关变化均不能继续使用旧依据。服务端在生成确认卡时绑定保护指纹，并在人工确认预留事务中重新读取。未新增模型或后台交易权限。

三轮独立进程使用同一隔离库。53 个 390 像素状态，24 次复核请求，其中 17 次发起合成读取、14 份保存、2 次模拟失联、1 次撤回中断，7 次仅查已保存状态。观察净值从 10,000 USD 至 9,000 USD 后反弹，10% 回撤触线保持停用。首次定位到拒绝信息过于笼统，补简繁英原因。二次重启再验证早期无来源标识的复核失效、手动重置、过期和确认卡退出。10 次申请确认卡，7 次阻断，3 次手动退出。两张预览均未提交，没有真实券商请求、成交或账本改动。独立测试用两条数据库连接并发确认，合成网关仅一次接收。

新增 24 项，专项 1,676 项、全量 2,609 项通过。设计 v217 保留全部 114 条原验收、29 条追溯和 70 项对照。F70 推进到 IMPLEMENTED。仍为 98 VERIFIED、11 IMPLEMENTED、3 IN_PROGRESS、2 BLOCKED，共 16 项未验收，非 BOBBY 为 G05 和 G08。真实部署、订阅和券商待验，严格完成门槛保留。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(execution-|allocation-|wheel-|ibkr-|trade-|collateral-|us-option|taifex|option|public-options|historical-options|alpaca-|desktop-|notification|personal-workspace|bootstrap\.|server-maintenance\.|compatibility-|http-|api-|public-alert|alert-|market-alert|daily-market|public-event|opportunit|watchlist-input\.|render\.|provider|trading-library\.|strategy-|composition\.|research-allocation|library-monitoring|conversation-|personal-workspace|workspace-|account-selection|scope-|chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
