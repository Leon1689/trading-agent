# 数据源接入参考

## IBKR 独立模拟订单工作台（v228）

[启动与复核步骤](validation/ibkr-paper-orders.md)说明单账户订单许可和单独的改价开关。只读入口不授予任何执行权限。选填的 `execution.ibkr.requireSingleAccount: true` 同时约束单一白名单和网关返回的账户范围。

## IBKR 单一模拟账户复核（v227）

[IBKR 本地运行与验证](validation/ibkr-paper-local.md)给出检测、只读工作台和证书设置。新增 `providers.ibkr.paperOnly` 仅在显式开启时要求一个已配置的模拟账户，并在每次读取时复核会话身份。下方通用例子仍按既有方式配置，5000 需换成实际网关端口。

本文说明应用的只读数据源。普通查询使用白名单内的 HTTP GET。[RockFlow 限定只读桥](validation/rockflow-read-bridge.md)对[官方 MCP](https://rockflow.ai/zh-Hans/mcp)主机使用专用 POST，局限于握手、目录校验和固定查询。配置仅从本机应用读取，聊天参数不能改变主机、凭据或账户范围。使用每种数据都需要相应的本次访问许可。只读接入不授予下单、撤单、换汇及账户切换权限。

## 美股历史期权链

在 `providers` 中按需合并下面的配置，省略 `alphavantage` 时关闭此来源。应用重启后进入「对话 → 查询供应商 IV / Greeks / OI → 美股历史期权链」。先开启当次市场数据许可。

```json
{
  "mode": "live",
  "alphavantage": { "access": "DEMO" }
}
```

应用的公开演示只接受 IBM，交易日留空。应用只向 `www.alphavantage.co/query` 发起固定的 `HISTORICAL_OPTIONS` GET。[官方接口说明](https://www.alphavantage.co/documentation/#historical-options)列出默认的上一交易日和指定日期用法。以返回记录的交易日为准。其他标的或指定交易日需单独申请相应权益并遵守[使用条款](https://www.alphavantage.co/terms_of_service/)。有权限时可将上面的 `alphavantage` 对象换成 `{"access":"PERSONAL","apiKeyEnv":"TRADING_AGENT_ALPHA_OPTIONS_KEY"}`，通过专用环境变量注入，聊天和配置文件中不要放密钥。没有配置、订阅不足或额度用尽时停止读取，不回退演示数据。HTTP 成功无法验证订阅。

只解析与标的原根完全匹配的合约。标的使用 1 至 6 位大写字母或数字，首位须为字母。逐项核对到期日、方向和八位千分之一行权价编码。遇到调整根、重复代码、混用交易日或无效报价时拒绝整表。单表上限 25,000 条，默认响应上限 2 MiB，可通过共享的 `limits.maxBytes` 调整。完整表读入后才在本地筛选和分页。翻页沿用同一快照，15 分钟后、刷新后、重启后或密钥变更时须重新查询。

到期日减行情交易日得到剩余日历天数，范围为 0 至 7,300。筛选天数、成交量、未平仓量、挂单量、双边报价和最大价差，或按成交量和未平仓量排序时，须另行允许确定性计算。价差要求双边正报价。可限制结果总数，每页可选 5、10、20 或 50 条。IV、Delta、Gamma、Theta、Vega、Rho 均保留来源文本和缺失状态，未平仓量按张展示。合约乘数、各字段精确时刻及指标倍率待独立核实。结果保留 `PARTIAL`，仅供历史研究，无法据此执行交易。

## 交易所期权日表

在 `providers` 中显式开启 `taifex`，重启后进入「对话 → 查询供应商 IV / Greeks / OI → 公开期权日表」。当次必须允许市场数据。公开数据不需要账户或密钥。示例的 `limits` 供全部只读来源共享，请按需合并。2026-12-13 测到报价文件 4,239,298 字节，超过默认单次 2 MiB，Delta 文件 1,338,499 字节。默认值保持不变。低于原表大小时读取失败，界面不会展示截断链。

```json
{
  "mode": "live",
  "taifex": { "enabled": true },
  "limits": { "maxBytes": 8388608, "timeoutMs": 50000 }
}
```

每轮只向 `openapi.taifex.com.tw/v1` 发两个固定 GET。先读取[每日交易行情](https://data.gov.tw/dataset/11320)，再读取[每日 Delta](https://data.gov.tw/dataset/11321)。筛选条件只在本地使用。按商品代号、到期月份或周别、十进制行权价和买卖权方向匹配，两边都拒绝重复身份。合约标识用于核对，不能用来提交订单。只取一般交易时段，排除盘后及调整型商品。[TXO 合约](https://www.taifex.com.tw/cht/2/tXO)每指数点为新台币 50 元，[标准股票期权](https://www.taifex.com.tw/cht/2/sSO)每张 2,000 股。台积电标准代码 [CDO 对应 2330](https://www.taifex.com.tw/cht/5/sSOFSP)，排除 [CDA 等调整合约](https://www.taifex.com.tw/cht/4/sSFAdjustedInfo)。不将股数视为交割实物或外币金额。

日表报价采用点数，数量采用合约张数，未平仓量记录表内日期，具体观察时刻未知。到期日仅以匹配行的 `ContractSettlementDay` 显示，临时调整另查交易所。剩余日历天按到期日减交易日计算。未匹配的记录保留原始系列，输入日期或天数后会排除这些记录。Delta 表缺少逐行生效时间，[交易所的发布时间说明](https://www.taifex.com.tw/cht/3/optDailyDelta)指出下午可预先揭露次一营业日值。因此保留两次接收时间和独立的未知时间字段，Delta 不换算，不作同日确认。IV、Gamma、Theta、Vega 留空。口径和数据缺失会产生 `PARTIAL`，不证明 OPRA、其他付费权益或券商可交易性。

全部系列先筛选再排序，最后应用数量和分页。双边要求正报价、无停牌标志。最大价差以卖价减买价精确比较。数量从高到低，缺失排最后，同分按到期、行权价和标识排序。默认每页 5 条，最多 50 条。快照从第一张表收取后有效 15 分钟，同一供应商实例只保留最近一次成功读取。刷新会立即作废旧快照，过期、重启和跨商品换页必须手动重读。

臺灣期貨交易所 2026 年，選擇權每日交易行情、選擇權每日Delta值，依[政府資料開放授權條款第1版](https://data.gov.tw/license)提供，須遵守條款方可使用。

## 盘后股票榜单与日总览

在 `providers` 中分别打开需要的来源，保存后重启应用。需要当次市场数据权限，查询只走固定地址的公开 GET。两个开关互相独立，不需要密钥。这里的 `mode` 选择真实来源，日终数据的发布时间和实际延迟仍保持未知。

```json
{
  "mode": "live",
  "twse": { "enabled": true },
  "treasury": { "enabled": true }
}
```

- 「对话 → 市场事件与机会线索 → 上市股票盘后榜单」按交易所名册与成交表交集查询。采用相同的四位证券代码，排除尚未上市、产业代码 91、名称以 -DR 结尾和无有效成交的记录。名册日可能晚于成交日，因此列表只代表本次交集。可按原始名称、代码、行业及成交门槛筛选。股票搜索条件仅用于本地处理。首读获取两张表，之后在同一快照翻页。刷新、其他会话更新同一来源或服务重启后，旧分页需重新读取。
- 按成交笔数、股数、金额（TWD）、涨额、跌额、估算涨幅或估算跌幅排序。涨跌幅用涨跌额除以收盘价与涨跌额之差，再乘 100 并以百分数显示。比较时使用精确分数，展示时保留四位小数。分母不为正或字段缺失时不估算。相同值按证券代码升序排列。涨榜只收正值，跌榜只收负值。日数据不能据此推断盘中价、复权回报或可成交价格。
- 「对话 → 市场总览 → 日总览」分别读取台湾加权指数与[美国财政部平价收益率日曲线](https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?page=0&type=daily_treasury_yield_curve)。利率查询支持 2020 年起至当前年份，取所选年最近的可核实观察日。保留 3 个月及 2、5、10、30 年五列，使用年化百分数，缺值留空。可查阅[财政部曲线方法](https://home.treasury.gov/policy-issues/treasury-borrowing/interest-rate-statistics/treasury-yield-curve-methodology)。
- 观察日使用台北或纽约当地日期。获取时刻使用 UTC。相隔日数按当地日历计算。台北[常规交易时段](https://www.twse.com.tw/en/products/system/trading.html)为 09:00 至 13:30，个别假期、临时安排与交易暂停须另行核实。切勿将相隔日数读作精确的行情延迟。
- 来源为金融監督管理委員會證券期貨局 / 臺灣證券交易所，[上市公司基本資料](https://data.gov.tw/dataset/18419)、[盤後資訊 · 個股日成交資訊](https://data.gov.tw/dataset/11549)和[盤後資訊 · 每日市場成交資訊](https://data.gov.tw/dataset/11672)。页面按数据年份标注来源，使用时须遵守[政府資料開放授權條款第 1 版](https://data.gov.tw/license)。本轮核验年份为 2026 年。

## 公开事件与精确市场查询

在已有 `providers` 中按需合并下列字段。每一项均可单独启用，不需要 API 密钥。沿用受控数据目录并重启。此配置只打开公开资料读取，事件检索仍需要本轮市场数据权限。

```json
{
  "mode": "live",
  "sec": { "enabled": true },
  "federalreserve": { "enabled": true }
}
```

从「对话 → 市场事件与机会线索 → 公开事件索引」选择宏观、行业或公司。公司来源同时核对股票代码和十位 CIK。下面是 `research_market` 单独查询修订申报的输入示例，不能与其他市场研究参数混用。筛选只作用于已取回的数据。

```json
{
  "question": "核对微软已受理的修订报告和最早事件日期",
  "publicEvents": {
    "categories": ["COMPANY"],
    "company": { "symbol": "MSFT", "cik": "0000789019" },
    "filter": { "dateField": "REVISION", "from": "2024-03-01", "to": "2024-03-31" }
  }
}
```

- `MACRO` 与 `INDUSTRY` 分别使用[美联储公开源](https://www.federalreserve.gov/feeds/feeds.htm)中的货币政策和银行与消费者监管公告，每源最多接受 200 条、512 KiB。栏目不能替代广泛的跨行业新闻。发布日期和生效日期分开。
- `COMPANY` 只核对 [SEC 近期申报索引](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)中的 8-K 和 8-K/A，保留最多 500 条，缺失与截断另计。按 [8-K 表格](https://www.sec.gov/files/form8-k.pdf)简述部分条目，未知条目保留编号。发生日只取报告所列最早事件日期。修订按自身受理时刻筛选，不猜测修改的是哪份申报。
- 筛选日期含两端，时间戳使用 UTC，日期字段保持原精度。支持公告发布或申报受理、单独发布、最早事件、修订受理、申报日和受理时刻。无对应字段的记录不进入该类筛选。显示读取耗时和距发布或受理的间隔，数据源延迟未知。点击研究只填写问题草稿，引用到策略仍须独立授权与核对。
- 已启用预测平台读取时，可在预测任务中按市场代码查询单个市场。Kalshi 使用 ticker，Polymarket 使用数字 ID。选定详情逐项核对公开条款及来源，报价时间可能未知。以市场规则为准。未建立钱包或交易权限。

## 配置

下列对象传给 `createProviders`；独立 Pi 应用负责从指定 --home 的本地受控配置加载，不把整个对象发给模型。API 密钥由环境变量读取，配置只保存环境变量名称。未提供的服务返回 `UNCONFIGURED`，不会使用合成数据替补。

在 v3 独立应用中，下列对象放入 `<PI_TRADER_HOME>/config.json` 的 `providers` 字段，而不是替换整个配置文件。默认数据目录为启动目录下 `.pi-trader`，也可显式传 `--home`；完整外层结构参见 [config.example.json](../config.example.json)。保留 `execution.mode="READ_ONLY"` 即可单独配置数据读取。修改后重启 `npm start -- --home <目录>`；读取适配器可用与真实数据授权通过是两项独立验收。旧 Harness 插件路径只用于兼容部署，不是 v3 主路径。

```json
{
  "mode": "live",
  "fmp": { "apiKeyEnv": "FMP_API_KEY" },
  "alpaca": {
    "keyEnv": "ALPACA_API_KEY",
    "secretEnv": "ALPACA_SECRET_KEY",
    "feed": "indicative"
  },
  "ibkr": {
    "baseUrl": "https://localhost:5000/v1/api",
    "accountIds": ["REPLACE_WITH_AUTHORIZED_ACCOUNT"]
  },
  "predict": { "enabled": true },
  "limits": {
    "timeoutMs": 15000,
    "maxBytes": 2097152,
    "maxItems": 5000,
    "maxPages": 5,
    "minIntervalMs": 250
  }
}
```

删除不准备启用的服务配置。示例账户名称是占位值，部署时必须替换为用户指定账户；不能从返回账户列表自动放宽允许范围。IBKR 仅接受 loopback `/v1/api` 地址，登录和二次认证由用户在官方 Gateway 完成。证书必须受 Node 信任；可配置本机受信 CA，代码不支持关闭证书验证。

`limits` 默认值为15秒、2 MiB、100条、5页、250毫秒。跨年度历史研究应显式提高 `maxItems`，上限5000；限制导致截断时 `complete=false`。`timeoutMs`包含排队时间，每个请求有独立取消信号；同源请求排队，IBKR账户、订单、成交端点还遵守每端点至少5秒间隔，其余IBKR请求至少100毫秒。遇到429不自动重试；宿主展示失败并决定下一次用户查询或调度时机。

`capabilities()`报告每个操作的配置状态，`credentialsValidated=false`表示“已填写配置”不等于密钥、订阅或登录已验收。没有任何操作会在构造适配器或读取能力列表时连接账户。

## 应用操作

所有调用使用 `await providers.request(operation, args, { signal })`。下表是应用接口，不是券商原生方法名。

| operation | 输入 | 返回 `data` |
|---|---|---|
| `market.quote` | `symbol` | 报价数组：symbol、十进制字符串price、currency、volume、change、changePercent、asOf、raw |
| `market.history` | `symbol,from,to` | 按交易日升序的 `{date,adjustedClose,volume,symbol}`，来源为股息及拆股调整EOD；不会用普通close替代 |
| `market.news` | 可选symbol、from/to、page、limit | 标题、摘要、出版者、HTTP(S)来源链接、原始发布时间；未带时区的时间保留raw且标准时间为null |
| `market.profile` | `symbol` | 公司资料数组，保留供应商字段 |
| `market.financials` | `symbol,statement,period,limit` | income/balance/cashflow/ratios之一；quarter或annual |
| `market.analysts` | `symbol,kind,period,limit` | ratings为评级共识、targets为目标价共识、estimates为季度或年度预测 |
| `market.screen` | `category,limit` | active/gainers/losers/filter；filter接受sector/industry/country/exchange和文档中实现的数值过滤项 |
| `market.earnings` | `from,to,limit` | 财报日历数组；不是已验证事件风险结论 |
| `market.options` | `symbol,right,from,to,limit,cursor` | Alpaca期权快照候选，CALL/PUT；from/to筛选到期日；返回nextCursor |
| `broker.accounts` | 空对象 | 仅允许列表内的accountId、currency、accountType |
| `broker.snapshot` | `accountId` | summary、分币种cash、positions、orders、executions及coverage |
| `predict.markets` | `platform,limit`；Kalshi可传status/cursor/eventId，Polymarket可传offset/closed/slug | 预测市场卡、结果及价格；不创建钱包或交易 |
| `predict.detail` | `platform,id` | 单市场数组，Kalshi用ticker，Polymarket用数字ID |

日期要求有效的 `YYYY-MM-DD`，数量上限由部署配置决定。股票代码只接受有限字符；不接受任意URL、API路径或HTTP方法。过滤、分页和数据集范围始终属于输出解释的一部分，不把一个分页结果称为全市场扫描。

## 结果与单位

外层返回 `{source,asOf,receivedAt,mode,data,missing,...}`。`asOf`取自源数据而非请求时间；未知为null。`receivedAt`只表示应用收取时间。FMP统一保守标为`delayed`，并注明数据源时间或延迟未获保证；不据接口名称承诺当前用户拥有实时行情权限。Alpaca `indicative`同样标为delayed，`opra` 标记的是请求的行情类型。`mode=live` 不代表用户已核验订阅或已获交易权限。检查 `supplierMetrics.reporting` 中请求来源、响应声明、订阅状态、原始报价时间与成交时间。

历史接口的`complete=true`仅表示本次收到的结果未触及适配器截断条件，不证明交易所日历覆盖完整，也不能识别供应商静默缺失的所有日期。上层回测拒绝`complete=false`、合成数据、跨标的不齐日期和超过支持范围的日频缺口，并保留实际使用日期；完整交易日核验仍须明确交易所日历或调用方提供预期日期。上市时间、假日与停牌不能靠自动补价猜测。

期权快照没有合约交割详情，因此`multiplier`和`deliverables`为null，不能默认100。Greeks保留供应商值，`greekUnits=provider_native_units_unverified`，在单位核验和合约详情补全前不能自动聚合为组合风险；本地定价引擎的已定义单位是另一类数据。成交最后一笔数量不是日成交量，本适配器将`volume`保留null。数据缺失通过`missing`列出，未配置不生成示例报价。

IBKR分币种现金不加总`BASE`换算行，`settledCash`不直接冒认为可用于全部CSP的可用现金。`brokerCostBasis`保持`avgCost`原口径，另给averagePrice；不会覆盖策略N。分页持仓读完后才有`positionsComplete=true`；账户组件不是原子快照，整个结果`complete=false`，必须由上层对账和时间一致性服务继续判断。

订单只覆盖当前券商会话可见范围。成交端点受Gateway当前选中账户及当日加前六日范围限制；结果再按允许账户筛选，历史覆盖始终不完整。空数组不证明完整历史无成交；读取失败返回null与缺失原因，避免把失败显示为零。没有自动更改Gateway选中账户。完整历史、指派、公司行动和费用迟到仍需要独立的对账与补录流程。

预测市场价格使用每1美元二元兑付合约的美元报价，不转成“客观概率”。Kalshi读取`*_dollars`和`*_fp`，不再把这些值除100；Polymarket的序列化outcomes/outcomePrices成对解析。市场规则仅为返回的文本，不代表应用确认结算条件。Polymarket每个结果的bid/ask需要CLOB接口，本版本保留null。卡片url指向对应公开API原始记录，不承诺直接打开交易页面。

## 失败与合成模式

主要错误码：`UNCONFIGURED`、`UNSUPPORTED`、`INVALID_INPUT`、`INVALID_CONFIG`、`ACCOUNT_SCOPE`、`ACCOUNT_UNAVAILABLE`、`AUTH_REQUIRED`、`ACCESS_DENIED`、`RATE_LIMITED`、`UPSTREAM_HTTP`、`UPSTREAM_SCHEMA`、`UPSTREAM_REJECTED`、`RESPONSE_TOO_LARGE`、`UPSTREAM_UNAVAILABLE`、`TIMEOUT`、`ABORTED`。HTTP403不能单独诊断为订阅问题，也可能是区域或访问策略。错误不透传上游正文、URL、头部或原始异常；未确认访问权限时不改用其他域名绕过。

离线演示必须显式设置`mode='synthetic'`和`fixtures`，按操作名注入已准备的结果数据。输出必带`source='explicit_fixture'`、`mode='synthetic'`及“不是行情/账户证据”缺失标记。每次复制结果，调用方不能修改之后的fixture；缺少某操作fixture时报错，真实模式也不会回退到fixture。

工作台持久化合成券商快照时使用`inputAuthority='SYNTHETIC_FIXTURE'`；真实适配器响应使用`BROKER_REPORTED`。两者均不自动写入策略账本，合成结果不会因保存而获得券商事实身份。

## 官方核对与实际验证

接口定位于2026-11-21核对；上游接口或订阅变化需要重新验收。

- [FMP接口目录](https://site.financialmodelingprep.com/developer/docs)定义stable路径和header `apikey`；[股息调整历史](https://site.financialmodelingprep.com/developer/docs/stable/historical-price-eod-dividend-adjusted)用于总回报价格序列。FMP实际付费权益没有测试。
- [Alpaca option chain](https://docs.alpaca.markets/us/reference/optionchain)定义snapshots、分页和opra/indicative。未使用真实密钥请求。
- [IBKR账户及余额说明](https://www.interactivebrokers.com/campus/ibkr-api-page/web-api-trading/)、[分页持仓](https://ibkrcampus.com/docs/web-api/v1/endpoints/portfolio/positions)、[成交范围](https://ibkrcampus.com/docs/web-api/v1/endpoints/order-monitoring/trades)、[速率限制](https://ibkrcampus.com/docs/web-api/v1/pacing-limitations)用于只读路径与覆盖声明；未连接真实或模拟券商账户。
- [Kalshi市场接口](https://docs.kalshi.com/api-reference/market/get-markets)当前指向`external-api.kalshi.com`，字段采用美元/固定小数形式。[Polymarket市场接口](https://docs.polymarket.com/api-reference/markets/list-markets)采用Gamma API。服务可用性与访问权限取决于部署环境；适配器测试不代表目标环境已获得服务访问权限。

`node --test packages/trading/test/providers.test.js`验证只读白名单、请求字段、金额单位、无密钥泄露、账户过滤、分页/覆盖状态、未知值、超时/取消、响应大小与JSON解析限制及明确合成模式。mock传输通过不等于供应商授权和真实数据正确性已经验收。


## 3.3 对话交易入口

新增独立IBKR模拟执行配置和人工确认流程；原查询provider保持只读。配置、订单状态、支持范围和待联调项见[对话交易设计](conversational-trading.md)。请勿将LOCAL_PAPER与券商PAPER混用。

## Personal assistant integration (3.5)

See [personal assistant design](personal-assistant.md) for the complete module graph, data structures, operation scopes, workflow and remaining gaps. The additions reuse the existing runtime, ledger and human-confirmed IBKR paper gateway.


## 美股期权指标与可选合约主档（2026-12-13）

在对话打开“查询供应商 IV / Greeks / OI”，允许本轮市场数据。明确标的、起止到期日、CALL/PUT 和每页条数（1–100）。`research_market` 的 `options` 接受相同条件。单页查询由人选择是否继续读取下一页。跨页排序需同时允许本地计算。普通查询、备兑看涨和现金担保看跌使用同一组来源说明。

[行情快照](https://docs.alpaca.markets/us/reference/optionchain)的 `indicative` 使用经过处理的报价和延迟成交。应用保留请求的 `feedRequested`、响应声明的 `feedReported` 及原始报价与成交时间。响应没有声明时填 null，声明冲突时拒收。订阅须另行核验。`subscriptionVerified` 和 `executionAuthorized` 始终为 false，HTTP 403 单列拒绝访问。

[Alpaca 指标定义](https://alpaca.markets/sdks/python/api_reference/data/models.html#optiongreeks)说明各敏感度的含义。Delta 对应标的价格变化引起的期权价格变化，Gamma 对应标的价格变化引起的 Delta 变化，Theta、Vega、Rho 分别对应时间、波动率、利率变化引起的期权价格变化。原始 IV 和各 Greeks 保留供应商数值。文档未明确的波动率倍率、计息或计日口径及逐项计算时点均记录为未知。收到数据的时刻、报价时间、成交时间和 OI 日期分别记录，禁止用其中一项补齐另一项。系统不会用这些数值自动合计风险。

若需要 OI 和合约条款，在已有 `providers.alpaca` 对象中增加以下可选段。未配置时仅读取行情页。环境变量由用户本机设置，密钥不要写入配置或聊天。

```json
"contractMetadata": {
  "keyEnv": "ALPACA_PAPER_METADATA_KEY",
  "secretEnv": "ALPACA_PAPER_METADATA_SECRET"
}
```

主档仅通过固定 Alpaca Paper 主机发起[合约查询 GET](https://docs.alpaca.markets/us/reference/get-options-contracts)。每个行情页独立读取主档，使用单独的 `page_token`，每页最多 1,000 行，每次主档查询总时限 30 秒，页数受 `providers.limits.maxPages` 限制（默认 5，上限 100）。通用网络超时、体积和撤权限制同时生效。重游标、超限和后页失败使本次主档关联失效。主档缺失时仍可查看已通过校验的行情。界面的逐页统计分别列出检查的报价、匹配数、主档页数和末页状态。读到来源末页无法证明全市场覆盖。

按[请求参数说明](https://alpaca.markets/sdks/python/api_reference/trading/requests.html#getoptioncontractsrequest)请求 `show_deliverables=true`。先按合约代码、标的、到期、方向和精确行权价关联，重复或冲突身份不匹配。[主档字段](https://alpaca.markets/sdks/python/api_reference/trading/models.html#optioncontract)中的乘数、合约大小、股票交割物和 OI 日期分别保留。勾选“仅纳入主档明确的同标的股票合约”时还需有效 ID、有效且可交易、同一股票唯一交割、数量与两个报告值一致、分配为 100% 并明确无延后交收。混合和现金交割不推断。研究条款保存在 `supplierMetrics.reporting.terms`。交易层的乘数和交割物继续为 null，未经核验的合约无法据此自动下单。

[此前的指标验收](validation/supplier-option-metrics.md)和[主档与订阅边界验证](validation/us-option-metadata.md)记录测试范围。后者使用隔离样本，尚未验证个人订阅或实际券商连接。

## 市场总览（S124）

沿用providers.fmp.apiKeyEnv引用，不新增密钥字段或可配置主机。在对话页打开“市场总览”，单独允许市场数据，明确指数和可选利率日期，再刷新。research_market.overview组合内部只读market.overview；该内部操作不是模型工具，也不增加122项历史兼容操作。

仅用/quote、/exchange-market-hours、/treasury-rates固定GET。请求最多4个指数、2个交易所可选、利率范围最多90个日期。来源未提供的订阅延迟保持未知；利率原始数值单位未验证，不自动当百分比或定价输入。没有配置FMP或缺少接口权限时明确不可用。真实源仍需以用户自己的订阅核验，不在测试中使用真实凭据。
