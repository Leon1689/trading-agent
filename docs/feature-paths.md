# 个人功能入口与验收路径

从界面入口查到对应应用服务、HTTP 接口和具体测试。代码链接指向声明所在文件，按显示的函数或组件名称定位。每一项的当前状态以 [验收矩阵](agent-requirements.json) 为准，另见 [状态对照](bobby-coverage.md)。

参考产品证据沿用 2026-12-04 的 S032 和 S033。T 表示当日实测，E 表示看到入口，D 表示官方声明，H 表示历史记录，G 表示缺口或未测。同一项可以有多个标签。这些标签不评价当前程序的完成度。个人范围保留全部 70 项，包括 Pro 候补与未测入口。

本页由 `npm run docs:features` 从 [功能清单](bobby-coverage.json) 与 [原设计第 7 节](agent-design.md) 生成。修改组件、接口或测试时运行 `npm run check:features`。静态校验检查声明、依赖和具名测试，行为结论仍需依据相应版本的运行记录。

| 入口 | 能力 | 参考证据 |
| --- | --- | --- |
| 对话 | [F01 对话首页与推荐入口](#f01) | T/E |
| 对话 | [F02 热点交易/机会卡](#f02) | T/E |
| 对话 | [F03 选股、热点和比较的预置问题](#f03) | H/D |
| 对话 | [F04 股票比较研究](#f04) | T |
| 对话 | [F05 财报与基本面分析](#f05) | T |
| 对话 | [F06 图表和证券卡](#f06) | T |
| 对话 | [F07 股票榜单](#f07) | T/E |
| 对话 | [F08 个股分析详情](#f08) | T/E |
| 对话 | [F09 公司/宏观/行业事件研究](#f09) | T/E |
| 对话 | [F10 财报日历](#f10) | T |
| 持仓简报 | [F11 每日持仓简报](#f11) | E/D |
| 持仓简报 | [F12 持仓风险、集中度和再平衡研究](#f12) | E/D |
| 持仓简报 | [F13 现金、持仓、订单和成交查询](#f13) | H/E/D |
| 对话 | [F14 期权候选/到期/价格查询](#f14) | T |
| 对话 | [F15 供应商 IV、Greeks、OI 等字段](#f15) | G/D |
| 对话 | [F16 自定义 Wheel 成本与 Delta 算术](#f16) | H/T |
| 对话 | [F17 现金担保 Put 资金覆盖](#f17) | T |
| 对话 | [F18 Black–Scholes 价格和 Greeks](#f18) | T/G |
| 对话 | [F19 事件去重和净现金流](#f19) | T |
| 对话 | [F20 导出文件、保存及回读](#f20) | G |
| 对话 | [F21 AI 投资组合卡/权重配置](#f21) | H/D |
| 对话 | [F22 多资产月度再平衡回测](#f22) | H/G |
| 对话 | [F23 复利与计算纠错](#f23) | H |
| 对话 | [F24 AI 组合产品、公开策略与跟投](#f24) | H/D |
| 对话 | [F25 独立 Predict 工作区](#f25) | H/G |
| 对话 | [F26 Polymarket/Kalshi 筛选](#f26) | H/G |
| 对话 | [F27 预测市场对话研究与卡片](#f27) | H/T |
| 对话 | [F28 预测结果展开/价格阶梯/外链](#f28) | H |
| 对话 | [F29 预测市场 Watchlist](#f29) | H |
| 收件箱 | [F30 预测价格提醒](#f30) | H/G |
| 收件箱 | [F31 通知中心](#f31) | T/E |
| 对话 | [F32 自然语言订单预览与人工确认](#f32) | T |
| 对话 | [F33 修改待确认订单参数](#f33) | H/G |
| 对话 | [F34 止盈止损、条件规则、复杂订单](#f34) | T/E/D |
| 收件箱 | [F35 实盘下单、撤单、换汇、实盘跟投](#f35) | D/G |
| 对话 | [F36 多轮对话与上下文](#f36) | T |
| 对话 | [F37 聊天持久保存与刷新回读](#f37) | T/H |
| 对话 | [F38 会话重命名](#f38) | T |
| 对话 | [F39 聊天/策略/通知统一搜索](#f39) | T/E |
| 对话 | [F40 置顶、取消置顶、删除](#f40) | E/H |
| 对话 | [F41 消息复制、编辑、赞踩、反馈、分享](#f41) | E |
| 对话 | [F42 文件和图片输入](#f42) | T/E/G |
| 对话 | [F43 English/简体/繁体](#f43) | T/E |
| 对话 | [F44 Pro 与订阅管理](#f44) | D/E |
| 对话 | [F45 账户资料、关联、退出、删除](#f45) | E |
| 对话 | [F46 手机应用与语音](#f46) | D/E |
| 对话 | [F47 自然语言策略需求澄清](#f47) | T |
| 对话 | [F48 原生策略卡、保存与规则版本](#f48) | T |
| 对话 | [F49 4 类、13 个事件/技术策略模板](#f49) | T/E |
| 对话 | [F50 策略信号与定时检查配置](#f50) | E |
| 对话 | [F51 仓位上限与回撤暂停线](#f51) | E/G |
| 对话 | [F52 模拟运行、配额与状态管理](#f52) | T/E |
| 对话 | [F53 原生策略默认历史回测](#f53) | T/G |
| 对话 | [F54 策略编辑/修订与删除入口](#f54) | T/E |
| 对话 | [F55 对话中的策略列表与状态](#f55) | T/E |
| 持仓简报 | [F56 多券商连接](#f56) | E |
| 持仓简报 | [F57 多账户选择及能力标识](#f57) | E |
| 持仓简报 | [F58 跨券商资产合并视图](#f58) | T/E |
| 持仓简报 | [F59 金额隐私与持仓展开](#f59) | T |
| 对话 | [F60 Arena 榜单与分页](#f60) | T/E |
| 对话 | [F61 Arena 策略详情与收益切换](#f61) | T |
| 对话 | [F62 Arena 关注/取消关注](#f62) | T |
| 对话 | [F63 市场总览与延迟提示](#f63) | E |
| 对话 | [F64 预测市场成交热度与 24h 异动](#f64) | T |
| 对话 | [F65 从事件/市场观点进入策略](#f65) | E |
| 持仓简报 | [F66 策略转实盘的资金与暂停线](#f66) | E |
| 持仓简报 | [F67 Pro 的 10 个并行策略](#f67) | D/G |
| 持仓简报 | [F68 Pro 的跨策略权重与定期再平衡](#f68) | D/G |
| 对话 | [F69 Pro 的交易习惯与偏好记忆](#f69) | D/G |
| 持仓简报 | [F70 Pro 的仓位/止损/频率约束内执行](#f70) | D/G |

## F01

**对话首页与推荐入口**　T/E

对话 › 推荐问题 › 编辑草稿，直接提问、连续讨论与来源卡

根据所选账户和上下文填入可编辑问题。点击建议不发起请求，用户另行发送后才启动轮次。 DeepSeek 对话首页可直接讨论、查资料和追问，建议只填入草稿。两轮真实公开研究均调取对应工具并回答。

- 界面组件　[`QuestionPresets`](../apps/web/src/features/chat/QuestionPresets.tsx)、[`ChatFeature`](../apps/web/src/features/chat/ChatFeature.tsx)、[`DiscussionTitle`](../apps/web/src/features/chat/Discussion.tsx)、[`DiscussionPrompts`](../apps/web/src/features/chat/Discussion.tsx)、[`ReplyText`](../apps/web/src/features/chat/ReplyText.tsx)
- 应用服务　[`start`](../packages/application/src/chat-jobs.ts)、[`companyResearch`](../packages/application/src/company-brief.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/chats/:id/turns`
- 原验收条件　对话作为默认首页，研究、持仓和策略建议有上下文明确的入口，不依赖填写接口表单。
- 关联行为测试
  - [research presets preserve explicit user conditions without supplying financial defaults or granting scopes](../apps/web/test/question-presets.test.js)
  - [account-scoped questions retain exact selected identifier and no selection invents no account](../apps/web/test/question-presets.test.js)
  - [cold standalone launch advertises DeepSeek, never sends a prompt and never persists the synthetic credential](../apps/trading-agent/test/deepseek-workbench.test.js)
  - [model reserves the last request for a public research response and restores tools next turn](../packages/trading/test/pi-session-runtime.test.js)
  - [an annual report needs no model-generated period or CIK and is tied to exactly two public observations](../packages/trading/test/company-brief.test.js)

## F02

**热点交易/机会卡**　T/E

对话 › 市场事件与机会线索 › 公开事件索引 › 核对来源并研究或引用到策略草案

美联储两类公告与 SEC 近期 8-K 索引已做公开来源复验。标的、原文和日期随引用进入未发送的问题或未保存的策略预览。独立显示发布时间间隔、读取耗时和未知数据源延迟。

- 界面组件　[`MarketOpportunities`](../apps/web/src/features/chat/MarketOpportunities.tsx)、[`ResearchStrategyDraft`](../apps/web/src/features/chat/research/ResearchStrategyDraft.tsx)、[`PublicEvents`](../apps/web/src/features/chat/PublicEvents.tsx)、[`eventReference`](../apps/web/src/features/chat/public-event-labels.ts)、[`eventPrompt`](../apps/web/src/features/chat/public-event-labels.ts)、[`ResearchReferenceDraft`](../apps/web/src/features/chat/research/ResearchStrategyDraft.tsx)
- 应用服务　[`researchMarket`](../packages/application/src/tasks/market-research.ts)、[`designStrategy`](../packages/application/src/tasks/strategy.ts)、[`researchPublicEvents`](../packages/application/src/public-events.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/research_market`、`POST /api/tasks/design_strategy`
- 原验收条件　按真实来源生成事件/机会卡，显示标的、事件时间、来源和延迟；点击进入研究或策略草案，不自动交易。
- 关联行为测试
  - [opportunity cards retain source identity, separate publication age from latency and deduplicate only the same source event](../apps/web/test/opportunity-cards.test.js)
  - [card rendering escapes source text and exposes symbols, raw time, uncertainty and research-only actions](../apps/web/test/opportunity-render.test.js)
  - [two distinct Board channels have allowlisted GETs, no credential and no synthesized effective date](../packages/trading/test/public-events.test.js)
  - [recent disclosure identity, filing, earliest event and amendment remain independent of publication](../packages/trading/test/public-events.test.js)
  - [market scope, exclusive requests, missing feeds and untrusted fixture modes are handled independently](../packages/trading/test/public-events.test.js)
  - [one failed feed leaves other verified sources available and never substitutes samples](../packages/trading/test/public-events.test.js)
  - [public index Hono boundary rejects missing credentials, wrong permissions and mixed tasks before any source call](../apps/api/test/public-events.test.js)
  - [event Hono task returns authoritative dates from separate operations, keeps search local and never submits](../apps/api/test/public-events.test.js)
  - [public event cards search all columns, preserve categories, and sort by publication or acceptance instead of occurrence](../apps/web/test/public-events.test.js)
  - [public results link only verified endpoints, escape source text and refuse relabeled or malformed records](../apps/web/test/public-events.test.js)
  - [unsent research and strategy references retain source, date precision, acceptance, amendment uncertainty and no default parameters](../apps/web/test/public-events.test.js)
  - [elapsed times and topic hints are separate from source delivery latency in all three languages](../apps/web/test/public-events.test.js)
  - [draft guidance changes language while arbitrary issuer statements and source wording remain intact](../apps/web/test/public-events.test.js)

## F03

**选股、热点和比较的预置问题**　H/D

对话 › 推荐问题 › 选股、热点或比较，首页问题草稿

预置问题只提供条件草稿，保留用户输入。发送后需要已配置的模型或另行选择确定性任务。 财报、公告与成本解释可以从首页填入可编辑问题，保留原选股、热点与比较入口。

- 界面组件　[`QuestionPresets`](../apps/web/src/features/chat/QuestionPresets.tsx)、[`appendQuestionPreset`](../apps/web/src/features/chat/question-presets.ts)、[`DiscussionPrompts`](../apps/web/src/features/chat/Discussion.tsx)
- 应用服务　[`start`](../packages/application/src/chat-jobs.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/chats/:id/turns`
- 原验收条件　提供选股、热点、比较预置任务，可修改条件并说明筛选依据；不是硬编码样例结果。
- 关联行为测试
  - [research presets preserve explicit user conditions without supplying financial defaults or granting scopes](../apps/web/test/question-presets.test.js)

## F04

**股票比较研究**　T

对话 › 打开财报比较 › 统一报告期与币种 › 读取并比较财报

同一期间的股票比较经三家 SEC 年报、两家合成估值输入与独立本地模型核验。保留情景标签、币种与时点、原始申报及风险归属。仅研究，未核实外部报价。

- 界面组件　[`TaskWorkbench`](../apps/web/src/features/chat/TaskWorkbench.tsx)、[`FinancialComparisonReport`](../apps/web/src/features/chat/research/FinancialComparisonReport.tsx)、[`FilingsWorkbench`](../apps/web/src/features/chat/FilingsWorkbench.tsx)、[`FilingAnalysis`](../apps/web/src/features/chat/research/FilingAnalysis.tsx)、[`FilingReply`](../apps/web/src/features/chat/FilingReply.tsx)
- 应用服务　[`researchMarket`](../packages/application/src/tasks/market-research.ts)、[`compareFinancialSources`](../packages/application/src/financial-comparison.ts)、[`researchFilings`](../packages/application/src/filing-research.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/research_market`
- 原验收条件　比较两只及多只股票的同期间财务、估值、风险并给原始出处；币种或期间不一致必须提示。
- 关联行为测试
  - [comparison preserves reported decimals, units, provenance and independently grouped currencies for multiple stocks](../packages/trading/test/financial-comparison.test.js)
  - [research task produces fixed comparison from explicitly requested sources without compute, broker or order authority](../packages/trading/test/financial-comparison.test.js)
  - [comparison locales preserve raw ratios, time, source and explicit conflicts without inventing risk judgements](../apps/web/test/financial-comparison.test.js)
  - [filing comparison requires the same instant for all issuers, keeps time zones and never sends scenarios upstream](../packages/trading/test/filings.test.js)
  - [filing valuation separates non-annual, foreign, earlier, future and nonpositive denominators from comparable multiples](../packages/trading/test/filings.test.js)
  - [public filing Hono preserves all issuers and raw source times without exposing valuations upstream or writing orders](../apps/api/test/filings.test.js)
  - [filing browser rejects cross-query responses, inconsistent statuses and write effects](../apps/web/test/filings.test.js)
  - [filing follow-up excludes untrusted issuer labels, arbitrary upstream text and empty matches](../apps/web/test/filings.test.js)
  - [filing result rejects mismatched issuers, phantom values, links, ratio order, timestamps and execution flags](../packages/trading/test/filings.test.js)
  - [filing form pads CIK and preserves decimal strings, selected accession, offsets and nondefault currencies](../apps/web/test/filings.test.js)
  - [filing query keeps exact dates, unique issuers and positive time-stamped market cap scenarios](../packages/trading/test/filings.test.js)
  - [filing reply catches a cross-issuer ratio on a missing balance and preserves the unmodified model text in three locales](../apps/web/test/filings.test.js)
  - [filing arithmetic guard rejects substituted values even when the ratio status and units remain correct](../packages/trading/test/filings.test.js)
  - [filing follow-up flags a substituted numerator even when every six-place quote matches](../apps/web/test/filings.test.js)
  - [filing quote checks recognise isolated bold issuer headings and stop at unrelated labels](../apps/web/test/filings.test.js)

## F05

**财报与基本面分析**　T

对话 › 打开财报比较 › 统一报告期与币种 › 读取并比较财报，直接询问年报、季报并核对出处

同一申报的三张报表、盈利与流动性比率、告警、原始出处及检索时点。已核对三家公司的公开 SEC 年报，缺项、重复和修订不自动补值。限近期美股 US GAAP 标准标签。 年报、季报、最近申报分别核对 SEC 主体、期间与申报编号。季度数据缺失时不混用年初至今数据。目录访问受限时可以用已核实的 CIK。

- 界面组件　[`ResearchFields`](../apps/web/src/features/chat/research/ResearchFields.tsx)、[`SecurityCard`](../apps/web/src/features/chat/research/SecurityCard.tsx)、[`FinancialComparison`](../apps/web/src/features/chat/research/FinancialComparison.tsx)、[`FilingsWorkbench`](../apps/web/src/features/chat/FilingsWorkbench.tsx)、[`FilingAnalysis`](../apps/web/src/features/chat/research/FilingAnalysis.tsx)、[`EvidenceLabel`](../apps/web/src/features/chat/Discussion.tsx)
- 应用服务　[`researchMarket`](../packages/application/src/tasks/market-research.ts)、[`researchFilings`](../packages/application/src/filing-research.ts)、[`companyResearch`](../packages/application/src/company-brief.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/research_market`
- 原验收条件　支持财报、三表、盈利与风险研究，标明报告期、检索时间和来源；无数据不编造。
- 关联行为测试
  - [research displays all statements with period/currency, rejects unsafe links and keeps unavailable values explicit](../apps/web/test/render.test.js)
  - [foreign or missing symbol, invalid dates and missing currency never populate a comparison](../packages/trading/test/financial-comparison.test.js)
  - [filing provider keeps exact raw decimal lexemes and ties the filing to issuer, accepted time and row number](../packages/trading/test/filings.test.js)
  - [filing amendment selection requires an explicit accession and does not backfill from the base report](../packages/trading/test/filings.test.js)
  - [filing cells distinguish absent, wrong units, dates, conflicting tags, duplicate observations and malformed values](../packages/trading/test/filings.test.js)
  - [filing measures use exact signed arithmetic, six-place half-up ratios and do not substitute zero for missing facts](../packages/trading/test/filings.test.js)
  - [filing React keeps exact source evidence, comparisons, missing values and risks in three languages](../apps/web/test/filings.test.js)
  - [public filing Hono route checks auth, CSRF, both scopes, strict fields and exclusivity before any data access](../apps/api/test/filings.test.js)
  - [an annual report needs no model-generated period or CIK and is tied to exactly two public observations](../packages/trading/test/company-brief.test.js)
  - [latest filing refuses amendments, missing matches, future acceptances, issuer and year mismatches](../packages/trading/test/company-brief.test.js)
  - [unlisted ticker discovery uses one public directory and revalidates the symbol with the same SEC accession](../packages/trading/test/company-brief.test.js)
  - [an unavailable issuer directory does not guess a business, skip cancellation, or dispatch a disabled read](../packages/trading/test/company-brief.test.js)

## F06

**图表和证券卡**　T

对话 › 证券研究或历史回测 › 结果图表与数据表，证券成本卡

价格、财务和回测共享图表与数据表口径，财务披露冲突留空，可复核原始值。 个股卡保留券商快照的原值和单位，另呈现个人名义与实际成本。股数不一致会提示。

- 界面组件　[`Financials`](../apps/web/src/features/chat/research/SecurityCharts.tsx)、[`SeriesChart`](../apps/web/src/shared/SeriesChart.tsx)、[`EquityCurve`](../apps/web/src/shared/task-cards.tsx)、[`StockCostCard`](../apps/web/src/features/positions/StockCostCard.tsx)
- 应用服务　[`researchMarket`](../packages/application/src/tasks/market-research.ts)、[`backtestStrategy`](../packages/application/src/tasks/backtest.ts)、[`readStockCosts`](../packages/application/src/stock-cost-report.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/research_market`、`POST /api/tasks/backtest_strategy`、`POST /api/human/stock-costs/view`
- 原验收条件　证券卡及价格/财务/回测图支持指标与区间选择、放大及数据表；图与表共享时点和单位。
- 关联行为测试
  - [ambiguous financial periods preserve disclosure provenance and blank every measure, regardless of arrival order](../apps/web/test/security-charts.test.js)
  - [equity charts preserve rule value and portfolio equity conventions without turning missing observations into zero](../apps/web/test/strategy-workflow-render.test.js)
  - [saved broker per-share amount stays separate from adjusted cost and account-scoped share mismatches remain visible](../apps/api/test/stock-costs.test.js)

## F07

**股票榜单**　T/E

对话 › 市场事件与机会线索 › 上市股票盘后榜单

TWSE 盘后成交与上市名册按代码匹配，七种指标排序、原值筛选及同一快照分页。涨跌幅为估算。显示名册日期、成交日期、缺项与来源。

- 界面组件　[`MarketOpportunities`](../apps/web/src/features/chat/MarketOpportunities.tsx)、[`DailyData`](../apps/web/src/features/chat/DailyData.tsx)、[`DailyReportView`](../apps/web/src/features/chat/research/DailyReport.tsx)
- 应用服务　[`researchMarket`](../packages/application/src/tasks/market-research.ts)、[`researchDaily`](../packages/application/src/daily-market.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/research_market`
- 原验收条件　支持活跃、成交、涨跌榜及筛选分页，声明排序口径和时点，不声称复制专有评分。
- 关联行为测试
  - [screen cards preserve ranking context without guessing prices, timestamps or buy signals](../apps/web/test/opportunity-cards.test.js)
  - [catalog inputs route through actual providers for screen, analysts, ratios and cursor filters](../packages/trading/test/service.test.js)
  - [stock board matches listing dates to one Taiwan session, excludes unknown products and keeps the master private](../packages/trading/test/daily-market.test.js)
  - [one immutable daily snapshot supports seven precise orders, code ties, filters and stable rank across pages](../packages/trading/test/daily-market.test.js)
  - [stock deltas sort as fractions before rounding and skip nonpositive reference prices without float coercion](../packages/trading/test/daily-market.test.js)
  - [report validation rejects fabricated moves, incompatible order, page count, source records and snapshot ids](../packages/trading/test/daily-market.test.js)
  - [missing closes, zero shares and partial turnover are reported, never filled from other fields](../packages/trading/test/daily-market.test.js)
  - [duplicate or mixed sessions, malformed source fields, future dates and overflows isolate the board](../packages/trading/test/daily-market.test.js)
  - [refresh expires old pages and restarts do not refetch on a snapshot miss](../packages/trading/test/daily-market.test.js)
  - [concurrent refresh, cancellation and mutation cannot overwrite the newest completed page](../packages/trading/test/daily-market.test.js)
  - [dates use civil calendars at the named exchange and rate source even when UTC differs](../packages/trading/test/daily-market.test.js)
  - [unverified, synthetic or mismatched market port data cannot supply an apparently current overview or stock page](../packages/trading/test/daily-market.test.js)
  - [daily research requires market scope, a single purpose and constrained page, quantity, year and source inputs](../packages/trading/test/daily-market.test.js)
  - [daily filters retain large integer strings and bind the selected ranking, page and snapshot](../apps/web/test/daily-market.test.js)
  - [ranked rows include provenance, units, exact quantities, method and licence in each locale](../apps/web/test/daily-market.test.js)
  - [daily market HTTP routes deny missing authentication, forbidden input and cross-purpose claims before reads](../apps/api/test/daily-market.test.js)
  - [daily market API delivers only the filtered page, advances by snapshot and never sends filter data upstream](../apps/api/test/daily-market.test.js)

## F08

**个股分析详情**　T/E

对话 › 研究与交易任务 › 证券研究 › 证券卡 › 打开个股详情，个股实际成本与期权收支

证券卡可切换基本面、技术面、估值、事件和风险。追问由本人预览发送，保留所选期间与来源限制，不授权下单。 个股详情、单一股票研究和本机查看请求可直接核对个人成本。受确认归属和隐藏金额设置约束。

- 界面组件　[`ResearchResult`](../apps/web/src/features/chat/research/ResearchResult.tsx)、[`SecurityCard`](../apps/web/src/features/chat/research/SecurityCard.tsx)、[`SecurityReview`](../apps/web/src/features/chat/research/SecurityReview.tsx)、[`SecurityReviewView`](../apps/web/src/features/chat/research/SecurityReviewView.tsx)、[`ChatFeature`](../apps/web/src/features/chat/ChatFeature.tsx)、[`StockCostWorkspace`](../apps/web/src/features/positions/StockCostWorkspace.tsx)、[`CostForDiscussion`](../apps/web/src/features/positions/StockCostWorkspace.tsx)
- 应用服务　[`researchMarket`](../packages/application/src/tasks/market-research.ts)、[`reviewSecurity`](../packages/application/src/security-review.ts)、[`createMarketResearchTask`](../packages/application/src/tasks/market-research.ts)、[`readStockCosts`](../packages/application/src/stock-cost-report.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/research_market`、`POST /api/human/stock-costs/view`
- 原验收条件　从证券卡进入基本面、技术面、估值、事件与风险详情，并可继续对话。
- 关联行为测试
  - [security views translate labels without blending currencies, rewriting raw strings or filling unknown prices](../apps/web/test/language-market-overview.test.js)
  - [SMA/EMA seeded windows, Wilder RSI and MACD expose warmup instead of zeros](../packages/trading/test/research-features.test.js)
  - [security detail reads all eight stable adapter paths with synthetic GETs and retains incomplete upstream coverage](../packages/trading/test/security-review.test.js)
  - [security detail computes risk on adjacent observed closes only and respects all warm-up windows](../packages/trading/test/security-review.test.js)
  - [security detail Hono keeps source metadata, period, precise numeric text, separate symbols and empty inputs across the real task composition](../apps/api/test/security-review.test.js)
  - [security review follow-up selects facts only for the current tab and filing, excluding hostile text, credentials and unrelated quotes](../apps/web/test/security-review.test.js)
  - [standalone journal binds only a human-declared local book. Automatic per-symbol projection is independent from model and account reads](../apps/api/test/stock-costs.test.js)
  - [PAPER needs current matching selection and binding. A cost view never captures an account snapshot](../apps/api/test/stock-costs.test.js)
  - [a personal cost request returns only a local display instruction, never an account lookup or private amounts](../packages/trading/test/company-brief.test.js)

## F09

**公司/宏观/行业事件研究**　T/E

对话 › 市场事件与机会线索 › 公开事件索引 › 勾选栏目并检索发生、发布、申报或修订日期，追问最近的公司披露

按美联储来源区分宏观货币政策与银行业监管，以 SEC 近期 8-K 和修订覆盖公司事件。保留受理时刻、最早事件日期和缺失项，未核实的原申报不自动关联。 真实追问独立检索最近 365 天的 SEC 公司披露。以可见索引、日期与原文定位为限。

- 界面组件　[`MarketOpportunities`](../apps/web/src/features/chat/MarketOpportunities.tsx)、[`News`](../apps/web/src/features/chat/research/ResearchDataViews.tsx)、[`PublicEvents`](../apps/web/src/features/chat/PublicEvents.tsx)、[`PublicEventResults`](../apps/web/src/features/chat/PublicEvents.tsx)、[`publicCards`](../apps/web/src/features/chat/public-event-labels.ts)、[`EvidenceLabel`](../apps/web/src/features/chat/Discussion.tsx)
- 应用服务　[`researchMarket`](../packages/application/src/tasks/market-research.ts)、[`researchPublicEvents`](../packages/application/src/public-events.ts)、[`companyResearch`](../packages/application/src/company-brief.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/research_market`
- 原验收条件　提供宏观、行业、公司事件分类、检索和来源核验，保留发布/发生/修订时间与不确定性。
- 关联行为测试
  - [opportunity cards retain source identity, separate publication age from latency and deduplicate only the same source event](../apps/web/test/opportunity-cards.test.js)
  - [news cards classify with explicit heuristics and remove identical stable duplicates](../packages/trading/test/research-features.test.js)
  - [conflicting news identity, future timestamps and unsafe links are never hidden](../packages/trading/test/research-features.test.js)
  - [policy and issuer operations require explicit independent enablement and reject unrequested network features before access](../packages/trading/test/public-events.test.js)
  - [two distinct Board channels have allowlisted GETs, no credential and no synthesized effective date](../packages/trading/test/public-events.test.js)
  - [flat RSS requires well-formed, unique, unambiguous and bounded fields, XML entities and UTF-8](../packages/trading/test/public-events.test.js)
  - [recent disclosure identity, filing, earliest event and amendment remain independent of publication](../packages/trading/test/public-events.test.js)
  - [issuer mismatch, duplicate accession, and uneven recent filing arrays cannot return official cards](../packages/trading/test/public-events.test.js)
  - [unsafe filenames, malformed item codes and unusable dates count as gaps, never as events](../packages/trading/test/public-events.test.js)
  - [response binding rejects mismatched issuer, category, URL, source and invented as-of time or revision](../packages/trading/test/public-events.test.js)
  - [event searches require strict categories and a company identity only for issuer queries](../packages/trading/test/public-events.test.js)
  - [market scope, exclusive requests, missing feeds and untrusted fixture modes are handled independently](../packages/trading/test/public-events.test.js)
  - [one failed feed leaves other verified sources available and never substitutes samples](../packages/trading/test/public-events.test.js)
  - [same-day and amended filings remain separate on both sides of inclusive date windows](../packages/trading/test/public-events.test.js)
  - [task search accepts multiple literal terms, item codes and labels and preserves exclusion counts for the agent](../packages/trading/test/public-events.test.js)
  - [public task output cannot be relabeled for a different category, source query or search condition](../packages/trading/test/public-events.test.js)
  - [cancellation between public categories prevents later source reads](../packages/trading/test/public-events.test.js)
  - [public index Hono boundary rejects missing credentials, wrong permissions and mixed tasks before any source call](../apps/api/test/public-events.test.js)
  - [event Hono task returns authoritative dates from separate operations, keeps search local and never submits](../apps/api/test/public-events.test.js)
  - [public event cards search all columns, preserve categories, and sort by publication or acceptance instead of occurrence](../apps/web/test/public-events.test.js)
  - [public results link only verified endpoints, escape source text and refuse relabeled or malformed records](../apps/web/test/public-events.test.js)
  - [unsent research and strategy references retain source, date precision, acceptance, amendment uncertainty and no default parameters](../apps/web/test/public-events.test.js)
  - [elapsed times and topic hints are separate from source delivery latency in all three languages](../apps/web/test/public-events.test.js)
  - [draft guidance changes language while arbitrary issuer statements and source wording remain intact](../apps/web/test/public-events.test.js)
  - [multiple requests for the same company period reuse only the current turn public lookup, still count budget](../packages/trading/test/company-brief.test.js)
  - [a truncated follow-up with no text never reuses the prior turn as an answer](../packages/trading/test/pi-session-runtime.test.js)

## F10

**财报日历**　T

对话 › 财报日历 › 日历范围与同范围刷新

按日期、展示时区和标的核对财报，保留未知时段和修订。来源页空白不证明无事件，仅在完整文件声明范围内区分无事件。

- 界面组件　[`EarningsCalendarWorkbench`](../apps/web/src/features/chat/EarningsCalendarWorkbench.tsx)、[`EarningsCalendarView`](../apps/web/src/features/chat/research/EarningsCalendarView.tsx)、[`EarningsFilePicker`](../apps/web/src/features/chat/EarningsFilePicker.tsx)、[`EarningsChanges`](../apps/web/src/features/chat/research/EarningsChanges.tsx)
- 应用服务　[`earningsCalendarReport`](../packages/application/src/earnings-calendar.ts)、[`researchMarket`](../packages/application/src/tasks/market-research.ts)、[`declaredEarningsCalendar`](../packages/application/src/earnings-snapshot.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/research_market`、`GET /api/files`
- 原验收条件　财报日历按日期、时区及标的切换；空数据与确无事件分开，变更可刷新。
- 关联行为测试
  - [calendar keeps source dates fixed across timezones, exact text, zero, unknowns and same-date revisions](../packages/trading/test/earnings-calendar.test.js)
  - [calendar unavailable/empty/no-match are distinct and malformed reports cannot claim known absence](../apps/web/test/earnings-calendar.test.js)
  - [earnings civil time resolves explicit offsets and named zones without inferring a time for labels or DST gaps and folds](../packages/trading/test/earnings-calendar.test.js)
  - [earnings file scope ties exact no-event claims to one indexed source, symbols, range, coverage and as-of instant](../packages/trading/test/earnings-calendar.test.js)
  - [earnings source page slices honor a tighter deployment cap, bind content and never skip rows between local segments](../packages/trading/test/earnings-calendar.test.js)
  - [earnings changed source page, stale cursor and date mismatch stop continuation until the user restarts from the top](../packages/trading/test/earnings-calendar.test.js)
  - [earnings file Hono reads an explicitly imported complete range without a market provider, raw file content or write effects](../apps/api/test/earnings-source.test.js)
  - [earnings refresh maps calendar changes by stable event, including shifted dates, missing rows, duplicate IDs and degraded timestamps](../apps/web/test/earnings-calendar.test.js)

## F11

**每日持仓简报**　E/D

持仓简报 › 选择账户和快照 › 报告与收益贡献，收件箱 › 定时任务，股票实际成本

读取固定快照，独立导入贡献数据并显式配置通知。外部收益和定时事件的完整闭环待验。 持仓简报增加按股票重算的个人实际成本卡。数据来自当前已确认账本和可选固定快照。

- 界面组件　[`PortfolioBrief`](../apps/web/src/features/positions/PortfolioBrief.tsx)、[`HoldingsReportReader`](../apps/web/src/features/positions/HoldingsReport.tsx)、[`HoldingsContributionImport`](../apps/web/src/features/positions/HoldingsContribution.tsx)、[`MonitoringPanel`](../apps/web/src/features/inbox/MonitoringPanel.tsx)、[`DailyAttributionView`](../apps/web/src/features/positions/DailyAttributionView.tsx)、[`StockCostPanel`](../apps/web/src/features/positions/StockCostPanel.tsx)
- 应用服务　[`preparePortfolioBrief`](../packages/application/src/tasks/portfolio-brief.ts)、[`import`](../packages/application/src/holdings-contribution.ts)、[`configure`](../packages/application/src/assistant-jobs.ts)、[`dailyAttribution`](../packages/application/src/daily-attribution.ts)、[`readStockCosts`](../packages/application/src/stock-cost-report.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/prepare_portfolio_brief`、`POST /api/positions/reports/:id/read`、`POST /api/positions/reports/:id/contributions`、`POST /api/monitoring/jobs`、`POST /api/monitoring/jobs/:id/run`、`POST /api/human/stock-costs/view`
- 原验收条件　基于授权账户固定快照生成每日简报，解释收益贡献、事件和下一步待办；通知周期显式配置。
- 关联行为测试
  - [daily briefing HTTP validates calendar input, identity, private grants and CSRF without trading access](../apps/api/test/holdings-report.test.js)
  - [brief shows fixed source evidence, missing daily returns and safe research links without order controls](../apps/web/test/holdings-report.test.js)
  - [daily calendar uses the requested zone and chooses a strictly future minute](../packages/trading/test/daily-schedule.test.js)
  - [authenticated daily report pins complete evidence, sources and calendar delivery across restart without another broker call](../apps/api/test/daily-attribution.test.js)
  - [PAPER needs current matching selection and binding. A cost view never captures an account snapshot](../apps/api/test/stock-costs.test.js)
  - [saved broker per-share amount stays separate from adjusted cost and account-scoped share mismatches remain visible](../apps/api/test/stock-costs.test.js)

## F12

**持仓风险、集中度和再平衡研究**　E/D

持仓简报 › 固定快照 › 穿透敞口与再平衡研究

重叠敞口需明确映射，汇率需方向和时点。只生成研究提案，真实跨币种组合待验。

- 界面组件　[`PortfolioExposureWorkbench`](../apps/web/src/features/positions/PortfolioExposureWorkbench.tsx)、[`RebalanceWorkbench`](../apps/web/src/features/positions/RebalanceWorkbench.tsx)、[`AccountRiskView`](../apps/web/src/features/positions/AccountRiskView.tsx)
- 应用服务　[`analyzePortfolioExposure`](../packages/application/src/portfolio-exposure.ts)、[`researchMarket`](../packages/application/src/tasks/market-research.ts)、[`includeAccountRisk`](../packages/application/src/account-risk.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/research_market`、`POST /api/positions/statement-comparison`、`POST /api/tasks/prepare_portfolio_brief`
- 原验收条件　计算重复敞口、集中度、风险及再平衡建议；跨币种使用明确FX时间，提案不直接改变仓位。
- 关联行为测试
  - [explicit identity combines direct and ETF exposures using directed timestamped FX, without mutation](../packages/trading/test/portfolio-exposure.test.js)
  - [workbench starts with no implicit values or grants, explains explicit metadata and does not fetch on render](../apps/web/test/portfolio-exposure.test.js)
  - [rebalance sells before buying, pays actual planned fees and preserves total equity](../packages/trading/test/research-features.test.js)
  - [account risk Hono ties ETF and normalized delta to immutable rows, survives restart and loses proposals on revocation](../apps/api/test/account-comparison.test.js)

## F13

**现金、持仓、订单和成交查询**　H/E/D

持仓简报 › 选择账户与快照 › 现金、持仓、委托、成交及来源 / 收件箱 › 原单复查

分别呈现账户资料与本机仿真。券商订单和成交完整性取决于只读授权及真实回执，待验。 S268 IBKR 单一 PAPER 账户已核对资金字段、持仓分页、可见委托、近期成交和页面撤权。非空记录及完整对账待验。 S270 强制刷新委托缓存首次为空时只读复查一次，拒绝冲突的账户、订单和客户引用。非空历史及完整对账待验。 S274 单笔查询保留未激活原单的实报数量。详情不符、不可用或未启用时不推测原因。成交与结算仍需外部证据。 S275 重连后独立核对唯一模拟账户、原单和可见成交。空列表保留未知，单笔复查缺失不构成委托终态。

- 界面组件　[`PositionsFeature`](../apps/web/src/features/positions/PositionsFeature.tsx)、[`PortfolioBrief`](../apps/web/src/features/positions/PortfolioBrief.tsx)、[`LocalPaperWorkspace`](../apps/web/src/features/positions/LocalPaperWorkspace.tsx)、[`AccountActivityPanel`](../apps/web/src/features/positions/AccountActivity.tsx)、[`AccountActivityView`](../apps/web/src/features/positions/AccountActivity.tsx)、[`ActivityCheck`](../apps/web/src/features/inbox/ActivityCheck.tsx)
- 应用服务　[`capture`](../packages/application/src/accounts.ts)、[`preparePortfolioBrief`](../packages/application/src/tasks/portfolio-brief.ts)、[`accounts`](../packages/application/src/local-paper.ts)、[`readAccountActivity`](../packages/application/src/account-activity.ts)、[`accountPolicy`](../packages/application/src/account-activity.ts)、[`createHistoryCheck`](../packages/application/src/ibkr-history.ts)、[`ibkrExecutionAliasesDisagree`](../packages/application/src/account-activity.ts)
- [接口](../apps/api/src/response-contracts.ts)　`GET /api/accounts`、`POST /api/tasks/prepare_portfolio_brief`、`GET /api/local-paper/accounts`、`POST /api/positions/activity`、`POST /api/human/orders/:id/history`
- 原验收条件　按账户查询现金、可用余额、持仓、订单、成交及时间；本地仿真与券商PAPER清晰区分。
- 关联行为测试
  - [read-only whitelist and scopes are checked before transport, independent of argument data](../packages/trading/test/accounts-boundary.test.js)
  - [portfolio brief keeps accounts, currencies and source IDs separate and computes explicit concentration](../packages/trading/test/trading-tasks.test.js)
  - [authenticated activity shows explicit permissions plus session and order history without execution access or raw broker data](../apps/api/test/account-activity.test.js)
  - [GET-only IBKR adapter keeps unrounded wire amounts, one selected session, attributed order fills and a minimal response](../packages/trading/test/account-activity.test.js)
  - [IBKR: valid PAPER read projects a bounded snapshot and retains zero authority](../packages/trading/test/ibkr-paper-identity.test.js)
  - [IBKR: PAPER-only stops if the portfolio listing has an extra account](../packages/trading/test/ibkr-paper-identity.test.js)
  - [IBKR: a forced empty order cache is read once without forcing before reporting a missing order](../packages/trading/test/ibkr-paper-boundary.test.js)
  - [IBKR: order lookups reject conflicting account aliases, local references and recycled identifiers](../packages/trading/test/ibkr-paper-boundary.test.js)
  - [IBKR: inactive order detail must match the original and keep conflicting time-in-force fields separate](../packages/trading/test/ibkr-paper-boundary.test.js)
  - [IBKR: missing, conflicting or disallowed inactive details preserve the primary snapshot without copying claims](../packages/trading/test/ibkr-paper-boundary.test.js)
  - [IBKR: only a complete inactive snapshot for the configured account can trigger one detail read](../packages/trading/test/ibkr-paper-boundary.test.js)
  - [IBKR reconnect: read-only original lookup keeps the local file unchanged and never converts empty reports to a decision](../packages/trading/test/ibkr-order-readback.test.js)
  - [IBKR reconnect: the one-shot reader distinguishes linked executions, validity differences and reports without attribution](../packages/trading/test/ibkr-order-readback.test.js)
  - [IBKR reconnect: wrong account, incomplete snapshots, duplicate ids and contradictory quantities do not reach the summary as verified orders](../packages/trading/test/ibkr-order-readback.test.js)
  - [IBKR reconnect: session switching, multiple originals, wrong local identity and unsafe history are refused without selecting an account](../packages/trading/test/ibkr-order-readback.test.js)
  - [IBKR reconnect: the one-shot CLI rejects implicit account selection, arbitrary urls and order flags before network access](../packages/trading/test/ibkr-order-readback.test.js)
  - [IBKR reconnect: simulated CLI verifies the original account and uses only status checks and read-only gateway requests](../packages/trading/test/ibkr-order-readback.test.js)
  - [IBKR reconnect: a later list cannot reopen a settled order or bypass conflicting local identifiers](../packages/trading/test/ibkr-order-readback.test.js)
  - [IBKR reconnect: an empty list and a single-order HTTP 503 return an unconfirmed observation with no retry of a write](../packages/trading/test/ibkr-paper-boundary.test.js)
  - [IBKR reconnect: a separate status is advisory only and must identify the same typed order with consistent quantities](../packages/trading/test/ibkr-paper-boundary.test.js)
  - [the read-only command flags incomplete status, missing time in force and unresolved quantity evidence independently](../packages/trading/test/ibkr-order-readback.test.js)
  - [order readback refuses contradictory client, quantity and execution aliases](../packages/trading/test/ibkr-order-readback.test.js)
  - [independent history separates no activity, opposite side and same side, including delayed results, without an order decision](../packages/trading/test/ibkr-history.test.js)
  - [two simultaneous checks share one request, never free a reservation and avoid extra calls in the rate window](../packages/trading/test/ibkr-history.test.js)
  - [reject an entire group on mixed scope, inconsistent direction or missing fields](../packages/trading/test/ibkr-history.test.js)
  - [activity clues are bound to the human order route and cannot be requested for an unselected or stale account](../apps/api/test/api.test.js)
  - [a late historical clue is discarded on switching accounts, and unexpected broker fields do not pass the response schema](../apps/api/test/api.test.js)
  - [transaction history follows the numeric seven-day wire example and makes one request even after upstream failure](../packages/trading/test/ibkr-history.test.js)
  - [a failed service, a partial record and a verified empty list stay separate without exposing error bodies](../packages/trading/test/ibkr-history.test.js)
  - [failed observations surface the persisted retry time and remain read-only without resubmitting](../packages/trading/test/ibkr-history.test.js)
  - [a partial activity envelope reports only missing confirmation fields without assuming zero trades](../packages/trading/test/ibkr-history.test.js)
  - [only fixed evidence labels may travel with an incomplete history result](../packages/trading/test/ibkr-history.test.js)
  - [IBKR keeps the requested cash and positions without querying the active account of a different selection](../packages/trading/test/ibkr-activity-consistency.test.js)
  - [IBKR rejects overlapping position pages and overfull pages without counting duplicate holdings](../packages/trading/test/ibkr-activity-consistency.test.js)
  - [IBKR full gateway page warns even with one owned row and keeps only its own order](../packages/trading/test/ibkr-activity-consistency.test.js)
  - [IBKR: equivalent execution aliases preserve the original size and conflicting aliases invalidate only the execution section](../packages/trading/test/ibkr-activity-consistency.test.js)
  - [IBKR: a fixed execution keeps exact amounts and rejects opposing side or price in the original trade](../packages/trading/test/ibkr-activity-consistency.test.js)
  - [IBKR desktop: missing flags never select a port implicitly and gateway errors are safe to display](../packages/trading/test/ibkr-order-readback.test.js)
  - [IBKR order source decimals preserve secondary quantities even when ordinary JSON would round them away](../packages/trading/test/read-transport.test.js)

## F14

**期权候选/到期/价格查询**　T

对话 › 查询供应商 IV / Greeks / OI › 美股历史期权链、公开期权日表和供应商合约筛选，IBKR 期权链与流动性筛选

在整份历史响应内按到期日、行权价、剩余天数、量、OI 和价差筛选。IBM 演示页按来源日期验证，个人订阅、可交易合约规格与实时报价另验。 真实 PAPER 筛出四个到期合约。按合约保留买卖报价、身份与更新时间。冻结报价与缺失流动性字段不计为通过。合成浏览器另测授权和撤权。

- 界面组件　[`OptionResearchWorkbench`](../apps/web/src/features/chat/OptionResearchWorkbench.tsx)、[`OptionCandidateView`](../apps/web/src/features/chat/research/OptionCandidateView.tsx)、[`TaifexOptions`](../apps/web/src/features/chat/TaifexOptions.tsx)、[`TaifexReport`](../apps/web/src/features/chat/research/TaifexReport.tsx)、[`OptionContractTerms`](../apps/web/src/features/chat/research/OptionContractTerms.tsx)、[`OptionMeanings`](../apps/web/src/features/chat/research/OptionContractTerms.tsx)、[`OptionMetricsView`](../apps/web/src/features/chat/research/OptionMetricsView.tsx)、[`AlphaOptions`](../apps/web/src/features/chat/AlphaOptions.tsx)、[`DailyOptionsForm`](../apps/web/src/features/chat/DailyOptionsForm.tsx)、[`AlphaReport`](../apps/web/src/features/chat/research/AlphaReport.tsx)、[`IbkrOptionWorkbench`](../apps/web/src/features/chat/IbkrOptionResearch.tsx)、[`IbkrOptionTable`](../apps/web/src/features/chat/IbkrOptionResearch.tsx)
- 应用服务　[`screenOptionCandidates`](../packages/application/src/option-candidate-screen.ts)、[`researchMarket`](../packages/application/src/tasks/market-research.ts)、[`researchTaifex`](../packages/application/src/taifex-options.ts)、[`researchAlpha`](../packages/application/src/alpha-options.ts)、[`ibkrOptionResearch`](../packages/application/src/ibkr-option-research.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/research_market`
- 原验收条件　查询到期与期权候选，支持数量/期限/流动性筛选；返回合约标识和有效数据时间。
- 关联行为测试
  - [bounded pages are explicitly traversed, deduplicated and ranked without mutating source evidence](../packages/trading/test/option-candidate-screen.test.js)
  - [research task composes explicit source screening with permissions and does not call other providers](../packages/trading/test/option-candidate-screen.test.js)
  - [screen result shows bounded coverage, source times, exact OI, approximate spread and safe exclusions](../apps/web/test/option-candidate-screen.test.js)
  - [TAIFEX full daily session preserves provenance, unknown Greeks and unmatched contracts without next-day inference](../packages/trading/test/taifex-options.test.js)
  - [TAIFEX standard TSMC contracts exclude adjusted series and use shares per contract](../packages/trading/test/taifex-options.test.js)
  - [TAIFEX stable snapshot ranks exact OI and volume before limiting, with no second fetch](../packages/trading/test/taifex-options.test.js)
  - [TAIFEX term and exact spread filters retain inclusive bounds and exclude halted or one-sided books](../packages/trading/test/taifex-options.test.js)
  - [TAIFEX rejects unconfigured, synthetic and cross-provider claims and keeps transport fixed](../packages/trading/test/taifex-options.test.js)
  - [TAIFEX query is market-only and forbids account, file, URL or execution fields](../packages/trading/test/taifex-options.test.js)
  - [TAIFEX source rejects duplicate composite keys, crossed quotes, mixed days and unverified strikes before filtering](../packages/trading/test/taifex-options.test.js)
  - [TAIFEX report wire rejects fabricated identity, provenance, dates, counts, ranking, units and filters](../packages/trading/test/taifex-options.test.js)
  - [TAIFEX provider enforces Denied, RateLimited, too-large and cancelled reads without fallback](../packages/trading/test/taifex-options.test.js)
  - [TAIFEX cached pages expire at fifteen minutes and cannot cross a product, failed refresh or restart](../packages/trading/test/taifex-options.test.js)
  - [TAIFEX overlapping refreshes cannot restore old pages or populate cache after cancellation](../packages/trading/test/taifex-options.test.js)
  - [TAIFEX filters retain decimal text, exact quantities and snapshot, rejecting invalid number forms](../apps/web/test/taifex-options.test.js)
  - [TAIFEX views preserve contract identifiers, original precision, source links and unavailable metrics in three languages](../apps/web/test/taifex-options.test.js)
  - [TAIFEX display refuses altered product, source or contract and preserves a real empty result](../apps/web/test/taifex-options.test.js)
  - [TAIFEX HTTP task enforces authentication, scope, query purpose and bounded fields before provider access](../apps/api/test/taifex-options.test.js)
  - [TAIFEX HTTP research returns only a bound page, missing data and read-only provenance across paging and refresh](../apps/api/test/taifex-options.test.js)
  - [US option metadata traverses separate fixed GET pages and preserves native values, delivery and independent receipt times](../packages/trading/test/us-option-metadata.test.js)
  - [US option source preserves numeric JSON lexemes and never merges close but unequal decimal strikes](../packages/trading/test/us-option-metadata.test.js)
  - [US option metadata rejects duplicate symbols and UUIDs, wrong OCC root, and malformed identities across pages](../packages/trading/test/us-option-metadata.test.js)
  - [US option metadata fails closed on incomplete walks, permission denial and repeated tokens even after an apparent match](../packages/trading/test/us-option-metadata.test.js)
  - [US option source rejects feed conflicts, oversized responses and denied OPRA without falling back to indicative](../packages/trading/test/us-option-metadata.test.js)
  - [US option contractual delivery never inferred from size, adjusted amount, missing allocation, conflict or unsupported cash](../packages/trading/test/us-option-metadata.test.js)
  - [US option snapshots and terms enforce disjoint paths, cursor syntax, feed and exact credential header sets](../packages/trading/test/us-option-metadata.test.js)
  - [US option contract page cursor never enters the quote cursor and malformed cursors cannot open a new page](../packages/trading/test/us-option-metadata.test.js)
  - [US option page abort after the first contract response stops all joins and later reads](../packages/trading/test/us-option-metadata.test.js)
  - [US option response schema binds source, timestamps, contract identity and typed metadata while retaining legacy reads](../packages/trading/test/us-option-metadata.test.js)
  - [US option screening separates quote exhaustion from the state of all contract joins](../packages/trading/test/us-option-metadata.test.js)
  - [US option strict equity screening is explicit, exact and cannot be asserted by forged result rows](../packages/trading/test/us-option-metadata.test.js)
  - [US option strict screening requires market and compute scopes and never reads any real broker](../packages/trading/test/us-option-metadata.test.js)
  - [US option equity criteria stay opt-in and are ignored with market-only source queries](../apps/web/test/us-option-metadata.test.js)
  - [US option views report both pagination states and preserve exact IV, Greek, OI and convey subscription uncertainty in three languages](../apps/web/test/us-option-metadata.test.js)
  - [US option views exclude mismatched identities and duplicate malformed records instead of showing a surviving price](../apps/web/test/us-option-metadata.test.js)
  - [US option task HTTP request cannot set feed, credentials, orders, terms limit or trade permissions](../apps/api/test/us-option-metadata.test.js)
  - [US option HTTP screening reads bound pages, separates denied metadata, and cannot create order state](../apps/api/test/us-option-metadata.test.js)
  - [Alpha Vantage HTTP task enforces authentication, scope, query purpose and bounded fields before provider access](../apps/api/test/alpha-options.test.js)
  - [Alpha Vantage HTTP research returns only a bound page, missing data and read-only provenance across paging and refresh](../apps/api/test/alpha-options.test.js)
  - [historical option form retains exact values and rejects partial integers, duplicate fields and stale paging](../apps/web/test/alpha-options.test.js)
  - [historical option explorer is collapsed without making any request even with market and compute enabled](../apps/web/test/alpha-options.test.js)
  - [historical option sort uses integer and decimal text before limiting and paging without another request](../packages/trading/test/alpha-options.test.js)
  - [historical option unknowns never become zero for minimum filters or supplier fields](../packages/trading/test/alpha-options.test.js)
  - [historical option request checks market permission and independent calculation permission before reading](../packages/trading/test/alpha-options.test.js)
  - [historical option reads reject unknown transport routes, body fields and out-of-scope provider arguments](../packages/trading/test/alpha-options.test.js)
  - [historical option chain refuses duplicate codes, cross-day rows and invalid identity even outside the filtered page](../packages/trading/test/alpha-options.test.js)
  - [historical option snapshot expires and a failed refresh never revives stale data](../packages/trading/test/alpha-options.test.js)
  - [historical option page refresh races reject superseded and aborted requests](../packages/trading/test/alpha-options.test.js)
  - [PAPER option tool disambiguates US ticker and verifies identity both sides of a paced read. No account, trade or credential fields in model data](../packages/trading/test/ibkr-option-research.test.js)
  - [option permissions and account context are enforced before any request or mixed-mode side effect](../packages/trading/test/ibkr-option-research.test.js)
  - [reject changed selection, duplicate US stocks, wrong strike and mixed snapshot rows](../packages/trading/test/ibkr-option-research.test.js)
  - [IBKR option reads require matching session selection and keep identity outside tool arguments](../apps/api/test/api.test.js)
  - [PAPER option reads are cancelled by a disconnect while SEC issuer lookup stays independent](../packages/trading/test/broker-read-connection.test.js)

## F15

**供应商 IV、Greeks、OI 等字段**　G/D

对话 › 查询供应商 IV / Greeks / OI › 美股历史期权链、公开期权日表和来源指标，IBKR 供应商指标和更新时间

在历史期权日表核对供应商的 IV、五项 Greeks、OI 原值与缺失。报告日期和接收时间分别展示，计量倍率、逐项有效时间及实际订阅待验。 真实 PAPER 读取 IV 和四项 Greeks。OI 可能缺失或为缩写，Theta 时间单位和独立字段时点尚未核实。不推断订阅或仓位倍率。

- 界面组件　[`OptionResearchWorkbench`](../apps/web/src/features/chat/OptionResearchWorkbench.tsx)、[`OptionMetricsView`](../apps/web/src/features/chat/research/OptionMetricsView.tsx)、[`TaifexOptions`](../apps/web/src/features/chat/TaifexOptions.tsx)、[`TaifexReport`](../apps/web/src/features/chat/research/TaifexReport.tsx)、[`OptionContractTerms`](../apps/web/src/features/chat/research/OptionContractTerms.tsx)、[`OptionMeanings`](../apps/web/src/features/chat/research/OptionContractTerms.tsx)、[`OptionCandidateView`](../apps/web/src/features/chat/research/OptionCandidateView.tsx)、[`AlphaOptions`](../apps/web/src/features/chat/AlphaOptions.tsx)、[`DailyOptionsForm`](../apps/web/src/features/chat/DailyOptionsForm.tsx)、[`AlphaReport`](../apps/web/src/features/chat/research/AlphaReport.tsx)、[`IbkrOptionTable`](../apps/web/src/features/chat/IbkrOptionResearch.tsx)
- 应用服务　[`researchMarket`](../packages/application/src/tasks/market-research.ts)、[`screenOptionCandidates`](../packages/application/src/option-candidate-screen.ts)、[`researchTaifex`](../packages/application/src/taifex-options.ts)、[`researchAlpha`](../packages/application/src/alpha-options.ts)、[`ibkrOptionResearch`](../packages/application/src/ibkr-option-research.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/research_market`
- 原验收条件　读供应商IV/Delta/Gamma/Theta/Vega/OI，保留单位、时点、来源及未知；推导值另标estimated。
- 关联行为测试
  - [option source separates quote/trade/Greek/OI times, preserves zero and uses two read-only credentials](../packages/trading/test/option-metrics.test.js)
  - [screen result shows bounded coverage, source times, exact OI, approximate spread and safe exclusions](../apps/web/test/option-candidate-screen.test.js)
  - [TAIFEX full daily session preserves provenance, unknown Greeks and unmatched contracts without next-day inference](../packages/trading/test/taifex-options.test.js)
  - [TAIFEX standard TSMC contracts exclude adjusted series and use shares per contract](../packages/trading/test/taifex-options.test.js)
  - [TAIFEX rejects unconfigured, synthetic and cross-provider claims and keeps transport fixed](../packages/trading/test/taifex-options.test.js)
  - [TAIFEX source rejects duplicate composite keys, crossed quotes, mixed days and unverified strikes before filtering](../packages/trading/test/taifex-options.test.js)
  - [TAIFEX report wire rejects fabricated identity, provenance, dates, counts, ranking, units and filters](../packages/trading/test/taifex-options.test.js)
  - [TAIFEX views preserve contract identifiers, original precision, source links and unavailable metrics in three languages](../apps/web/test/taifex-options.test.js)
  - [TAIFEX HTTP research returns only a bound page, missing data and read-only provenance across paging and refresh](../apps/api/test/taifex-options.test.js)
  - [US option metadata traverses separate fixed GET pages and preserves native values, delivery and independent receipt times](../packages/trading/test/us-option-metadata.test.js)
  - [US option source preserves numeric JSON lexemes and never merges close but unequal decimal strikes](../packages/trading/test/us-option-metadata.test.js)
  - [US option metadata rejects duplicate symbols and UUIDs, wrong OCC root, and malformed identities across pages](../packages/trading/test/us-option-metadata.test.js)
  - [US option metadata fails closed on incomplete walks, permission denial and repeated tokens even after an apparent match](../packages/trading/test/us-option-metadata.test.js)
  - [US option source rejects feed conflicts, oversized responses and denied OPRA without falling back to indicative](../packages/trading/test/us-option-metadata.test.js)
  - [US option contractual delivery never inferred from size, adjusted amount, missing allocation, conflict or unsupported cash](../packages/trading/test/us-option-metadata.test.js)
  - [US option snapshots and terms enforce disjoint paths, cursor syntax, feed and exact credential header sets](../packages/trading/test/us-option-metadata.test.js)
  - [US option contract page cursor never enters the quote cursor and malformed cursors cannot open a new page](../packages/trading/test/us-option-metadata.test.js)
  - [US option page abort after the first contract response stops all joins and later reads](../packages/trading/test/us-option-metadata.test.js)
  - [US option response schema binds source, timestamps, contract identity and typed metadata while retaining legacy reads](../packages/trading/test/us-option-metadata.test.js)
  - [US option screening separates quote exhaustion from the state of all contract joins](../packages/trading/test/us-option-metadata.test.js)
  - [US option strict equity screening is explicit, exact and cannot be asserted by forged result rows](../packages/trading/test/us-option-metadata.test.js)
  - [US option strict screening requires market and compute scopes and never reads any real broker](../packages/trading/test/us-option-metadata.test.js)
  - [US option equity criteria stay opt-in and are ignored with market-only source queries](../apps/web/test/us-option-metadata.test.js)
  - [US option views report both pagination states and preserve exact IV, Greek, OI and convey subscription uncertainty in three languages](../apps/web/test/us-option-metadata.test.js)
  - [US option views exclude mismatched identities and duplicate malformed records instead of showing a surviving price](../apps/web/test/us-option-metadata.test.js)
  - [US option task HTTP request cannot set feed, credentials, orders, terms limit or trade permissions](../apps/api/test/us-option-metadata.test.js)
  - [US option HTTP screening reads bound pages, separates denied metadata, and cannot create order state](../apps/api/test/us-option-metadata.test.js)
  - [Alpha Vantage HTTP research returns only a bound page, missing data and read-only provenance across paging and refresh](../apps/api/test/alpha-options.test.js)
  - [historical option report discloses demo provenance and raw metrics in three languages without execution buttons](../apps/web/test/alpha-options.test.js)
  - [historical options keep native IV, five Greeks, OI and source dates separate from reception, execution and subscription](../packages/trading/test/alpha-options.test.js)
  - [historical option unknowns never become zero for minimum filters or supplier fields](../packages/trading/test/alpha-options.test.js)
  - [historical option authorization is fixed at deployment, with demo restrictions, no token sharing and no fallback](../packages/trading/test/alpha-options.test.js)
  - [historical option chain refuses duplicate codes, cross-day rows and invalid identity even outside the filtered page](../packages/trading/test/alpha-options.test.js)
  - [historical option response rejects changed query, quote time, metric units, sorting and inflated counts](../packages/trading/test/alpha-options.test.js)
  - [historical option data reject error documents, credential echoes, corrupt bytes and oversized responses](../packages/trading/test/alpha-options.test.js)
  - [PAPER option tool disambiguates US ticker and verifies identity both sides of a paced read. No account, trade or credential fields in model data](../packages/trading/test/ibkr-option-research.test.js)
  - [zero OI, formatted interest, frozen, stale, crossed and absent option quotes are never promoted to passing data](../packages/trading/test/ibkr-option-research.test.js)

## F16

**自定义 Wheel 成本与 Delta 算术**　H/T

对话 › 研究与交易任务 › Wheel持仓，持仓简报 › Wheel 研究，直接询问实际成本，或用明确的假设金额试算

个人成本使用已核对账本，净 Delta 由程序计算。跨账户绑定、真实来源与场景覆盖按原条件复核。 按 N、P、Q 计算个人实际成本。多头买入、平仓、费用和卖方收支进入 P。本人确认的本机显示与假设试算分开。

- 界面组件　[`TaskWorkbench`](../apps/web/src/features/chat/TaskWorkbench.tsx)、[`WheelResearch`](../apps/web/src/features/positions/WheelResearch.tsx)、[`WheelHoldingsBrief`](../apps/web/src/features/positions/WheelHoldingsBrief.tsx)、[`WheelDelta`](../apps/web/src/shared/WheelDelta.tsx)、[`StockCostCard`](../apps/web/src/features/positions/StockCostCard.tsx)、[`StockBasis`](../apps/web/src/features/positions/StockBasis.tsx)、[`LongOptions`](../apps/web/src/features/positions/LongOptions.tsx)、[`CostForDiscussion`](../apps/web/src/features/positions/StockCostWorkspace.tsx)
- 应用服务　[`assessPosition`](../packages/application/src/tasks/wheel.ts)、[`analyzeWheel`](../packages/application/src/wheel-analysis.ts)、[`accountWheelBrief`](../packages/application/src/wheel-account-brief.ts)、[`createWheelTasks`](../packages/application/src/tasks/wheel.ts)、[`readStockCosts`](../packages/application/src/stock-cost-report.ts)、[`HumanLongOptionService`](../packages/application/src/long-options.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/assess_position`、`POST /api/tasks/suggest_cc_roll`、`POST /api/tasks/suggest_csp`、`POST /api/tasks/prepare_portfolio_brief`、`POST /api/human/stock-costs/view`、`POST /api/human/stock-costs/preview`、`POST /api/human/stock-costs/save`、`POST /api/human/ledger-bindings`
- 原验收条件　将W01–W10规则接入对话与持仓卡，展示个人成本和净Delta，不能由模型算术覆盖确定性结果。
- 关联行为测试
  - [Wheel and deterministic Greeks display clear units and unknowns rather than invented zeroes](../apps/web/test/render.test.js)
  - [assess_position runs signed option scenarios without brokerage or ledger access](../packages/trading/test/trading-tasks.test.js)
  - [Signed stock and option Greeks yield 170 shares of TEST Delta; other symbols remain separate](../packages/trading/test/quant.test.js)
  - [F16 exact signs, mixed multipliers, fractional stock and long options are applied once, grouped by symbol and currency](../packages/trading/test/wheel-delta.test.js)
  - [DeepSeek-facing deterministic cost scenario accepts totals or net, never joins a private account or sends an order](../packages/trading/test/company-brief.test.js)
  - [a personal cost request returns only a local display instruction, never an account lookup or private amounts](../packages/trading/test/company-brief.test.js)
  - [standalone journal binds only a human-declared local book. Automatic per-symbol projection is independent from model and account reads](../apps/api/test/stock-costs.test.js)
  - [PAPER needs current matching selection and binding. A cost view never captures an account snapshot](../apps/api/test/stock-costs.test.js)
  - [saved broker per-share amount stays separate from adjusted cost and account-scoped share mismatches remain visible](../apps/api/test/stock-costs.test.js)

## F17

**现金担保 Put 资金覆盖**　T

对话 › 研究与交易任务 › CSP分析 › 现金覆盖

按币种汇总已有与新增义务并单独扣除缓冲及费用。研究结果不能释放真实保证金。

- 界面组件　[`TaskWorkbench`](../apps/web/src/features/chat/TaskWorkbench.tsx)、[`CspCashCoverage`](../apps/web/src/features/chat/CspCashCoverage.tsx)
- 应用服务　[`suggestCsp`](../packages/application/src/tasks/wheel.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/suggest_csp`
- 原验收条件　合并现有和新CSP现金义务，说明缓冲、费用、币种及缺口；20000现金/20000义务/1000缓冲输出缺口1000。
- 关联行为测试
  - [CSP task explains the 20000 cash plus 20000 obligations and 1000 buffer shortfall without submitting](../packages/trading/test/csp-cash-coverage.test.js)
  - [CSP cash uses exact decimals, all puts across symbols and verified non-100 multipliers](../packages/trading/test/csp-cash-coverage.test.js)

## F18

**Black–Scholes 价格和 Greeks**　T/G

对话 › 研究与交易任务 › 期权计算 › Black–Scholes

明确欧式假设和每日期限、百分点等单位，缺参先补齐，模型价独立于市场报价。

- 界面组件　[`TaskWorkbench`](../apps/web/src/features/chat/TaskWorkbench.tsx)
- 应用服务　[`valuation`](../packages/application/src/tasks/valuation.ts)、[`priceOption`](../packages/application/src/option-pricing.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/research_market`
- 原验收条件　输出定价与Greeks及单位，固定BS参数有独立数值基准和误差阈值；缺输入须追问。
- 关联行为测试
  - [European reference values and explicit per-day/per-percentage-point units](../packages/trading/test/quant.test.js)
  - [European Call and Put satisfy discounted parity with dividend yield](../packages/trading/test/quant.test.js)

## F19

**事件去重和净现金流**　T

对话 › 资料与研究记录 › 导入与核对事件，持仓简报 › 管理持股和期权收支 › 买入的期权

同编号相同内容去重，矛盾拒绝，分币种汇总。检查导入文件不写个人账本。 已确认的多头期权回单按原始事件去重，分开记录现金与费用。保留历史覆盖、账户、版本和对账资料。

- 界面组件　[`ResearchLibrary`](../apps/web/src/features/chat/ResearchLibrary.tsx)、[`LongOptions`](../apps/web/src/features/positions/LongOptions.tsx)
- 应用服务　[`import`](../packages/application/src/files.ts)、[`inspectEvents`](../packages/application/src/files.ts)、[`HumanLongOptionService`](../packages/application/src/long-options.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/files`、`POST /api/files/:id/inspect-events`、`POST /api/human/long-options/context`、`POST /api/human/long-options/preview`、`POST /api/human/long-options/save`
- 原验收条件　导入含重复事件时按键去重，冲突拒绝；e1:+200/e2:−50/e3:−10/重复e1输出3项140USD并可回读。
- 关联行为测试
  - [event cash arithmetic stays exact per currency and rejects conflicts or fractions below cents](../packages/trading/test/files-boundary.test.js)
  - [file import persists original text, checks events without ledger writes, and rejects path or format confusion](../apps/api/test/library-monitoring.test.js)
  - [standalone journal binds only a human-declared local book. Automatic per-symbol projection is independent from model and account reads](../apps/api/test/stock-costs.test.js)

## F20

**导出文件、保存及回读**　G

对话 › 任务结果导出与回读，资料与研究记录 › 文件

报告由浏览器本地生成并可重新校验，文件持久化需独立授权。隐藏内容时禁用导出。

- 界面组件　[`TaskReportExport`](../apps/web/src/shared/TaskReportExport.tsx)、[`ResearchLibrary`](../apps/web/src/features/chat/ResearchLibrary.tsx)
- 应用服务　[`import`](../packages/application/src/files.ts)、[`get`](../packages/application/src/files.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/files`、`GET /api/files/:id`
- 原验收条件　导出CSV/JSON/Markdown报告或事件，实际生成可下载文件并校验回读一致；明确文件权限与敏感内容。
- 关联行为测试
  - [all ten task types round-trip all three formats including missing-data statuses without modifying input](../packages/trading/test/task-report.test.js)
  - [hidden report disables every export and removes file selection and private verification content](../apps/web/test/task-report.test.js)

## F21

**AI 投资组合卡/权重配置**　H/D

对话 › 策略与组合设计 › 组合权重卡

明确预算和约束后分配到分，权重或资金冲突需澄清，预览不占用资金。

- 界面组件　[`TaskWorkbench`](../apps/web/src/features/chat/TaskWorkbench.tsx)、[`ResearchAllocationCard`](../apps/web/src/features/chat/research/ResearchAllocationCard.tsx)
- 应用服务　[`designStrategy`](../packages/application/src/tasks/strategy.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/design_strategy`
- 原验收条件　从偏好与约束形成组合权重卡，权重和资金解释一致，缺少预算或风险约束先澄清。
- 关联行为测试
  - [research allocation preserves exact budget with stable largest-remainder ties](../packages/trading/test/research-allocation.test.js)
  - [strategy preview asks for absent investment parameters and never persists or runs](../packages/trading/test/trading-tasks.test.js)

## F22

**多资产月度再平衡回测**　H/G

对话 › 历史回测 › 多资产月度再平衡

使用声明复权口径、区间、资金和单边成本，逐笔回读。历史模拟独立于执行回执。

- 界面组件　[`TaskWorkbench`](../apps/web/src/features/chat/TaskWorkbench.tsx)、[`BacktestFields`](../apps/web/src/features/chat/BacktestFields.tsx)、[`PortfolioBacktestDetails`](../apps/web/src/features/chat/research/PortfolioBacktestDetails.tsx)
- 应用服务　[`backtestStrategy`](../packages/application/src/tasks/backtest.ts)、[`backtestPortfolio`](../packages/application/src/portfolio-analysis.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/backtest_strategy`
- 原验收条件　执行指定区间的多资产月度再平衡回测，使用指定资金、费用、复权与无未来数据假设并导出交易明细。
- 关联行为测试
  - [future price changes do not change earlier multi-asset valuations or monthly trades](../packages/trading/test/quant.test.js)
  - [backtest uses exact explicit date range, initial capital, costs and no inserted observations](../packages/trading/test/trading-tasks.test.js)
  - [explicit pasted daily data preserves dates, weights, units and declared provenance in the existing task](../apps/web/test/backtest-workflow.test.js)

## F23

**复利与计算纠错**　H

对话 › 复利与现金流核对 › 输入与修正

展示确定性公式、现金流时序与修正差异，按原输入重算，拒绝用上轮文本当计算依据。

- 界面组件　[`CompoundingWorkbench`](../apps/web/src/features/chat/CompoundingWorkbench.tsx)、[`CompoundingResult`](../apps/web/src/features/chat/research/CompoundingResult.tsx)
- 应用服务　[`researchMarket`](../packages/application/src/tasks/market-research.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/research_market`
- 原验收条件　复利、现金流和纠错由确定性计算处理，展示输入、公式、单位及修正原因，不盲目沿用前轮错误。
- 关联行为测试
  - [annual cash flows reconcile to independent compound annuity benchmarks for both timings](../packages/trading/test/compounding.test.js)
  - [actual Hono research task returns recalculation and cash flows without external readers or legacy dispatch](../apps/api/test/composition.test.js)

## F24

**AI 组合产品、公开策略与跟投**　H/D

对话 › 资料与研究记录 › 分享预览与按比例跟踪

使用本机组合与个人策略，按比例产生差异草案。分享先核对字段，逐笔审批独立，未接公开社区或实盘。

- 界面组件　[`ResearchFollow`](../apps/web/src/features/chat/ResearchFollow.tsx)、[`ResearchLibrary`](../apps/web/src/features/chat/ResearchLibrary.tsx)
- 应用服务　[`createResearchFollow`](../packages/application/src/research-follow.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/research-share/preview`、`POST /api/research-follow/preview`、`POST /api/research-follow/query`、`POST /api/research-follow/draft`
- 原验收条件　支持个人组合/策略库、可导出分享视图和按比例跟踪研究；资金跟投先形成差异订单再逐笔人工确认，默认不发布。
- 关联行为测试
  - [share projection exposes approved structural fields only and never creates a public share](../apps/api/test/research-follow.test.js)
  - [proportional preview persists exact targets and only estimated differences without brokerage configuration](../apps/api/test/research-follow.test.js)

## F25

**独立 Predict 工作区**　H/G

对话 › 研究与交易任务 › 预测市场 › 详情与追问

独立卡片保留平台、事件和结果，追问只写入可核对文本，无下注或签名权限。

- 界面组件　[`TaskWorkbench`](../apps/web/src/features/chat/TaskWorkbench.tsx)、[`PredictionFocusPanel`](../apps/web/src/features/chat/research/PredictionNavigation.tsx)、[`PredictionResearch`](../apps/web/src/features/chat/research/PredictionResearch.tsx)
- 应用服务　[`researchPrediction`](../packages/application/src/tasks/prediction.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/research_prediction`
- 原验收条件　预测市场在对话中有独立研究卡及详情，检索和继续追问保留平台、事件和结果上下文。
- 关联行为测试
  - [visible followup binds the exact event without interpreting source text or sending a request](../apps/web/test/prediction-context.test.js)
  - [prediction detail preserves platform, event and selected outcome and reads only that depth](../packages/trading/test/prediction-context.test.js)

## F26

**Polymarket/Kalshi 筛选**　H/G

对话 › 预测市场 › 切换平台与筛选

按 Kalshi 或 Polymarket 显式路由，事件按平台区分。无源则报告缺失，合成数据独立标注。

- 界面组件　[`TaskWorkbench`](../apps/web/src/features/chat/TaskWorkbench.tsx)、[`PredictionResearch`](../apps/web/src/features/chat/research/PredictionResearch.tsx)
- 应用服务　[`researchPrediction`](../packages/application/src/tasks/prediction.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/research_prediction`
- 原验收条件　Kalshi/Polymarket按明确数据适配器切换，同名事件不误合并；无可用源明确不可用，不能用示例伪装连接。
- 关联行为测试
  - [changed labels, reordered outcomes or mismatched event identity never read or show selected depth](../packages/trading/test/prediction-context.test.js)
  - [prediction research combines selected platform list, exact event and explicit outcome book without order capability](../packages/trading/test/trading-tasks.test.js)

## F27

**预测市场对话研究与卡片**　H/T

对话 › 预测市场 › 事件与结果研究

按平台和市场 ID 查原始规则、例外、结算来源、时间、价格与缺项。卡片明确区分平台信息、换算、风险和模型研究观点。仅公开只读。

- 界面组件　[`PredictionResearch`](../apps/web/src/features/chat/research/PredictionResearch.tsx)、[`PredictionFocusPanel`](../apps/web/src/features/chat/research/PredictionNavigation.tsx)、[`PredictionRules`](../apps/web/src/features/chat/research/PredictionRules.tsx)、[`PredictionSelection`](../apps/web/src/features/chat/research/PredictionSelection.tsx)、[`PredictionEvidence`](../apps/web/src/features/chat/research/PredictionEvidence.tsx)
- 应用服务　[`researchPrediction`](../packages/application/src/tasks/prediction.ts)、[`requestedPrediction`](../packages/application/src/prediction-request.ts)、[`predictionEvidence`](../packages/application/src/prediction-request.ts)、[`ruleExcerpts`](../packages/application/src/prediction-request.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/research_prediction`
- 原验收条件　研究事件结算条件、概率、时间和风险，观点与事实分开，附数据及规则来源。
- 关联行为测试
  - [prediction detail preserves platform, event and selected outcome and reads only that depth](../packages/trading/test/prediction-context.test.js)
  - [cross-platform ranking requires identical supplied event, outcome and settlement rules](../packages/trading/test/research-features.test.js)
  - [price-implied percent shifts decimal places exactly without estimating complements or allowing non-prices](../packages/trading/test/prediction-rules.test.js)
  - [Kalshi settlement links each level using the returned event identity and exact platform rules](../packages/trading/test/prediction-rules.test.js)
  - [Kalshi preserves explicit zero payout and result separately from a zero trade, close or metadata change](../packages/trading/test/prediction-rules.test.js)
  - [Polymarket retains description, end date, observation source and unsynchronized prices without inferring resolution](../packages/trading/test/prediction-rules.test.js)
  - [missing or inconsistent series never substitutes another contract or reads upstream-provided addresses](../packages/trading/test/prediction-rules.test.js)
  - [a cancelled rule lookup cannot fall back to a usable settlement study](../packages/trading/test/prediction-rules.test.js)
  - [prediction response checks bind evidence, platform, series and event to the original request](../packages/trading/test/prediction-rules.test.js)
  - [one-market study requires prediction scope and calls only the requested public detail with no write, list or book](../packages/trading/test/prediction-rules.test.js)
  - [explicit market selection rejects empty, ambiguous and malformed identities before any request](../packages/trading/test/prediction-rules.test.js)
  - [unlabeled contract selection and orderbook both check data identity and outcome label on return](../packages/trading/test/prediction-rules.test.js)
  - [exact single-market language binds one market, never a number extracted from a condition or user-controlled instructions](../packages/trading/test/prediction-rules.test.js)
  - [prediction model cannot query a substituted ID, list, extra market or unrequested depth](../packages/trading/test/prediction-rules.test.js)
  - [one-market reply evidence is confined to the latest user turn, source and rule identity](../packages/trading/test/prediction-rules.test.js)
  - [one-market model messages omit only the duplicate rule and upstream payload while preserving original prices, sources and evidence](../packages/trading/test/prediction-rules.test.js)
  - [strict boundaries use source operators even when the title suggests otherwise and preserve declared units](../packages/trading/test/prediction-rules.test.js)
  - [prediction numeric reminders reuse only the delivered scoped data, never hidden fields or raw source instructions](../packages/trading/test/prediction-rules.test.js)
  - [market rule card distinguishes raw evidence, price conversion, timestamps, risks and untrusted prose](../apps/web/test/prediction-context.test.js)
  - [prediction rule detail rejects forged market links and mismatched metadata, retaining prior records without a rules claim](../apps/web/test/prediction-context.test.js)
  - [prediction Polymarket settlement text preserves full exceptions and renders non-platform URLs only as text](../apps/web/test/prediction-context.test.js)
  - [market detail cannot reuse a different platform or outer ID and ambiguous pages are withheld](../apps/web/test/prediction-context.test.js)
  - [prediction answer receipt reports strict equality and missing quotes independently of model or metadata wording](../apps/web/test/prediction-context.test.js)
  - [one prediction lookup validates the market key without reading a list or inventing a selected outcome](../apps/web/test/task-input.test.js)
  - [saved market references map to the existing strict research task without execution or account fields](../apps/web/test/watchlist-input.test.js)
  - [explicit prediction lookup reminders use the validated key, respect predict scope and leave the native transcript unchanged](../packages/trading/test/pi-session-runtime.test.js)
  - [Hono marks unsupported prediction answers on a missed market selection and persists that warning without replaying requests](../apps/api/test/chat-stream.test.js)
  - [verified city metadata may accompany a strict strike, unrelated or compound custom clauses do not establish equality](../packages/trading/test/prediction-rules.test.js)
  - [research dialogue keeps the original question and verbatim relevant terms separately from tool warnings and assistant placeholders](../packages/trading/test/prediction-rules.test.js)
  - [a network failure is not mislabeled as an identity change or a complete public market observation](../packages/trading/test/prediction-rules.test.js)
  - [material error qualifier and no-data fallback are surfaced only when matching rule excerpts are actually returned](../packages/trading/test/prediction-rules.test.js)
  - [receipt flags invalid calendar dates, misstated quote timing and the preliminary publication wording found during real trials](../apps/web/test/prediction-context.test.js)

## F28

**预测结果展开/价格阶梯/外链**　H

对话 › 预测市场 › 展开结果与盘口

分结果列出买卖深度、原始链接及单位。盘口价格和百分点变化分开显示，不承诺成交。

- 界面组件　[`PredictionDepth`](../apps/web/src/features/chat/research/PredictionResearch.tsx)、[`PredictionEvent`](../apps/web/src/features/chat/research/PredictionResearch.tsx)
- 应用服务　[`researchPrediction`](../packages/application/src/tasks/prediction.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/research_prediction`
- 原验收条件　支持多结果展开、买卖盘口/深度、流动性及原始事件链接；百分比与百分点单位正确。
- 关联行为测试
  - [depth preserves decimal prices, fractional quantities and sub-floating-point spreads exactly](../packages/trading/test/prediction-depth-precision.test.js)
  - [research cards safely render provider text and correctly unwrap prediction market envelopes](../apps/web/test/render.test.js)

## F29

**预测市场 Watchlist**　H

对话 › 预测市场 › 自选与刷新

自选只保存事件引用，同平台同编号去重，可移除并回读，不发起下注。

- 界面组件　[`PredictionWatchlist`](../apps/web/src/features/chat/research/PredictionWatchlist.tsx)、[`PredictionWatchButton`](../apps/web/src/features/chat/research/PredictionWatchButton.tsx)
- 应用服务　[`add`](../packages/application/src/watchlist.ts)、[`search`](../packages/application/src/watchlist.ts)、[`remove`](../packages/application/src/watchlist.ts)
- [接口](../apps/api/src/response-contracts.ts)　`GET /api/watchlist`、`POST /api/watchlist/predictions`、`POST /api/watchlist/:id/remove`
- 原验收条件　预测事件自选增删与刷新可持久回读，收藏不下注、不签钱包交易。
- 关联行为测试
  - [watchlist persists across restart and keeps idempotent identity; platform collisions cannot overwrite](../packages/trading/test/watchlist-boundary.test.js)
  - [removed references are filtered before paging, stale revisions fail and re-add keeps history](../packages/trading/test/watchlist-boundary.test.js)

## F30

**预测价格提醒**　H/G

收件箱 › 管理价格提醒与只读监控 › 新增公开数据提醒

股票盘后日数据、公开公告和申报、预测结果盘口的只读提醒。保留原有报价与新闻入口。逐条核对来源日期、时区、阈值、检查周期、暂停恢复与本地去重，未授权交易。

- 界面组件　[`MonitoringPanel`](../apps/web/src/features/inbox/MonitoringPanel.tsx)、[`PredictionPriceAlert`](../apps/web/src/features/inbox/PredictionPriceAlert.tsx)、[`PublicAlertForm`](../apps/web/src/features/inbox/PublicAlertForm.tsx)、[`PublicAlertDetails`](../apps/web/src/features/inbox/PublicAlertDetails.tsx)
- 应用服务　[`create`](../packages/application/src/alerts.ts)、[`evaluate`](../packages/application/src/alerts.ts)、[`update`](../packages/application/src/alerts.ts)、[`observePublicAlert`](../packages/application/src/public-alerts.ts)
- [接口](../apps/api/src/response-contracts.ts)　`GET /api/monitoring`、`POST /api/monitoring/alerts`、`PATCH /api/monitoring/alerts/:id`、`POST /api/monitoring/alerts/:id/evaluate`
- 原验收条件　价格/事件/预测提醒有阈值、时区、频率与去重，能触发、暂停、恢复并在重启后保持状态。
- 关联行为测试
  - [crossing notifications are atomic, survive pause/restart/resume and do not repeat on the same observation](../packages/trading/test/prediction-alert.test.js)
  - [Hono news alerts validate human input and CSRF before creation and deliver article evidence once](../apps/api/test/library-monitoring.test.js)
  - [public alerts bind one provider operation, field, unit, request identity, timezone and threshold](../packages/trading/test/public-alerts.test.js)
  - [daily alerts compare an exact TWD close on its trading date and never manufacture a time](../packages/trading/test/public-alerts.test.js)
  - [a public price probe does not supersede an interactive ranking snapshot](../packages/trading/test/public-alerts.test.js)
  - [calendar age and response freshness are separate, failures preserve the last verified observation](../packages/trading/test/public-alerts.test.js)
  - [unmatched or inactive stock rows and synthetic or future source observations never notify](../packages/trading/test/public-alerts.test.js)
  - [policy announcements bind publication instants, keywords and source ids, use inclusive windows and persist de-duplication](../packages/trading/test/public-alerts.test.js)
  - [SEC acceptance keeps original and amendment separate, counts previously unreported ids in one transaction](../packages/trading/test/public-alerts.test.js)
  - [public event window rejects duplicate ids, skipped or filtered rows, mismatched companies and unverifiable time](../packages/trading/test/public-alerts.test.js)
  - [prediction alert reads verified order book separately from market metadata and compares the requested side](../packages/trading/test/public-alerts.test.js)
  - [price comparisons retain sub-float differences for exact thresholds and reject same-time conflicts](../packages/trading/test/public-alerts.test.js)
  - [book label, market, token and condition are pinned through restart even before the threshold first matches](../packages/trading/test/public-alerts.test.js)
  - [unknown, expired, synthetic, unsupported or inconsistent book data cannot become a quote](../packages/trading/test/public-alerts.test.js)
  - [scheduler only evaluates due alerts, records its trigger, auto-pauses once and preserves state on restart](../packages/trading/test/public-alerts.test.js)
  - [notification and public-event keys roll back on failed writes and de-duplication exhaustion is explicit](../packages/trading/test/public-alerts.test.js)
  - [busy, cancellation and late replies after pause cannot write a public alert notification or consume any id](../packages/trading/test/public-alerts.test.js)
  - [resuming a fired one-shot price alert waits through the same match until an actual re-entry](../packages/trading/test/public-alerts.test.js)
  - [missing persistent deduplication, identity or clock fields cannot cause a new first notification](../packages/trading/test/public-alerts.test.js)
  - [uncertain order-book status, duplicate outcome labels and reused asset ids cannot supply verified book alerts](../packages/trading/test/public-alerts.test.js)
  - [Hono accepts only authenticated human alert controls and rejects mixed or unbound operations before network access](../apps/api/test/public-alerts.test.js)
  - [Hono reports immutable public identifiers, exact quotes and paused manual attempts without side effects](../apps/api/test/public-alerts.test.js)
  - [Hono public SEC event reads retain source evidence, consume ids once and reject stale scope changes](../apps/api/test/public-alerts.test.js)
  - [manual close alerts can check while scheduling is disabled and cannot reuse ticker screens or deliver remote notices](../apps/api/test/public-alerts.test.js)
  - [public alert form parses source-specific fields and exact values without inferred identifiers](../apps/web/test/public-alerts.test.js)
  - [prediction detail panel binds both CLOB sides to its selection and keeps untimed legacy details separate](../apps/web/test/public-alerts.test.js)
  - [three locales show prices, timezone, verified outcome, source links and retained dates only when content is visible](../apps/web/test/public-alerts.test.js)
  - [earlier event notices still verify count and evidence while contradictory or arbitrary links remain hidden](../apps/web/test/public-alerts.test.js)

## F31

**通知中心**　T/E

收件箱 › 通知投递与隐私、手机提醒、未读筛选和逐条发送确认

手机同时显示 12 位和二维码，电脑可照抄或扫码，不需要复制。公开版经单次加密中转，可跳过中转仅扫码。本人绑定、逐条发送分开审核。 未隐藏的未读通知显示核对入口和配对状态，点击可定位到手机提醒，配对后可回到原通知。 交接完成后可手输或主动复制纯数字，失败可重试。 手机通知中心保存最近 50 条本机通用提醒，支持点击定位、重开和本机标读，配对入口独立。 Mac 顶栏提供大二维码绑定手机提醒，原有 12 位回执及本人核验保留。

- 界面组件　[`NotificationCenter`](../apps/web/src/features/inbox/NotificationCenter.tsx)、[`NotificationRetention`](../apps/web/src/features/inbox/NotificationRetention.tsx)、[`NotificationDelivery`](../apps/web/src/features/inbox/NotificationDelivery.tsx)、[`RemoteNotification`](../apps/web/src/features/inbox/RemoteNotification.tsx)、[`RemotePushStatus`](../apps/web/src/features/inbox/RemoteNotification.tsx)、[`PhoneAlerts`](../apps/web/src/features/inbox/PhoneAlerts.tsx)、[`ShowPairCode`](../apps/web/src/shared/PairingCode.tsx)、[`EnterPairCode`](../apps/web/src/shared/PairingCode.tsx)、[`ScanCode`](../apps/web/src/shared/PhoneQr.tsx)、[`DesktopReceipt`](../apps/web/src/features/inbox/DesktopReceipt.tsx)、[`usePhonePairing`](../apps/web/src/features/inbox/usePhonePairing.ts)
- 应用服务　[`list`](../packages/application/src/notification-retention.ts)、[`markRead`](../packages/application/src/personal-workspace.ts)、[`preview`](../packages/application/src/notification-push.ts)、[`deliver`](../packages/application/src/notification-push.ts)
- [接口](../apps/api/src/response-contracts.ts)　`GET /api/inbox/notices`、`POST /api/inbox/:id/read`、`GET /api/inbox/retention`、`PATCH /api/inbox/retention`、`POST /api/inbox/retention/archive`、`POST /api/inbox/notices/:id/restore`、`GET /api/inbox/push`、`POST /api/human/notification-push/preview`、`POST /api/human/notification-push/send`、`GET /api/inbox/notifications`、`GET /api/human/iphone-alerts`、`POST /api/human/iphone-alerts/invite`、`POST /api/human/iphone-alerts/enroll`、`POST /api/human/iphone-alerts/disconnect`、`POST /api/human/iphone-alerts/preview`、`POST /api/human/iphone-alerts/send`、`POST /api/human/iphone-alerts/verify`
- 原验收条件　通知有未读、标读、过滤、保留周期与隐私控制；本地/桌面/远端投递能力及失败状态明确。电脑提醒配对码和手机回执码分别不超过 15 个字符，完整加密数据由程序传递。手机用系统相机扫码后，点链接直达 trading agent 的提醒配对页，应用内扫码自动填入短码。通知授权、本人绑定与每次发送分别确认。同一张手机回执同时提供 12 位数字和二维码。电脑可直接照抄数字自动核对或扫码，均无需复制或剪贴板。公开手输只经短时加密回执服务，保留不经中转的扫码选择。未隐藏的活动未读通知保留「核对 iPhone 提醒」入口并显示当前配对状态。未绑定时定位配对栏，绑定后可返回原通知。状态读取失败时只允许重新检查，恢复绑定不恢复发送确认。手机收到有效交接确认后才展示可手输的回执码，点「复制 12 位回执码」只复制与屏幕相同的 12 位纯数字。电脑分别支持逐位键入、粘贴数字和扫码，无需复制完整密文。手机右上角铃铛默认显示本机收到的历史通知，支持重开回看、按未读筛选和本机标读，配对另设入口。点系统通知可到手机通知中心。仅展示固定通用提示和时间，保留电脑未读状态和逐条人工确认。电脑工作台顶部可直接打开手机提醒绑定大二维码，手机扫码后沿用原有 12 位回执和本人核对流程。安装二维码与绑定邀请分开，重开沿用有效邀请，已绑定时不自动换绑。
- 关联行为测试
  - [eligibility uses exact last-change cutoff, preserves unread/future/archived notices and ignores untrusted creation dates](../packages/trading/test/notification-retention.test.js)
  - [desktop feed exposes only notification identity/read state and never orders or private text](../apps/api/test/composition.test.js)
  - [notification settings opt in to only the fixed personal channel and reject shared credential references](../packages/trading/test/notification-push.test.js)
  - [disabled push never reads environment values and missing credentials cannot create a permit](../packages/trading/test/notification-push.test.js)
  - [a human local review is side effect free, with no approval by the model or by a background task](../packages/trading/test/notification-push.test.js)
  - [notification review binds browser, revision, local process, item, time and explicit consent](../packages/trading/test/notification-push.test.js)
  - [only active unread notices are eligible and changed revisions invalidate old reviews](../packages/trading/test/notification-push.test.js)
  - [fixed validation and send requests never forward the notification, proof, session or financial details](../packages/trading/test/notification-push.test.js)
  - [concurrent attempts and replay after database reopen are refused once the attempt is reserved](../packages/trading/test/notification-push.test.js)
  - [revocation, a new notice revision or expiry during validation prevent the message request](../packages/trading/test/notification-push.test.js)
  - [failed or ambiguous recipient checks never send any notification](../packages/trading/test/notification-push.test.js)
  - [only successful JSON receipts are marked queued, invalid or missing evidence stays unknown](../packages/trading/test/notification-push.test.js)
  - [lost response after dispatch is not retried, even if a late acceptance appears](../packages/trading/test/notification-push.test.js)
  - [push timeout bounds both an uncooperative transport and a response stream that never finishes](../packages/trading/test/notification-push.test.js)
  - [failed reservation audit prevents network access and rolls back the claim](../packages/trading/test/notification-push.test.js)
  - [failed receipt audit preserves the durable pending claim and disallows another attempt](../packages/trading/test/notification-push.test.js)
  - [malformed persisted delivery states cannot silently enable another push](../packages/trading/test/notification-push.test.js)
  - [notification channel is disabled by default in the standalone runtime and does not expose secrets](../apps/api/test/notification-push.test.js)
  - [notification delivery enforces origin, CSRF, strict input and an authenticated single-session review](../apps/api/test/notification-push.test.js)
  - [confirmed push returns a scoped receipt, replay stays blocked and no local read state or orders change](../apps/api/test/notification-push.test.js)
  - [read state changes after review block attempted delivery and an invalid projection is never exposed](../apps/api/test/notification-push.test.js)
  - [manual channel configuration and its failure states are explicit in three languages](../apps/web/test/notification-push.test.js)
  - [manual notification receipts distinguish queue acceptance, rejection, no recipient, cancellation and unknown](../apps/web/test/notification-push.test.js)
  - [hidden notification removes the remote controls, receipt and original content, read items offer only history](../apps/web/test/notification-push.test.js)
  - [desktop show and click observations are counted separately from attempts and never mark a notice read](../apps/web/test/desktop-delivery.test.js)
  - [desktop callbacks from released handles or revoked permissions cannot open a private view](../apps/web/test/desktop-delivery.test.js)
  - [desktop events during platform construction cannot report more shows than attempts](../apps/web/test/desktop-delivery.test.js)
  - [one encrypted Web Push uses only the enrolled Apple endpoint and an active per-notice desktop confirmation](../packages/trading/test/iphone-alerts.test.js)
  - [private alert pairing accepts two 12-digit codes only with the original encrypted receipt and desktop consent](../packages/trading/test/iphone-alerts.test.js)
  - [pending phone codes fail closed on clock expiry, cancellation, repeated errors or a different invitation](../packages/trading/test/iphone-alerts.test.js)
  - [private alert lookups limit guessing and never grant a research or trading session](../packages/trading/test/iphone-alerts.test.js)
  - [private receipt transport is opt-in and never confers mobile research, trading or send permissions](../apps/api/test/private-mobile.test.js)
  - [public receipt lookup is bound to the desktop, not the digits alone, and verification never grants delivery](../packages/trading/test/iphone-alerts.test.js)
  - [private receipts and direct scans work without contacting a relay, including an unavailable peer](../packages/trading/test/iphone-alerts.test.js)
  - [untrusted or unavailable delivery cannot unlock a receipt, while the original QR remains valid](../packages/trading/test/iphone-alerts.test.js)
  - [three missed lookups close the original lease without granting any new authority](../packages/trading/test/iphone-alerts.test.js)
  - [receipt completion cannot survive revocation, expiry or a new desktop invitation](../packages/trading/test/iphone-alerts.test.js)
  - [phone history accepts only its three local fields, never a message, a URL, an invalid time or a server ID](../apps/web/test/phone-history.test.js)
  - [phone history caps the most recent 50, orders concurrent arrivals, and keeps same-time alerts separate](../apps/web/test/phone-history.test.js)
  - [read all and clear are bound to the visible snapshot and never consume a new push](../apps/web/test/phone-history.test.js)

## F32

**自然语言订单预览与人工确认**　T

对话 › 拟定订单 › 单句填表或模型准备草案 / 收件箱 › 冻结、Human in the loop 与同一订单回执

模型只可拟单和查单。单笔查询核对账户、原单和数量，未匹配时保留历史标记。已验本地模型与合成网关，预览由本人单次复核，真实券商 PAPER 联调仍待。 S268 一次经授权的股票 What-If 返回预估佣金和提示，审批卡分列预览提示和行情信息。未确认、提交或成交。 S270 启动不预览或自动发送。收件箱区分订单编号、撤单请求及未核实状态，三次独立审批通过合成回归。 S271 空白订单台可从对话选择股票合约并预览。逐层警告单独审核，回执身份不一致时停止。实际券商回报待验。 S274 用本轮匹配快照解释未激活和剩余数量。禁止把原单重新提交或凭同一账户同一合约的另一张预览绕过核对。 S275 当轮查单未匹配时显示历史数量并使旧确认失效。取得完整同单快照后才重新评估。

- 界面组件　[`TaskWorkbench`](../apps/web/src/features/chat/TaskWorkbench.tsx)、[`OrderCard`](../apps/web/src/features/inbox/OrderCard.tsx)、[`InboxFeature`](../apps/web/src/features/inbox/InboxFeature.tsx)、[`OrderTurnResult`](../apps/web/src/features/chat/OrderTurnResult.tsx)、[`orderPresentation`](../apps/web/src/features/inbox/order-presentation.ts)、[`useAccountSelection`](../apps/web/src/app/useAccountSelection.ts)、[`StockSentence`](../apps/web/src/features/chat/StockSentence.tsx)、[`parseStockSentence`](../apps/web/src/features/chat/stock-sentence.ts)
- 应用服务　[`draftOrder`](../packages/application/src/tasks/order-draft.ts)、[`prepare`](../packages/application/src/orders.ts)、[`confirm`](../packages/application/src/orders.ts)、[`release`](../packages/application/src/orders.ts)、[`checkExistingOrder`](../packages/application/src/tasks/order-check.ts)、[`requestedOrderStatus`](../packages/application/src/order-question.ts)、[`checkedOrderAnswer`](../packages/application/src/order-answer.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/draft_order`、`POST /api/order-drafts/:id/preview`、`POST /api/human/order-drafts/:id/challenge`、`POST /api/human/order-drafts/:id/confirm`、`POST /api/human/order-drafts/:id/release`、`POST /api/orders/:id/refresh`
- 原验收条件　对话生成冻结预览，收件箱由人点击Human in the loop后才执行；修改、超时、重放、伪造身份和后台提交均受服务端拒绝。
- 关联行为测试
  - [real persistent TradeFlow keeps preview, frozen approval and one-shot submission behind Hono human routes](../apps/api/test/order-flow.test.js)
  - [Hono consumes a stale UI challenge without submitting and requires a fresh review after account activity](../apps/api/test/order-flow.test.js)
  - [Hono release consumes this review without submitting and emits a private atomic release event](../apps/api/test/order-flow.test.js)
  - [queued dialogue fixture uses only draft_order, strips approval handles and hands off one preview to a separately revoked human card](../apps/api/test/chat-stream.test.js)
  - [session-specific review release cannot affect a different order, consume another browser card or race confirmation twice](../apps/api/test/api.test.js)
  - [refresh waits for all open reviews even if one release fails and cannot re-enable an old confirmation](../apps/web/test/challenge-session.test.js)
  - [a selected account is never silently added to a model draft with no specified account](../packages/trading/test/order-check.test.js)
  - [late guards reject authority changes and wrong contract terms even for the same account and order ID](../packages/trading/test/order-check.test.js)
  - [nested session and human review handles are rejected before reaching chat task results](../packages/trading/test/order-check.test.js)
  - [a status lookup shows the observed state, account and exact raw quantities without draft or confirmation advice](../apps/web/test/order-turn.test.js)
  - [no match is labelled separately from the previous receipt and its numbers in all languages](../apps/web/test/order-turn.test.js)
  - [legacy saved lookups never suggest confirming or repeating an acknowledged order](../apps/web/test/order-turn.test.js)
  - [an empty or hidden task does not disclose previous IDs, fields, receipt, controls or status](../apps/web/test/order-turn.test.js)
  - [new and legacy unsubmitted previews retain their action boundary and no live controls](../apps/web/test/order-turn.test.js)
  - [unknown status and missing receipt fields stay unknown, with no guessed zeros or HTML](../apps/web/test/order-turn.test.js)
  - [direct status task reads one broker receipt, repeats idempotently and preserves it separately when a later session cannot locate the order](../apps/api/test/chat-stream.test.js)
  - [direct order tasks enforce session selection even without chatId, and refuse mismatched identities before gateway reads](../apps/api/test/chat-stream.test.js)
  - [a switch away and back during direct status lookup cancels the response and prevents a stale receipt write](../apps/api/test/chat-stream.test.js)
  - [a changed broker ID and declining observed quantities cannot replace a previous status through the task endpoint](../apps/api/test/chat-stream.test.js)
  - [a bound explicit status question cannot be transformed into a draft write or a different lookup by a model](../packages/trading/test/order-question.test.js)
  - [refresh rechecks the explicit source account even when the tool omits it](../packages/trading/test/order-question.test.js)
  - [order result guidance separates existing receipts, unlocated orders and draft previews without untrusted text](../packages/trading/test/order-question.test.js)
  - [an unmatched inbox lookup separates previous receipt from the latest missing record across languages](../apps/web/test/language-orders.test.js)
  - [single lookup streams only checked facts and keeps the raw assistant response private across replay](../apps/api/test/chat-stream.test.js)
  - [single lookup without trade grants refuses a claimed fill without starting an order read](../apps/api/test/chat-stream.test.js)
  - [only one matching current observation can supply verified share or contract units in all three languages](../packages/trading/test/order-answer.test.js)
  - [a missing order never exposes previous quantities as current or infers a failure](../packages/trading/test/order-answer.test.js)
  - [denial, mismatch, replayed data, malformed sources or multiple responses cannot imply a fill](../packages/trading/test/order-answer.test.js)
  - [fractional stock fills retain the reported precision and fractional option fills are refused](../packages/trading/test/order-answer.test.js)
  - [terminal outcomes and prior confirmation challenges keep the broker quantities distinct from review actions](../packages/trading/test/order-answer.test.js)
  - [connected mode requires the broker source and preserves an acknowledged zero fill](../packages/trading/test/order-answer.test.js)
  - [isolated order harness rejects tool attempts carrying changed terms, unsupported actions or no receipt match](../apps/trading-agent/test/order-local-model.test.js)
  - [IBKR: DUT preview uses exact identity, fixed contract, and only the what-if endpoint](../packages/trading/test/ibkr-paper-identity.test.js)
  - [PAPER preview displays escaped broker warnings and distinguishes the quote time from receipt time](../apps/web/test/language-orders.test.js)
  - [IBKR: the inbox distinguishes receipt, pending cancellation and unknown cancellation in every locale](../apps/web/test/language-orders.test.js)
  - [IBKR: a working order in the second snapshot blocks a conflicting preview](../packages/trading/test/ibkr-paper-boundary.test.js)
  - [IBKR: conflicting submission IDs or echoed fields never bind a different order to the approved draft](../packages/trading/test/order-state.test.js)
  - [IBKR: mixed, suppressed, repeated or incomplete warnings stay uncertain and cannot be answered again](../packages/trading/test/order-state.test.js)
  - [IBKR: a matched inactive receipt explains outstanding quantity without claiming acceptance or cancellation](../packages/trading/test/order-answer.test.js)
  - [IBKR: inactive order cards disclose the matched cancellation restriction and conflicting validity without offering changes](../apps/web/test/language-orders.test.js)
  - [IBKR: Inactive preserves an uncertain original, disallows review, and can be refreshed into a working order](../packages/trading/test/order-state.test.js)
  - [IBKR reconnect: both a saved gap and a transient miss make an old working receipt read-only](../apps/web/test/order-presentation.test.js)
  - [IBKR reconnect: the inbox separates historical fills from a missing order across all three languages](../apps/web/test/language-orders.test.js)
  - [IBKR reconnect: a missing inactive order stays marked across reads until an identical full observation returns](../packages/trading/test/order-state.test.js)
  - [IBKR reconnect: the persisted inbox rejects cancel and replacement actions after a lost working order](../apps/api/test/order-flow.test.js)
  - [the read-only command flags incomplete status, missing time in force and unresolved quantity evidence independently](../packages/trading/test/ibkr-order-readback.test.js)
  - [order readback refuses contradictory client, quantity and execution aliases](../packages/trading/test/ibkr-order-readback.test.js)
  - [a local stock sentence prepares editable terms only, with a fresh contract selection and no authority](../apps/web/test/stock-sentence.test.js)
  - [the whole sentence must identify one unambiguous USD regular-session limit purchase or long exit](../apps/web/test/stock-sentence.test.js)
  - [the optional stock sentence starts empty in all three languages without collecting account or submission fields](../apps/web/test/language-task-forms.test.js)

## F33

**修改待确认订单参数**　H/G

对话 › 订单草案，收件箱 › 编辑并比较差异

修改先显示字段差异，再生成新版本。原预览与确认失效，不直接改单。

- 界面组件　[`OrderDraftEditor`](../apps/web/src/features/inbox/OrderDraftEditor.tsx)、[`OrderFieldDiff`](../apps/web/src/features/inbox/OrderFieldDiff.tsx)
- 应用服务　[`previewEdit`](../packages/application/src/orders.ts)、[`upsert`](../packages/application/src/orders.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/order-drafts/:id/edit-preview`、`PATCH /api/order-drafts/:id`
- 原验收条件　自然语言或UI修改草案形成新版本，旧预览和审批失效，订单差异对人可见且重新校验。
- 关联行为测试
  - [changing an instrument cannot silently reuse the displayed old contract or multiplier](../packages/trading/test/order-edits.test.js)
  - [a draft edit invalidates both the browser challenge and stored approval](../apps/api/test/order-flow.test.js)

## F34

**止盈止损、条件规则、复杂订单**　T/E/D

对话 › 条件与多腿演练 › 查看条款、查询各腿规则或核对参考股票 / IBKR 期权链

按本人输入核对规则与每条腿。仅只读查询单项合约订单类型和有效期，未授权券商触发、OCO、组合或自动交易。

- 界面组件　[`TaskWorkbench`](../apps/web/src/features/chat/TaskWorkbench.tsx)、[`ConditionalWorkspace`](../apps/web/src/features/positions/ConditionalWorkspace.tsx)、[`OrderStudy`](../apps/web/src/features/chat/OrderStudy.tsx)、[`StudyFields`](../apps/web/src/features/chat/OrderStudyForm.tsx)、[`StudySummary`](../apps/web/src/features/chat/OrderStudySummary.tsx)、[`OrderCard`](../apps/web/src/features/inbox/OrderCard.tsx)、[`IbkrOptionTable`](../apps/web/src/features/chat/IbkrOptionResearch.tsx)、[`StudyRuleRead`](../apps/web/src/features/chat/StudyRuleRead.tsx)、[`studyRules`](../apps/web/src/features/chat/study-rules.ts)、[`blockedMeaning`](../apps/web/src/features/chat/study-rules.ts)、[`missingStudyTypes`](../apps/web/src/features/chat/study-rules.ts)
- 应用服务　[`create`](../packages/application/src/conditional-paper.ts)、[`evaluate`](../packages/application/src/conditional-paper.ts)、[`createOrderStudies`](../packages/application/src/order-study.ts)、[`ibkrOptionResearch`](../packages/application/src/ibkr-option-research.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/local-conditions/query`、`POST /api/human/local-conditions`、`POST /api/human/local-conditions/:id/cancel`、`POST /api/human/local-conditions/:id/evaluate`、`POST /api/human/order-studies/query`、`POST /api/human/order-studies/create`、`POST /api/human/order-studies/check`、`POST /api/human/order-studies/cancel`、`POST /api/human/order-drafts/:id/challenge`、`POST /api/tasks/research_market`
- 原验收条件　支持止盈/止损/条件/OCO和多腿的可表达规则及券商能力校验；不支持时明确阻断，已审批券商条件单后续触发范围在确认卡披露。
- 关联行为测试
  - [actual Hono conditional workflow preserves OCO mutual exclusion and idempotency without a token, approval or broker action](../apps/api/test/conditional-workspace.test.js)
  - [conditional HTTP refuses auth/CSRF/scope/unknown keys and conflicting or stale quotes without persisting drafts](../apps/api/test/conditional-workspace.test.js)
  - [order study atomic combo uses ratio, multiplier and all units, minimum credit and maximum debit to one cent](../packages/trading/test/order-study.test.js)
  - [order study matches both OCO directions at equality, suppresses the sibling even on a gap and never accesses orders](../packages/trading/test/order-study.test.js)
  - [Hono order study checks the full mixed structure without dispatching, authorizing or preparing a broker order](../apps/api/test/conditional-workspace.test.js)
  - [order study forms retain conid, ratio, option unit, fee, side, window and trigger across all branches](../apps/web/test/order-study.test.js)
  - [IBKR: shared format binds user input, HTML, API and deployment to exact DU and observed DUT shapes](../packages/trading/test/ibkr-paper-identity.test.js)
  - [IBKR: study, monitoring, funding, budget and protection keep the same exact PAPER account](../packages/trading/test/ibkr-paper-identity.test.js)
  - [a user-requested buy-side stock rule observation uses the research tool and discloses neither account permissions nor native OCO approval](../packages/trading/test/ibkr-option-research.test.js)
  - [saved combo studies can request read-only rules per leg through the existing market tool without disclosing the plan or inferring approvals](../packages/trading/test/ibkr-option-research.test.js)
  - [wrong account, missing scopes and an interrupted multi-leg read cannot reuse partial results](../packages/trading/test/ibkr-option-research.test.js)
  - [a different conid, multiplier, agency, source instant or side invalidates the entire study read](../packages/trading/test/ibkr-option-research.test.js)
  - [a price condition verifies its different reference stock independently with a symbol-only lookup and no order rules or quotes](../packages/trading/test/ibkr-option-research.test.js)
  - [the same underlying is reused only when its contract agrees, including option legs](../packages/trading/test/ibkr-option-research.test.js)
  - [a missing or mismatched reference discards the entire condition, including a late result after cancellation](../packages/trading/test/ibkr-option-research.test.js)
  - [two valid leg reports must still agree on shared underlying identity and the contract rule source must be unambiguous](../packages/trading/test/ibkr-option-research.test.js)
  - [order study distinguishes trigger-time exclusion, split-fill risk and conditional order types from ordinary limits](../packages/trading/test/ibkr-option-research.test.js)
  - [Synthetic OCO and combo outcomes are valid for their exact rules](../packages/trading/test/order-study-response.test.js)
  - [No native approval or split is accepted for these observations](../packages/trading/test/order-study-response.test.js)
  - [OCO uses last for exclusion even when the quote gaps beyond the chosen limit](../packages/trading/test/order-study-response.test.js)
  - [the reference controls a price condition, the traded contract sets the limit and cash flow](../packages/trading/test/order-study-response.test.js)
  - [a combo binds the same set of quotes to the declared leg order, units, multiplier and amounts](../packages/trading/test/order-study-response.test.js)
  - [a study page cannot present a duplicate revision as another rule](../packages/trading/test/order-study-response.test.js)
  - [Hono binds valid study replies to the requested observation, action and revision](../apps/api/test/conditional-workspace.test.js)
  - [a selected study cannot change terms or replace its last quote while closing or expiring](../packages/trading/test/order-study.test.js)
  - [an older study event must still reconcile when replayed after another observation and restart](../packages/trading/test/order-study.test.js)

## F35

**实盘下单、撤单、换汇、实盘跟投**　D/G

收件箱 › 查单、改价、撤单与替换计划 / PAPER 换汇、策略资金跟踪 / 待核原单独立活动

仅获准的模拟账户。独立启用原单改价和美元支出换汇，按本人会话逐次核对预览、警告、撤单与订单状态。资金跟踪只调整本地计划，不划款。外部 IBKR PAPER 仍待验收，LIVE 拒绝。 S268 DUT 账户已贯通订单、改单、换汇的输入和固定路径。实际只调用一次 What-If。没有测试外部写入或结算。 S270 同单改价从相符的结构化字段核价。撤单拒绝保留原单与占用，最终状态需独立快照。合成生命周期通过，外部回报及结算待验。 S271 核对单笔下单、警告与撤单回执。错误与订单编号并存、重复警告、拒绝警告后收到矛盾回报时保留待核状态。个人 PAPER 全流程及结算待验。 S274 未激活时保留查单，收起改价、撤单及替代单操作。只有独立核实原单状态后才能重新评估。外部 PAPER 有效挂单、改价及撤单仍待核验。LIVE 未开放。 S275 未匹配的原单可继续只读查询，阻断改价、撤单、替代和重复预览。单笔详情单独显示，不据此更新成交或释放占用。实际改撤待验。

- 界面组件　[`OrderCard`](../apps/web/src/features/inbox/OrderCard.tsx)、[`OrderReplacement`](../apps/web/src/features/inbox/OrderReplacement.tsx)、[`FundingTracking`](../apps/web/src/features/inbox/FundingTracking.tsx)、[`FundingReview`](../apps/web/src/features/inbox/FundingReview.tsx)、[`PaperAmendment`](../apps/web/src/features/inbox/PaperAmendment.tsx)、[`AmendmentReview`](../apps/web/src/features/inbox/AmendmentReview.tsx)、[`AmendmentRecord`](../apps/web/src/features/inbox/AmendmentReview.tsx)、[`PaperConversion`](../apps/web/src/features/inbox/PaperConversion.tsx)、[`ConversionReview`](../apps/web/src/features/inbox/ConversionReview.tsx)、[`ConversionHistory`](../apps/web/src/features/inbox/ConversionReview.tsx)、[`orderPresentation`](../apps/web/src/features/inbox/order-presentation.ts)、[`ActivityCheck`](../apps/web/src/features/inbox/ActivityCheck.tsx)
- 应用服务　[`refresh`](../packages/application/src/orders.ts)、[`plan`](../packages/application/src/order-replacement.ts)、[`watch`](../packages/application/src/order-monitor.ts)、[`FundingTrackingService`](../packages/application/src/funding-tracking.ts)、[`freezeTracking`](../packages/application/src/funding-decision.ts)、[`PaperAmendments`](../packages/application/src/paper-amendment.ts)、[`verifyDispatch`](../packages/application/src/amendment-checks.ts)、[`recordAmendment`](../packages/application/src/amendment-outcomes.ts)、[`PaperConversions`](../packages/application/src/paper-conversion.ts)、[`verifyConversionDispatch`](../packages/application/src/conversion-checks.ts)、[`observedConversion`](../packages/application/src/conversion-outcomes.ts)、[`createHistoryCheck`](../packages/application/src/ibkr-history.ts)、[`OrderReplacements`](../packages/application/src/order-replacement.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/orders/:id/refresh`、`POST /api/human/orders/:id/replacement/plan`、`POST /api/human/orders/:id/replacement/draft`、`PUT /api/monitoring/orders/:id`、`POST /api/human/funding/status`、`POST /api/human/funding/review`、`POST /api/human/funding/release`、`POST /api/human/funding/confirm`、`POST /api/human/amendments/status`、`POST /api/human/amendments/review`、`POST /api/human/amendments/release`、`POST /api/human/amendments/confirm`、`POST /api/human/amendments/reconcile`、`POST /api/human/conversions/status`、`POST /api/human/conversions/review`、`POST /api/human/conversions/confirm`、`POST /api/human/conversions/release`、`POST /api/human/conversions/reconcile`、`POST /api/human/orders/:id/history`
- 原验收条件　实现提交/查单/撤单/改单/换汇/资金跟踪的状态及审批契约；当前只在获准PAPER能力范围验收，LIVE路径必须拒绝，不能以本条自动授权实盘。
- 关联行为测试
  - [replacement final cancellation requires explicit whole, bounded quantities and exact broker identity](../packages/trading/test/order-replacement.test.js)
  - [real persistent TradeFlow keeps preview, frozen approval and one-shot submission behind Hono human routes](../apps/api/test/order-flow.test.js)
  - [tracking is opt-in and shows a USD plan side by side with a dated independent observation](../packages/trading/test/funding-tracking.test.js)
  - [a signed change reallocates integer cents, pauses the plan atomically and clears the old report and timers](../packages/trading/test/funding-tracking.test.js)
  - [pause is available with revoked reads and stale balances, and resuming needs fresh comparable evidence](../packages/trading/test/funding-tracking.test.js)
  - [tracking rejects mismatched identities, incomplete scopes, malformed amounts and any request with financial authority](../packages/trading/test/funding-tracking.test.js)
  - [one-time cards are session-bound, renewable, cancellable, expiring and lost on service restart](../packages/trading/test/funding-tracking.test.js)
  - [failed reads and snapshot expiry invalidate pending decisions](../packages/trading/test/funding-tracking.test.js)
  - [pending or superseded funding reads fail closed across connections, including after a late snapshot is written](../packages/trading/test/funding-tracking.test.js)
  - [plan, snapshot, identity and read-policy changes invalidate every open card even when amounts agree](../packages/trading/test/funding-tracking.test.js)
  - [two connections can review concurrently but exactly one can change the frozen revision](../packages/trading/test/funding-tracking.test.js)
  - [transaction failure after changing a plan rolls back the change and the receipt together](../packages/trading/test/funding-tracking.test.js)
  - [a changed cash balance, inventory, obligations or reserve rejects SET without blocking a smaller covered proposal](../packages/trading/test/funding-tracking.test.js)
  - [history returns the last 30 revisions with gaps and modified receipts detected](../packages/trading/test/funding-tracking.test.js)
  - [source quality enforces immutable matching snapshots, complete USD coverage, and valid observation times](../packages/trading/test/funding-tracking.test.js)
  - [tracking does not grant order approval and changing tracking after a human order review blocks submit](../packages/trading/test/funding-tracking.test.js)
  - [a tracked approval cannot follow a replacement chain or switch to another source](../packages/trading/test/funding-tracking.test.js)
  - [funding endpoints require selected human session, exact scopes, values and CSRF without any broker access on rejection](../apps/api/test/funding-tracking.test.js)
  - [review details appear only in the selected session and cannot be approved by another browser, text, replay or query](../apps/api/test/funding-tracking.test.js)
  - [funding release, account round trip and expiry leave no plan or approval changes](../apps/api/test/funding-tracking.test.js)
  - [late snapshots are cancelled on account change and never reach local tracking history](../apps/api/test/funding-tracking.test.js)
  - [without a local plan explicit refresh never accesses the provider](../apps/api/test/funding-tracking.test.js)
  - [capital tracking is opt-in, selection-bound and inactive on mount in all three languages](../apps/web/test/funding-tracking.test.js)
  - [frozen tracking cards show exact signed cents, read sources, costs, plan changes and no confirmation secret](../apps/web/test/funding-tracking.test.js)
  - [tracking history distinguishes source expiry, no plan, paused plan and current records](../apps/web/test/funding-tracking.test.js)
  - [approved capital does not skip either submission or a later broker warning, and pause can still veto the reply](../packages/trading/test/funding-tracking.test.js)
  - [IBKR-shaped reads require the same gateway, matching paper identity and an independently dated USD valuation](../packages/trading/test/funding-tracking.test.js)
  - [tracking cannot go back to a snapshot older than the last comparable decision](../packages/trading/test/funding-tracking.test.js)
  - [price review locks exact economic terms and keeps the old allocation until the working order is observed](../packages/trading/test/paper-amendment.test.js)
  - [each broker warning requires a new human card with the same terms, never a second submission](../packages/trading/test/paper-amendment.test.js)
  - [unknown result survives restart, cannot be resubmitted, and heals by independently reading the changed limit](../packages/trading/test/paper-amendment.test.js)
  - [one-use reviews require a human browser, an unchanged selection, current revision and exact input grammar](../packages/trading/test/paper-amendment.test.js)
  - [only unfilled stock limits with no strategy or replacement binding may receive a price review](../packages/trading/test/paper-amendment.test.js)
  - [sell close repricing needs shares, a higher limit and room for the commission](../packages/trading/test/paper-amendment.test.js)
  - [changes to budget, sibling orders, source or configuration invalidate frozen terms before dispatch](../packages/trading/test/paper-amendment.test.js)
  - [transaction refuses a read-to-write race, missing receipt and approval conflicts](../packages/trading/test/paper-amendment.test.js)
  - [two independent connections, in-flight cancellation and new submission cannot race a reserved amendment](../packages/trading/test/paper-amendment.test.js)
  - [failed local reservation never writes and a rejected amendment leaves the original order working](../packages/trading/test/paper-amendment.test.js)
  - [partial fill while repricing retains observed quantity, does not infer a fill and subsequently requires replacement](../packages/trading/test/paper-amendment.test.js)
  - [terminal old terms can close an unresolved request without altering execution economics](../packages/trading/test/paper-amendment.test.js)
  - [expired warnings may be declined but never accepted and missing private history locks further review](../packages/trading/test/paper-amendment.test.js)
  - [invalid broker replies remain unknown, and an aborted client cannot reuse an approval](../packages/trading/test/paper-amendment.test.js)
  - [price arithmetic and transition rules reject stale times, invalid events and forged eligibility](../packages/trading/test/paper-amendment.test.js)
  - [a paused or expired request in the pacing queue is stopped before any broker mutation](../packages/trading/test/paper-amendment.test.js)
  - [a stopped warning reply must preserve the question for a separate human decision](../packages/trading/test/paper-amendment.test.js)
  - [prior verified fee ceiling survives a price change without a budget and malformed amounts fail closed](../packages/trading/test/paper-amendment.test.js)
  - [a separate opt-in subset is required and all transport writes are restricted to a single defined order](../packages/trading/test/ibkr-amendment.test.js)
  - [the amendment protocol reads the selected session, contract and position, prices a what-if and sends the original fields with only limit price changed](../packages/trading/test/ibkr-amendment.test.js)
  - [ambiguous book, missing machine-readable price, wrong identity, inactive or non-editable sources cannot authorize modification](../packages/trading/test/ibkr-amendment.test.js)
  - [paper session and position controls run before any amendment write and transport does not retry](../packages/trading/test/ibkr-amendment.test.js)
  - [the synchronous dispatch check runs after session checks before both transport writes](../packages/trading/test/ibkr-amendment.test.js)
  - [PAPER amendment routes expose no capability to unauthenticated or cross-account callers and reject query overrides](../apps/api/test/paper-amendment.test.js)
  - [PAPER price change needs an exact browser approval followed by a separate independent observation](../apps/api/test/paper-amendment.test.js)
  - [amendment challenge release, expiry and switching away then back invalidate the old confirmation](../apps/api/test/paper-amendment.test.js)
  - [selection changes during the final broker check abort before a reservation or amendment](../apps/api/test/paper-amendment.test.js)
  - [amendment warnings are separate from ordinary order replies and private reply IDs never reach public views](../apps/api/test/paper-amendment.test.js)
  - [existing order controls require a selected paper order and never request or accept anything on mount](../apps/web/test/paper-amendment.test.js)
  - [the human card distinguishes price, commission, quantity and the remaining risk in every language](../apps/web/test/paper-amendment.test.js)
  - [a frozen USD debit reserves fees and cash, then requires an independent fill lookup](../packages/trading/test/paper-conversion.test.js)
  - [each warning needs a distinct review, never a silent acknowledgement or an additional market order](../packages/trading/test/paper-conversion.test.js)
  - [partial fills require a fresh explicit cancel and a later terminal observation](../packages/trading/test/paper-conversion.test.js)
  - [session, account selection, permissions, exact action and revision are mandatory for one-use cards](../packages/trading/test/paper-conversion.test.js)
  - [changing reviewed fields on an in-process return value cannot mutate the server-held terms](../packages/trading/test/paper-conversion.test.js)
  - [only the same read source and DU paper allowlists can prepare, confirm and look up a conversion](../packages/trading/test/paper-conversion.test.js)
  - [a missing or changed quote, commission, balance, stale ledger or newly working order forces review before sending](../packages/trading/test/paper-conversion.test.js)
  - [a market quote expires after 30 seconds and an old warning can only be explicitly declined or checked](../packages/trading/test/paper-conversion.test.js)
  - [rolling 24 hour usage includes reserved fees and survives reopen, without treating expected proceeds as cash](../packages/trading/test/paper-conversion.test.js)
  - [a lost response is never retried, and only the matching client reference can recover the order](../packages/trading/test/paper-conversion.test.js)
  - [two independent writers and an ordinary stock approval cannot race the reserved currency order](../packages/trading/test/paper-conversion.test.js)
  - [a gate closed during pacing blocks the last write and restores the warning or marks a proven abort](../packages/trading/test/paper-conversion.test.js)
  - [a failed reservation rolls back, and missing acknowledgement persistence leaves a query-only submission after restart](../packages/trading/test/paper-conversion.test.js)
  - [a deleted or altered history entry closes the approval path instead of resetting the daily amount](../packages/trading/test/paper-conversion.test.js)
  - [cash, fee, precision and data consistency checks never substitute equity or rounded proceeds](../packages/trading/test/paper-conversion.test.js)
  - [unknown or contradictory receipts are retained for inspection, while an explicit rejection allows a new review](../packages/trading/test/paper-conversion.test.js)
  - [the original broker identity and sizes must agree even after a reported fill or a second query](../packages/trading/test/paper-conversion.test.js)
  - [a changed fill at cancel time is never treated as the reviewed amount](../packages/trading/test/paper-conversion.test.js)
  - [ambiguous warnings remain query-only, and a timed-out cancellation cannot be issued again](../packages/trading/test/paper-conversion.test.js)
  - [active strategy funds and any local allocations prevent currency conversion](../packages/trading/test/paper-conversion.test.js)
  - [clock reversal and loss of a session while rechecking a card invalidate dispatch](../packages/trading/test/paper-conversion.test.js)
  - [a disconnect and reconnect in another store invalidates the original conversion proof even with identical account data](../packages/trading/test/paper-conversion.test.js)
  - [FX remains opt-in with finite USD limits, distinct approved targets and a separate DU account](../packages/trading/test/ibkr-conversion.test.js)
  - [the transport refuses an unrestricted market payload, wrong account, target, size, extra field or missing final guard](../packages/trading/test/ibkr-conversion.test.js)
  - [pair identity, ledger and summary sources must agree before requesting a quote or sending a market conversion](../packages/trading/test/ibkr-conversion.test.js)
  - [quotes require fresh subscribed bid and ask, a matching contract, and an explicit USD commission](../packages/trading/test/ibkr-conversion.test.js)
  - [a preflight snapshot only warms up once and the exact same pair and quantity are used for estimates and submission](../packages/trading/test/ibkr-conversion.test.js)
  - [dispatch is checked at the final transport handoff for submission, reply and cancellation](../packages/trading/test/ibkr-conversion.test.js)
  - [only explicit human account selection, CSRF and all scopes may reach a conversion preview](../apps/api/test/paper-conversion.test.js)
  - [a currency card is one-use and private, with acknowledgement and observed fills carrying no approval capability](../apps/api/test/paper-conversion.test.js)
  - [release, expiry and switching away and back prevent currency approval reuse](../apps/api/test/paper-conversion.test.js)
  - [switching the selected account during final market verification cancels before submission](../apps/api/test/paper-conversion.test.js)
  - [individual warnings and cancellations are separately approved without exposing reply identifiers](../apps/api/test/paper-conversion.test.js)
  - [disconnecting the real read gate while a preview is pending aborts the read and invalidates earlier proof](../apps/api/test/paper-conversion.test.js)
  - [currency conversion does not authorize itself or request account facts when the inbox renders](../apps/web/test/paper-conversion.test.js)
  - [the frozen review shows a fixed debit, a non-guaranteed credit, quote, protected cash and one broker warning at a time](../apps/web/test/paper-conversion.test.js)
  - [verified broker fills show raw quantities and do not claim a settled balance or a repeatable confirmation](../apps/web/test/paper-conversion.test.js)
  - [separate deployment settings identify configured optional paper operations without claiming a verified connection](../packages/trading/test/integration-capabilities.test.js)
  - [ordinary trading stays locked if a currency reservation pointer or event is removed](../packages/trading/test/paper-conversion.test.js)
  - [IBKR: masked DUT account cannot be substituted in a route, order, conversion or amendment](../packages/trading/test/ibkr-paper-identity.test.js)
  - [IBKR stock info accepts a null multiplier but a null option multiplier never establishes a contract](../packages/trading/test/ibkr-paper-identity.test.js)
  - [IBKR: a cancellation request acknowledgment still requires an independent terminal snapshot](../packages/trading/test/order-state.test.js)
  - [IBKR: a matching detail can supply a structured limit and nullable UI fields without reusing execution prices](../packages/trading/test/ibkr-amendment.test.js)
  - [IBKR: a conflicting live price or unrelated status detail cannot supply the original limit](../packages/trading/test/ibkr-amendment.test.js)
  - [IBKR: a single matching acknowledgment preserves exact numeric or string IDs and never proves a fill](../packages/trading/test/order-state.test.js)
  - [IBKR: a contradictory reply to a decline is not evidence of a final rejection or a released commitment](../packages/trading/test/order-state.test.js)
  - [IBKR: only an unambiguous initial rejection closes the draft; an uncertain response recovers by lookup](../packages/trading/test/order-state.test.js)
  - [IBKR: Inactive preserves an uncertain original, disallows review, and can be refreshed into a working order](../packages/trading/test/order-state.test.js)
  - [IBKR: an immediate Inactive acknowledgement cannot be cancelled or mistaken for a final outcome](../packages/trading/test/order-state.test.js)
  - [IBKR: inactive broker state allows readback without review, editing or cancellation controls](../apps/web/test/order-presentation.test.js)
  - [IBKR: inactive order cards disclose the matched cancellation restriction and conflicting validity without offering changes](../apps/web/test/language-orders.test.js)
  - [IBKR: an inactive same-contract order blocks a second preview even when the list reports no fill](../packages/trading/test/ibkr-paper-boundary.test.js)
  - [IBKR: inactive order detail must match the original and keep conflicting time-in-force fields separate](../packages/trading/test/ibkr-paper-boundary.test.js)
  - [IBKR reconnect: an empty list and a single-order HTTP 503 return an unconfirmed observation with no retry of a write](../packages/trading/test/ibkr-paper-boundary.test.js)
  - [IBKR reconnect: a separate status is advisory only and must identify the same typed order with consistent quantities](../packages/trading/test/ibkr-paper-boundary.test.js)
  - [IBKR reconnect: a missing order cannot expand detail access or read a different account by reusing an identifier](../packages/trading/test/ibkr-paper-boundary.test.js)
  - [IBKR reconnect: the persisted inbox rejects cancel and replacement actions after a lost working order](../apps/api/test/order-flow.test.js)
  - [IBKR reconnect: an empty lookup cancels a stale review and blocks duplicate previews until fresh working evidence](../packages/trading/test/order-state.test.js)
  - [IBKR reconnect: missing lists and detail-only results never release a partial fill or confirm cancellation](../packages/trading/test/order-state.test.js)
  - [IBKR reconnect: the inbox separates historical fills from a missing order across all three languages](../apps/web/test/language-orders.test.js)
  - [the read-only command flags incomplete status, missing time in force and unresolved quantity evidence independently](../packages/trading/test/ibkr-order-readback.test.js)
  - [order readback refuses contradictory client, quantity and execution aliases](../packages/trading/test/ibkr-order-readback.test.js)
  - [independent history separates no activity, opposite side and same side, including delayed results, without an order decision](../packages/trading/test/ibkr-history.test.js)
  - [two simultaneous checks share one request, never free a reservation and avoid extra calls in the rate window](../packages/trading/test/ibkr-history.test.js)
  - [reject an entire group on mixed scope, inconsistent direction or missing fields](../packages/trading/test/ibkr-history.test.js)
  - [activity clues are bound to the human order route and cannot be requested for an unselected or stale account](../apps/api/test/api.test.js)
  - [a late historical clue is discarded on switching accounts, and unexpected broker fields do not pass the response schema](../apps/api/test/api.test.js)
  - [transaction history follows the numeric seven-day wire example and makes one request even after upstream failure](../packages/trading/test/ibkr-history.test.js)
  - [a failed service, a partial record and a verified empty list stay separate without exposing error bodies](../packages/trading/test/ibkr-history.test.js)
  - [failed observations surface the persisted retry time and remain read-only without resubmitting](../packages/trading/test/ibkr-history.test.js)
  - [a partial activity envelope reports only missing confirmation fields without assuming zero trades](../packages/trading/test/ibkr-history.test.js)
  - [only fixed evidence labels may travel with an incomplete history result](../packages/trading/test/ibkr-history.test.js)
  - [FX preflight refuses an apparently closed stock order when another field still shows a working order](../packages/trading/test/ibkr-conversion.test.js)
  - [FX reconciliation checks secondary references, amounts and instrument fields without mixing the debit and credit units](../packages/trading/test/ibkr-conversion.test.js)
  - [IBKR: unresolved local state prevents an old zero-fill cancellation from releasing capital](../packages/trading/test/order-receipt-continuity.test.js)
  - [IBKR: an old cancellation card cannot send another request once a pending cancellation is reported](../packages/trading/test/order-state.test.js)
  - [a human may explicitly align tracking with the newer checked protection snapshot without another broker request or approval](../apps/api/test/funding-tracking.test.js)

## F36

**多轮对话与上下文**　T

对话 › 本轮任务、历史轮次与多轮追问

按当前账户范围和会话保留明确固定的原文，选择和历史权限逐轮核对。新对话、分支与搜索不得沿用其他会话的私人范围。

- 界面组件　[`ChatFeature`](../apps/web/src/features/chat/ChatFeature.tsx)、[`ChatTurnHistory`](../apps/web/src/features/chat/ChatTurnHistory.tsx)、[`ChatConstraints`](../apps/web/src/features/chat/ChatConstraints.tsx)、[`ConstraintChange`](../apps/web/src/features/chat/ChatConstraints.tsx)、[`contextForChat`](../apps/web/src/features/chat/ChatConstraints.tsx)、[`ConstraintReceipt`](../apps/web/src/features/chat/ChatConstraints.tsx)
- 应用服务　[`send`](../packages/application/src/chat-turn.ts)、[`history`](../packages/application/src/chat-jobs.ts)、[`turnConstraints`](../packages/application/src/chat-context.ts)、[`requestedTaskAccounts`](../packages/application/src/tasks/diagnostics.ts)、[`requireHistoryScopes`](../packages/application/src/chat-context.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/chats/:id/turns`、`GET /api/chats/:id/turns`、`GET /api/chats/:id/turns/:turnId/events`
- 原验收条件　多轮研究和策略澄清保持已确认参数/账户/权限，切换上下文不泄露私有数据，压缩后关键约束可复原。
- 关联行为测试
  - [real AgentSession calls scoped tools, persists official JSONL tree and resumes from it](../packages/trading/test/pi-session-runtime.test.js)
  - [private history and attachment permissions are checked before any runner/import capability](../packages/trading/test/chat-turn-boundary.test.js)
  - [confirmed research text survives subsequent turns, explicit replacement and release without inheriting grants](../packages/trading/test/chat-turn-boundary.test.js)
  - [research constraints are restricted to manually sent plain text and reject forged persisted authors](../packages/trading/test/chat-turn-boundary.test.js)
  - [account change stops an in-flight research worker and fences event, replay and adoption under a different selection](../packages/trading/test/chat-jobs-boundary.test.js)
  - [selection revocation while queued prevents model launch and confirmed text persistence](../packages/trading/test/chat-jobs-boundary.test.js)
  - [native compaction keeps an exact separate user confirmation outside the summary and honours revoked account scopes](../packages/trading/test/pi-session-runtime.test.js)
  - [constraint projection without broker scope omits the selected identifier and rejects invalid scope widening](../packages/trading/test/pi-session-runtime.test.js)
  - [Hono uses the authenticated account selection for pinned text, replay and direct or async continuation](../apps/api/test/chat-stream.test.js)
  - [chat pin labels, source text, release and account mismatch stay distinct in every locale](../apps/web/test/language.test.js)
  - [selected conversation account rejects cross-account task arguments before any snapshot, ledger or order call](../packages/trading/test/task-composition.test.js)
  - [chat forks retain only the confirmed prefix and stay bound even when the replacement is the very first question](../packages/trading/test/workspace-features.test.js)
  - [unbound legacy history stays unbound and account filters precede both count and offset](../packages/trading/test/workspace-features.test.js)
  - [neither stale chat revisions nor missing history grants read any selected preferences or import attachments](../packages/trading/test/chat-turn-boundary.test.js)
  - [reply context reports use the historical consent, release and current account rather than what the assistant claimed](../apps/web/test/language.test.js)
  - [constraint reminder distinguishes released text and the authenticated account without leaking it outside broker scope](../packages/trading/test/pi-session-runtime.test.js)

## F37

**聊天持久保存与刷新回读**　T/H

对话 › 会话列表 › 历史轮次、恢复与分支

本地持久化轮次与原生 JSONL 分开管理。按游标恢复只读事件，分支不覆盖原会话。

- 界面组件　[`ChatTurnHistory`](../apps/web/src/features/chat/ChatTurnHistory.tsx)、[`ConversationActions`](../apps/web/src/features/chat/ConversationActions.tsx)、[`MessageActions`](../apps/web/src/features/chat/MessageActions.tsx)
- 应用服务　[`read`](../packages/application/src/chat-jobs.ts)、[`recover`](../packages/application/src/chat-jobs.ts)、[`forkChat`](../packages/application/src/workspace-features.ts)
- [接口](../apps/api/src/response-contracts.ts)　`GET /api/chats/:id/turns`、`POST /api/chats/:id/turns/:turnId/recover`、`GET /api/chats/:id/turns/:turnId/events`、`POST /api/chats/:id/fork`、`GET /api/chats/:id/native`
- 原验收条件　聊天刷新、重启、恢复和分支不丢原生JSONL，失败的流式请求标记中断而非偷偷重复执行。
- 关联行为测试
  - [durable checkpoints restore a fully trimmed turn after restart without replay and preserve session/scope checks](../packages/trading/test/chat-jobs-boundary.test.js)
  - [native fork keeps prefix before edited user turn and preserves source JSONL](../packages/trading/test/pi-session-runtime.test.js)

## F38

**会话重命名**　T

对话 › 选择会话 › 重命名

改名同时更新本地列表、详情与按标题检索的结果，保留原生内容及历史编号。

- 界面组件　[`rename`](../apps/web/src/features/chat/ChatFeature.tsx)
- 应用服务　[`update`](../packages/application/src/personal-workspace.ts)、[`searchChats`](../packages/application/src/workspace-features.ts)
- [接口](../apps/api/src/response-contracts.ts)　`PATCH /api/chats/:id`、`GET /api/workspace/chats/search`
- 原验收条件　会话重命名后列表、详情和搜索均立即使用新名称，重启回读一致。
- 关联行为测试
  - [chat rename updates full-database search without losing native messages or legacy metadata](../packages/trading/test/personal-workspace-boundary.test.js)
  - [expired session clears authorization; malformed responses and external paths fail closed](../apps/web/test/client.test.js)

## F39

**聊天/策略/通知统一搜索**　T/E

对话 › 顶部统一搜索 › 会话、策略或通知

先按权限过滤，再分页和计数。私有历史需要明确选择，不展示无权内容。

- 界面组件　[`UnifiedSearch`](../apps/web/src/app/UnifiedSearch.tsx)
- 应用服务　[`search`](../packages/application/src/workspace-search.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/search`
- 原验收条件　统一搜索聊天/策略/通知，按权限过滤且索引随改名更新，精确标题测试命中，无匹配给空态。
- 关联行为测试
  - [unified search filters private history before counts and pages, includes strategies and notifications, and observes renames](../apps/api/test/library-monitoring.test.js)

## F40

**置顶、取消置顶、删除**　E/H

对话 › 会话操作 › 置顶、回收站与恢复

置顶和回收独立于交易、账本与审计记录。回收可恢复，编辑另建分支。

- 界面组件　[`updateFlags`](../apps/web/src/features/chat/ChatFeature.tsx)、[`ConversationActions`](../apps/web/src/features/chat/ConversationActions.tsx)
- 应用服务　[`update`](../packages/application/src/personal-workspace.ts)、[`setChatDeleted`](../packages/application/src/workspace-features.ts)
- [接口](../apps/api/src/response-contracts.ts)　`PATCH /api/chats/:id`、`POST /api/chats/:id/trash`、`POST /api/chats/:id/restore`
- 原验收条件　置顶/取消/删除仅作用目标会话，明确删除确认与恢复策略，不级联删除交易账本或审计证据。
- 关联行为测试
  - [workspace edits create a separate branch, trash can restore, and native export remains native data](../apps/api/test/library-monitoring.test.js)
  - [chat rename updates full-database search without losing native messages or legacy metadata](../packages/trading/test/personal-workspace-boundary.test.js)

## F41

**消息复制、编辑、赞踩、反馈、分享**　E

对话 › 消息操作 › 分支、反馈、复制与分享预览

编辑生成新分支，分享先预览脱敏内容，再由本人确认。默认不对外发布。

- 界面组件　[`MessageActions`](../apps/web/src/features/chat/MessageActions.tsx)、[`SharePreview`](../apps/web/src/shared/SharePreview.tsx)
- 应用服务　[`forkChat`](../packages/application/src/workspace-features.ts)、[`record`](../packages/application/src/chat-feedback.ts)、[`preview`](../packages/application/src/share-preview.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/chats/:id/fork`、`POST /api/chats/:id/feedback`、`POST /api/shares/preview`、`POST /api/shares`、`POST /api/shares/:id/revoke`
- 原验收条件　支持复制、编辑、赞踩/反馈和显式分享；编辑生成分支，分享先预览脱敏范围并由人操作，默认私有。
- 关联行为测试
  - [feedback targets only a version-matched finished assistant message and preserves original content](../apps/api/test/library-monitoring.test.js)
  - [sharing previews exact masked text before human confirmation and rejects stale hash or source version](../apps/api/test/library-monitoring.test.js)

## F42

**文件和图片输入**　T/E/G

对话 › 输入区附图，资料与研究记录 › 导入文件

校验图像字节和文档格式，原文与提取内容分别标识。附件内容不能取得工具权限。

- 界面组件　[`attach`](../apps/web/src/features/chat/ChatFeature.tsx)、[`ResearchLibrary`](../apps/web/src/features/chat/ResearchLibrary.tsx)
- 应用服务　[`importDocument`](../packages/application/src/files.ts)、[`import`](../packages/application/src/files.ts)、[`send`](../packages/application/src/chat-turn.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/files`、`POST /api/chats/:id/turns`、`GET /api/files/:id`
- 原验收条件　支持PDF/TXT/MD/CSV及JPEG/PNG/GIF/WebP，校验类型/大小、解析错误和内容来源；恶意附件不授予工具权限。
- 关联行为测试
  - [HTTP image turn traverses real file import and Pi SDK as an image block, without execution access](../apps/api/test/chat-images.test.js)
  - [missing image scope, unsupported model, and forged image bytes never reach the model](../apps/api/test/chat-images.test.js)
  - [actual Hono PDF import and task research retain pages but require files scope independently](../apps/api/test/composition.test.js)

## F43

**English/简体/繁体**　T/E

对话 › 设置 › 界面语言与回复偏好

简体、繁体与英文的持久选择按轮次应用。保留数字、时区、代码与风险约束。问答质量按已核实的模型和样本说明。

- 界面组件　[`Settings`](../apps/web/src/app/App.tsx)、[`ChatFeature`](../apps/web/src/features/chat/ChatFeature.tsx)、[`DisplayInstant`](../apps/web/src/shared/DisplayInstant.tsx)、[`RestatementCheck`](../apps/web/src/features/chat/RestatementCheck.tsx)
- 应用服务　[`PreferencesService`](../packages/application/src/personal-workspace.ts)、[`send`](../packages/application/src/chat-turn.ts)
- [接口](../apps/api/src/response-contracts.ts)　`GET /api/settings`、`PATCH /api/settings`、`POST /api/chats/:id/turns`
- 原验收条件　简体/繁体/English界面与对话偏好可配置，数值、交易代码、时区和风险约束翻译不变义。
- 关联行为测试
  - [response preference is fixed at turn start and never rewrites question, scopes or earlier history](../packages/trading/test/chat-turn-boundary.test.js)
  - [overview raw rates, exact strings, timezone and unknown codes survive all locales; pagination stays ten rows and malformed data fails closed](../apps/web/test/language-market-overview.test.js)
  - [trading modes, directions, time references and numeric literals remain stable across the whole message catalogue](../apps/web/test/language-guarantees.test.js)
  - [visible JSX labels and native attributes use translations, including typed study field labels](../apps/web/test/language-guarantees.test.js)
  - [order study cutoff at midnight UTC is an allowed end but never a trigger instant in any language](../apps/web/test/order-study.test.js)
  - [native conversation preference resolves saved language, current instructions and minimized reference together](../packages/trading/test/pi-session-runtime.test.js)
  - [application instants preserve both sides of a repeated hour, original source text and the selected zone in all languages](../apps/web/test/language.test.js)
  - [per-turn output language guidance retains bounded literals and honors explicit instructions outside native history](../packages/trading/test/pi-session-runtime.test.js)
  - [isolated Pi SSE transport rehearsal uses the full ten tools and one synthetic task round trip without claiming real inference](../apps/trading-agent/test/local-research.test.js)
  - [literal restatement review notices changed time zones, symbols, signed values, modes and unsupported ratings without rewriting replies](../apps/web/test/language.test.js)
  - [three-language restatement notices isolate raw replies and leave exact complete responses visible](../apps/web/test/language.test.js)

## F44

**Pro 与订阅管理**　D/E

对话 › 设置 › 个人能力与限额

展示当前配置和限额，保留 Pro 对照。个人版不引入收费订阅或商业多租户。

- 界面组件　[`PersonalCapabilities`](../apps/web/src/app/PersonalCapabilities.tsx)、[`IntegrationCapabilities`](../apps/web/src/app/IntegrationCapabilities.tsx)
- 应用服务　[`personalCapabilities`](../packages/application/src/personal-capabilities.ts)
- [接口](../apps/api/src/response-contracts.ts)　`GET /api/capabilities/personal`
- 原验收条件　个人版无付费墙但展示功能配置与限额；保留Pro能力对照，计费/商业多租户不在既定个人范围，不以支付系统作为完成功能的必要条件。
- 关联行为测试
  - [personal capability report is available without model or subscription and has no business side effects](../apps/api/test/personal-capabilities.test.js)
  - [reported limits come from loaded configuration and omit credentials, endpoint paths and account identifiers](../apps/api/test/personal-capabilities.test.js)

## F45

**账户资料、关联、退出、删除**　E

对话 › 设置 › 个人资料、券商只读连接、字段与逐条记录管理，顶部退出

导出和删除前预览影响，账本与审计受保护。会话退出和断开券商是两个独立动作，真实连接待核验。

- 界面组件　[`ProfileSettings`](../apps/web/src/app/ProfileSettings.tsx)、[`BrokerReadSettings`](../apps/web/src/app/BrokerReadSettings.tsx)、[`PersonalDataSettings`](../apps/web/src/app/PersonalDataSettings.tsx)、[`logout`](../apps/web/src/app/App.tsx)、[`PersonalRecordSettings`](../apps/web/src/app/PersonalRecordSettings.tsx)
- 应用服务　[`updateProfile`](../packages/application/src/workspace-features.ts)、[`disconnect`](../packages/application/src/broker-read-connection.ts)、[`clear`](../packages/application/src/personal-data.ts)、[`PersonalRecordService`](../packages/application/src/personal-records.ts)
- [接口](../apps/api/src/response-contracts.ts)　`GET /api/profile`、`PATCH /api/profile`、`POST /api/human/broker-read/status`、`POST /api/human/broker-read/connect`、`POST /api/human/broker-read/disconnect`、`POST /api/human/personal-data/preview`、`POST /api/human/personal-data/export`、`POST /api/human/personal-data/clear`、`POST /api/logout`、`POST /api/human/personal-records/query`、`POST /api/human/personal-records/preview`、`POST /api/human/personal-records/export`、`POST /api/human/personal-records/remove`
- 原验收条件　个人资料、券商连接/断开、会话退出、数据导出/删除可用；删除先预览影响并保护不可误删的审计与账本要求。
- 关联行为测试
  - [HTTP exports carry selected original values only, and an intervening profile edit invalidates an export preview](../apps/api/test/personal-data.test.js)
  - [clear advances versions atomically, preserves unknown metadata and all protected records, and does not audit private values](../packages/trading/test/personal-data.test.js)
  - [human broker connection routes enforce session, origin, CSRF, scope and exact reviewed version](../apps/api/test/broker-read-connection.test.js)
  - [record removal blocks native, active, live, externally referenced and unmanaged data](../packages/trading/test/personal-records.test.js)
  - [record deletion is atomic with its receipt, protects every other kind and survives reopening](../packages/trading/test/personal-records.test.js)
  - [personal record API rejects a stale trash preview after restore and requires new explicit confirmation](../apps/api/test/personal-data.test.js)
  - [personal record logout revokes both field and record approvals across logins without erasing data](../apps/api/test/personal-data.test.js)
  - [personal record controls expose the three local categories without an automatic list, grant or confirmation](../apps/web/test/personal-data.test.js)

## F46

**手机应用与语音**　D/E

对话 › 问题框旁的麦克风与消息朗读，设置 › 移动访问，收件箱 › 手机提醒 › 在 iPhone 上打开

在对话输入框旁点麦克风，停止讲话后最终文字自动进入同一个问题框，由本人发送。朗读单独发起。系统权限及设备可用性依赖当前浏览器。

- 界面组件　[`VoiceInput`](../apps/web/src/features/voice/VoiceInput.tsx)、[`ReadAloud`](../apps/web/src/features/voice/ReadAloud.tsx)、[`PwaAccess`](../apps/web/src/app/PwaAccess.tsx)、[`PhoneInstall`](../apps/web/src/features/inbox/PhoneInstall.tsx)、[`PhoneQr`](../apps/web/src/shared/PhoneQr.tsx)
- 应用服务　[`start`](../packages/application/src/chat-jobs.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/chats/:id/turns`
- 原验收条件　提供移动端自适应与 PWA 访问、语音输入和朗读。点击问题框旁的麦克风直接开始，应用不重复询问，仅遵循系统授权。说完自动将最终文字填入同一可编辑输入框，保留已有文字，无独立核对或加入草稿步骤。用户主动发送，语音不能直接审批。无需商业原生应用上架。听写状态在原问题框内显示。取消或拒绝麦克风权限时保留输入，键盘出现时保留问题框与主要操作。
- 关联行为测试
  - [dictation preserves symbols/numbers, does not duplicate repeated results or send a draft](../apps/web/test/voice-access.test.js)
  - [dictation abort detaches callbacks and ignores already queued results across sessions](../apps/web/test/voice-access.test.js)
  - [a single final utterance completes once even when the browser does not signal end](../apps/web/test/voice-access.test.js)
  - [a manual stop cannot accept cancelled text, interim text or an explicit permission failure](../apps/web/test/voice-access.test.js)

## F47

**自然语言策略需求澄清**　T

对话 › 自然语言需求或策略与组合设计 › 补充参数

简体中文、繁体中文或英文逐句给出策略研究条件，补问缺项，查原文和换算，默认值逐项接受后保存。涉及资金与规则一律保持未运行。

- 界面组件　[`ChatFeature`](../apps/web/src/features/chat/ChatFeature.tsx)、[`TaskWorkbench`](../apps/web/src/features/chat/TaskWorkbench.tsx)、[`StrategyClarification`](../apps/web/src/features/chat/StrategyClarification.tsx)、[`StrategyParameterSources`](../apps/web/src/shared/StrategyParameterSources.tsx)
- 应用服务　[`designStrategy`](../packages/application/src/tasks/strategy.ts)、[`send`](../packages/application/src/chat-turn.ts)、[`clarification`](../packages/application/src/tasks/strategy-clarification.ts)、[`strategySources`](../packages/application/src/tasks/strategy-clarification.ts)、[`reviewBrief`](../packages/application/src/tasks/strategy-clarification.ts)、[`strategyDialogue`](../packages/application/src/strategy-dialogue.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/chats/:id/turns`、`POST /api/tasks/design_strategy`
- 原验收条件　自然语言策略提取可追问缺参，预算、时间、风险等保留用户/推导/默认来源，默认值需接受后才生效。
- 关联行为测试
  - [strategy preview asks for absent investment parameters and never persists or runs](../packages/trading/test/trading-tasks.test.js)
  - [rule task refuses silent allocation, missing data, extra free-text predicates and unaccepted changed budget](../packages/trading/test/strategy-rules.test.js)
  - [strategy text keeps exact human clauses, normalized units, instrument weights and ordered replacements](../packages/trading/test/strategy-clarification.test.js)
  - [traditional Chinese and English strategy clauses have distinct evidence for currency labels and literal codes](../packages/trading/test/strategy-clarification.test.js)
  - [ambiguous strategy phrases, negation, percentages without units and malformed numbers never provide an accepted value](../packages/trading/test/strategy-clarification.test.js)
  - [clarification asks for the missing fields without assuming a budget, currency, risk tolerance, horizon or trading time](../packages/trading/test/strategy-clarification.test.js)
  - [out of range concentration, unresolved instructions and sum conflicts cannot be saved by supplying a fake digest](../packages/trading/test/strategy-clarification.test.js)
  - [strategy acceptance binds reviewed original wording, current account, chat, UI session, scopes and conversions before saving](../packages/trading/test/strategy-clarification.test.js)
  - [accepted strategy evidence survives SQLite reload, exact version replay and a manual revision without running automatically](../packages/trading/test/strategy-clarification.test.js)
  - [model tools cannot confer USER status, promote an older proposal, submit a review digest or change authority via bindings](../packages/trading/test/strategy-clarification.test.js)
  - [unaccepted version cannot backtest with the stored values or a supplied replacement, even for legacy READY rows](../packages/trading/test/strategy-clarification.test.js)
  - [unaccepted rule proposals need all concrete plan fields, not a partial patch or a source-only change](../packages/trading/test/strategy-clarification.test.js)
  - [bounded text rounds and metadata are checked before saving or returning an acceptance digest](../packages/trading/test/strategy-clarification.test.js)
  - [human strategy review is tied to account selection revision even if the same account is reselected before saving](../apps/api/test/composition.test.js)
  - [strategy review endpoints refuse changed wording or chat identity and cannot inherit an unrelated prior question](../apps/api/test/composition.test.js)
  - [strategy text disclosures render the original clauses, conversions, pending defaults and errors in all languages without HTML execution](../apps/web/test/language.test.js)
  - [strategy dialogue binds only a referenced preceding user turn with research permission and no attachments](../packages/trading/test/strategy-clarification.test.js)
  - [preview instructions stay visible without becoming investment parameters and a do-not-save request remains binding](../packages/trading/test/strategy-clarification.test.js)
  - [native strategy preview hint is scoped to this user request and never persisted in session history](../packages/trading/test/pi-session-runtime.test.js)
  - [Hono strategy clarification and the actual model task share the previous user preview when explicitly requested](../apps/api/test/chat-stream.test.js)
  - [post-tool strategy vocabulary is fixed, scoped and absent from later turns and failed tools](../packages/trading/test/pi-session-runtime.test.js)
  - [decimal strategy weights keep their source, enforce position limits and reject mixed units](../packages/trading/test/strategy-clarification.test.js)

## F48

**原生策略卡、保存与规则版本**　T

对话 › 策略与组合设计 › 预览卡、保存和版本

个人规则卡显示条件和不可变版本，预览、保存和运行分开。未运行的卡片不显示活动监控。

- 界面组件　[`TaskWorkbench`](../apps/web/src/features/chat/TaskWorkbench.tsx)、[`TaskCard`](../apps/web/src/shared/task-cards.tsx)、[`StrategyRuleSummary`](../apps/web/src/shared/StrategyRuleSummary.tsx)
- 应用服务　[`designStrategy`](../packages/application/src/tasks/strategy.ts)、[`createTaskStrategies`](../packages/application/src/task-strategies.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/design_strategy`、`GET /api/strategies/:id`
- 原验收条件　策略卡展示假设、入出场、仓位、风险、版本和运行状态；预览与保存分离，未运行不能显示正在执行。
- 关联行为测试
  - [strategy cards identify immutable versions and keep historical save state distinct from current monitoring](../apps/web/test/strategy-workflow-render.test.js)
  - [task preview does not save, proposals stay inactive and accepted rule versions backtest and archive exact data](../packages/trading/test/strategy-rules.test.js)

## F49

**4 类、13 个事件/技术策略模板**　T/E

对话 › 规则模板 › 选择分类并核对参数

四类共十三个可审计模板。明确数据时点、去重、阈值和缺失策略，不依据未验证文本触发。

- 界面组件　[`StrategyTemplates`](../apps/web/src/features/chat/StrategyTemplates.tsx)
- 应用服务　[`designStrategy`](../packages/application/src/tasks/strategy.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/design_strategy`
- 原验收条件　覆盖来源记录的4类13个模板并可改参数；模板展开成可审计规则，有事件验证、去重和缺数据策略。
- 关联行为测试
  - [all thirteen source templates compile only explicit accepted parameters without applying examples or risk defaults](../packages/trading/test/strategy-rules.test.js)
  - [event templates evaluate actual verified point-in-time predicates, deduplicate and never act before availability](../packages/trading/test/strategy-rules.test.js)

## F50

**策略信号与定时检查配置**　E

对话 › 策略模板 › 信号频率、交易日历和时区

明确收盘和下一交易日开盘时间。后台只监控或拟单，不能补造缺少的日历。

- 界面组件　[`StrategyTemplates`](../apps/web/src/features/chat/StrategyTemplates.tsx)、[`StrategyMonitoring`](../apps/web/src/features/chat/StrategyMonitoring.tsx)
- 应用服务　[`designStrategy`](../packages/application/src/tasks/strategy.ts)、[`createStrategyControls`](../packages/application/src/strategy-controls.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/design_strategy`、`POST /api/strategy-monitors`、`POST /api/strategy-data`
- 原验收条件　频率、交易日历、时区、检查与执行时点可配置，收盘信号与次日开盘不静默改成09:31；后台仅监控/拟单。
- 关联行为测试
  - [weekly Friday closes fill at next supplied Monday open across DST, exactly 09:30 New York](../packages/trading/test/strategy-schedule.test.js)
  - [regular-session timestamps enforce exact seconds and handle DST, half-days and weekends explicitly](../packages/trading/test/strategy-rules.test.js)

## F51

**仓位上限与回撤暂停线**　E/G

对话 › 策略模板 › 仓位、回撤暂停与恢复

停用和明确限额分开，不默认接受暂停阈值。触发限制后恢复需人工核查。

- 界面组件　[`StrategyTemplates`](../apps/web/src/features/chat/StrategyTemplates.tsx)、[`StrategyMonitoring`](../apps/web/src/features/chat/StrategyMonitoring.tsx)
- 应用服务　[`designStrategy`](../packages/application/src/tasks/strategy.ts)、[`createStrategyControls`](../packages/application/src/strategy-controls.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/design_strategy`、`POST /api/strategy-monitors/pause`、`POST /api/strategy-monitors/resume`
- 原验收条件　仓位上限、回撤暂停及恢复规则显式接受并由程序执行；不偷偷加入25%暂停线，突破限额不生成可提交订单。
- 关联行为测试
  - [intrabar ambiguity is explicit, costs apply to both fills, and drawdown pause cannot automatically resume](../packages/trading/test/strategy-rules.test.js)
  - [strategy cards show the accepted structured rule and distinguish disabled risk limits from missing values](../apps/web/test/render.test.js)

## F52

**模拟运行、配额与状态管理**　T/E

对话 › 已保存策略 › 监控、暂停、恢复、结束与只读核验 PAPER 会话

本地监控与 PAPER 草案均在本机运行。可见名额、全局配额、选中 DU、监控修订、网关与账户白名单分别核对。本人可单次只读查询会话，核验不提交订单。隔离回放覆盖异常与撤销，实际券商 PAPER 环境待验。 S268 监控配置和任务授权识别 DUT 账号。只读检测未启动监控，真实策略生命周期仍待验证。

- 界面组件　[`StrategyMonitoring`](../apps/web/src/features/chat/StrategyMonitoring.tsx)、[`MonitorPaperSession`](../apps/web/src/features/chat/MonitorPaperSession.tsx)、[`MonitorObservationView`](../apps/web/src/features/chat/MonitorPaperSession.tsx)、[`MonitorFailureNotice`](../apps/web/src/features/chat/MonitorFailureNotice.tsx)、[`OrderCard`](../apps/web/src/features/inbox/OrderCard.tsx)
- 应用服务　[`createStrategyControls`](../packages/application/src/strategy-controls.ts)、[`reviewMonitorSession`](../packages/application/src/strategy-session.ts)、[`BrokerReadConnectionService`](../packages/application/src/broker-read-connection.ts)
- [接口](../apps/api/src/response-contracts.ts)　`GET /api/strategy-monitors`、`POST /api/strategy-monitors`、`POST /api/strategy-monitors/pause`、`POST /api/strategy-monitors/resume`、`POST /api/strategy-monitors/end`、`POST /api/strategy-monitors/replace-snapshot`、`POST /api/strategy-monitors/session`
- 原验收条件　本地策略监控和券商PAPER分别标识，具备运行/暂停/结束/恢复和配额；启动监控不授权提交，新订单逐笔确认。
- 关联行为测试
  - [actual Hono monitor lifecycle runs through explicit services, background evaluation and archive without submitting](../apps/api/test/strategy-controls.test.js)
  - [PAPER monitor draft events share the run task while incomplete drafts remain unapproved](../packages/trading/test/strategy-controls.test.js)
  - [monitor review only grants a scoped observation and binds both revisions](../packages/trading/test/strategy-session.test.js)
  - [monitor review refuses workers, omitted scopes, local or ended monitors and lost permission without an upstream read](../packages/trading/test/strategy-session.test.js)
  - [concurrent stop, edit, account change, revocation or abort discards a delayed monitor observation](../packages/trading/test/strategy-session.test.js)
  - [session reads project one selected account through GET only and withhold identity, aliases and session identifiers](../packages/trading/test/strategy-session.test.js)
  - [unknown, duplicated, unlisted selection and malformed upstream sessions are never PAPER evidence](../packages/trading/test/strategy-session.test.js)
  - [synthetic, mismatched and unconfigured gateways return local status without any broker contact](../packages/trading/test/strategy-session.test.js)
  - [read gate rejects incomplete scope, disabled reads and changed configuration even with a delayed provider](../packages/trading/test/strategy-session.test.js)
  - [monitor session HTTP requires CSRF, current explicit selection, draft mode and independent read scope before contact](../apps/api/test/strategy-controls.test.js)
  - [a synthetic monitor reports no broker contact even after session review and returns no observation after ending](../apps/api/test/strategy-controls.test.js)
  - [monitor session HTTP blocks local monitors and enforces capacity across distinct versions before and after a pause](../apps/api/test/strategy-controls.test.js)
  - [selection, monitor pause or read disconnect while HTTP is in flight suppresses the former session result](../apps/api/test/strategy-controls.test.js)
  - [a monitor offers the read-only check only to the selected account with separate scopes in all three languages](../apps/web/test/strategy-session.test.js)
  - [local and gateway reports distinguish all outcomes with time and no approval action](../apps/web/test/strategy-session.test.js)
  - [PAPER execution and monitor reads both reject duplicate or malformed session identities before preview](../packages/trading/test/ibkr-paper-boundary.test.js)
  - [revoked PAPER access pauses before evaluation, cannot resume via new data or a restart, and still permits ending](../packages/trading/test/strategy-controls.test.js)
  - [returning PAPER access after a forced pause needs a human resume and never duplicates an earlier draft](../packages/trading/test/strategy-controls.test.js)
  - [monitor notices keep failure codes, locale guidance and a matching local ID on the unsubmitted inbox draft](../apps/web/test/strategy-session.test.js)
  - [IBKR: account list and session both verify the single allowlist; an unknown ID never leaves this host](../packages/trading/test/ibkr-paper-identity.test.js)
  - [IBKR: study, monitoring, funding, budget and protection keep the same exact PAPER account](../packages/trading/test/ibkr-paper-identity.test.js)

## F53

**原生策略默认历史回测**　T/G

对话 › 策略详情 › 规则回测与明细

使用本人指定时段、成本、基准、资金与固定数据，缺失条件先阻断，保留逐笔明细。

- 界面组件　[`RuleBacktest`](../apps/web/src/features/chat/RuleBacktest.tsx)、[`RuleBacktestDetails`](../apps/web/src/features/chat/research/RuleBacktestDetails.tsx)、[`ResearchLibrary`](../apps/web/src/features/chat/ResearchLibrary.tsx)
- 应用服务　[`backtestRuleStrategy`](../packages/application/src/tasks/backtest.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/backtest_strategy`、`GET /api/backtests/:id`
- 原验收条件　单策略回测支持用户指定日期/资金/费用/基准，返回曲线、回撤、统计和交易明细；不支持的条件须拒绝或明确协商。
- 关联行为测试
  - [task preview does not save, proposals stay inactive and accepted rule versions backtest and archive exact data](../packages/trading/test/strategy-rules.test.js)
  - [equity charts preserve rule value and portfolio equity conventions without turning missing observations into zero](../apps/web/test/strategy-workflow-render.test.js)

## F54

**策略编辑/修订与删除入口**　T/E

对话 › 资料与研究记录 › 策略版本 › 修订或归档

修订产生新版本并保留原历史，归档需确认，已发生交易和审计不删除。

- 界面组件　[`StrategyRevision`](../apps/web/src/features/chat/StrategyRevision.tsx)、[`StrategyMonitoring`](../apps/web/src/features/chat/StrategyMonitoring.tsx)
- 应用服务　[`designStrategy`](../packages/application/src/tasks/strategy.ts)、[`createStrategyControls`](../packages/application/src/strategy-controls.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/design_strategy`、`GET /api/strategies/:id`、`POST /api/strategies/archive`
- 原验收条件　策略编辑生成不可变版本，历史回测/订单仍指向旧版本；删除需确认且不删除关联成交审计。
- 关联行为测试
  - [fixed-version preview does not write; revisions preserve exact old bytes and references, reject stale writes and survive restart](../packages/trading/test/strategy-revision.test.js)
  - [archived history remains discoverable with filtering before pagination and no revision or record erasure](../packages/trading/test/strategy-revision.test.js)

## F55

**对话中的策略列表与状态**　T/E

对话 › 当前会话关联策略 › 查看状态及版本

依据已保存关联和实际监控状态展示卡片，按授权过滤。模型的文字声明不能代替状态。

- 界面组件　[`ConversationStrategies`](../apps/web/src/features/chat/ConversationStrategies.tsx)
- 应用服务　[`createConversationStrategies`](../packages/application/src/conversation-strategies.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/chats/:id/strategies/query`
- 原验收条件　对话展示关联策略卡与状态，可进入详情；草案/保存/运行/暂停状态来自实际持久记录而非模型自述。
- 关联行为测试
  - [authenticated conversation list observes saved versions, scope filtering, deleted chats and CSRF without a legacy dispatcher](../apps/api/test/conversation-strategies.test.js)
  - [revisions link both conversations without rewriting original version, archived strategies remain readable](../packages/trading/test/conversation-strategies.test.js)

## F56

**多券商连接**　E

持仓简报 › 查看多券商接入与支持范围，设置 › 券商只读连接

在持仓简报看本次四家账户读取分项，在设置授权后看上次人工核对和断开记录。只核对账户列表匹配，地区、交易能力和真实连接分别待验。 S268 只完成 IBKR 当前模拟账户的只读联调。其余券商本阶段暂缓，原逐家验收条件保留。

- 界面组件　[`BrokerConnectionDiscovery`](../apps/web/src/app/BrokerConnections.tsx)、[`BrokerReadSettings`](../apps/web/src/app/BrokerReadSettings.tsx)、[`BrokerCheckList`](../apps/web/src/shared/BrokerChecks.tsx)
- 应用服务　[`brokerConnections`](../packages/application/src/broker-connections.ts)、[`connect`](../packages/application/src/broker-read-connection.ts)、[`list`](../packages/application/src/accounts.ts)
- [接口](../apps/api/src/response-contracts.ts)　`GET /api/capabilities/personal`、`POST /api/human/broker-read/status`、`POST /api/human/broker-read/connect`、`POST /api/human/broker-read/disconnect`、`GET /api/accounts`
- 原验收条件　具备IBKR、RockFlow、moomoo、Webull适配规划和真实连接实现；逐家显示已验证能力/地区/权限，未连接保持BLOCKED，不编造支持。
- 关联行为测试
  - [broker catalog makes missing adapters and verification explicit, without a connect or order action](../apps/web/test/broker-connections.test.js)
  - [human broker connection routes enforce session, origin, CSRF, scope and exact reviewed version](../apps/api/test/broker-read-connection.test.js)
  - [four brokers preserve isolated source identity when RockFlow fails mid-request and never fall back across accounts](../packages/trading/test/rockflow-read.test.js)
  - [RockFlow shares the persisted disconnect gate and rejects stale checks after a binding change](../packages/trading/test/rockflow-read.test.js)
  - [RockFlow caps declared and streamed bytes, cancels pending operations and suppresses diagnostics and auth challenges](../packages/trading/test/rockflow-transport.test.js)
  - [RockFlow cancellation while throttled sends no second request and never starts account discovery](../packages/trading/test/rockflow-transport.test.js)
  - [RockFlow reports deployed read capabilities but no connected, regional, privilege or live claim](../apps/web/test/broker-connections.test.js)
  - [RockFlow catalog stays credential free and all four synthetic brokers reject forged connection claims](../apps/api/test/rockflow-accounts.test.js)
  - [RockFlow Hono and SQLite reject mixed account snapshots, require private scope and keep execution unavailable](../apps/api/test/rockflow-accounts.test.js)
  - [broker routing rejects another broker’s account even when it belongs to the combined allowlist](../packages/trading/test/broker-checks.test.js)
  - [broker partial failures retain valid listings and distinguish no match from read failure](../packages/trading/test/broker-checks.test.js)
  - [broker listing never silently turns mass failure or cancellation into a successful empty result](../packages/trading/test/broker-checks.test.js)
  - [broker checks use the current authorized Hono listing and display four outcomes without claiming connection](../apps/api/test/broker-checks.test.js)
  - [broker checks persist only after an explicit human check and remain historical when disconnected](../apps/api/test/broker-checks.test.js)
  - [all broker sources offline have distinct safe failures, no successful record and no stored snapshot](../apps/api/test/broker-checks.test.js)
  - [all configured broker accounts need their own source proof and stay read only after recovery](../apps/api/test/broker-checks.test.js)
  - [broker checks render distinct current and historical evidence in all three languages](../apps/web/test/broker-checks.test.js)
  - [broker checks display counts only, including failures, and omit historical placeholders without evidence](../apps/web/test/broker-checks.test.js)
  - [IBKR: read configuration never enables execution, currency conversion or price changes](../packages/trading/test/ibkr-paper-identity.test.js)

## F57

**多账户选择及能力标识**　E

持仓简报 › 选择账户 › 会话能力、活动和切换失效 / Mac 启动权限复核

选择与授权分离。草案、查单与回执在读取前后核对账户和选择版本，未匹配不重复提交。实际多券商环境与交易权限需再验。 S268 IBKR 只读工作台锁定单个 PAPER 账户。失联、选中账户变化和非 PAPER 拒绝已在合成环境测试。真实跨账户仍待核对。 S270 新订单工作台独立授权唯一模拟账户，启动和交易操作分别核对身份。多账户实际切换待验。

- 界面组件　[`PositionsFeature`](../apps/web/src/features/positions/PositionsFeature.tsx)、[`useAccountSelection`](../apps/web/src/app/useAccountSelection.ts)、[`AccountActivityPanel`](../apps/web/src/features/positions/AccountActivity.tsx)、[`AccountActivityView`](../apps/web/src/features/positions/AccountActivity.tsx)、[`OrderTurnResult`](../apps/web/src/features/chat/OrderTurnResult.tsx)、[`OrderCard`](../apps/web/src/features/inbox/OrderCard.tsx)
- 应用服务　[`HumanAccountSelection`](../packages/application/src/account-selection.ts)、[`list`](../packages/application/src/accounts.ts)、[`readAccountActivity`](../packages/application/src/account-activity.ts)、[`accountPolicy`](../packages/application/src/account-activity.ts)、[`checkExistingOrder`](../packages/application/src/tasks/order-check.ts)、[`checkedOrderAnswer`](../packages/application/src/order-answer.ts)
- [接口](../apps/api/src/response-contracts.ts)　`GET /api/accounts`、`GET /api/session/account-selection`、`POST /api/session/account-selection`、`POST /api/positions/activity`、`GET /api/order-drafts`、`GET /api/inbox`、`POST /api/tasks/draft_order`
- 原验收条件　支持多账户显式选择，显示只读/可交易及LOCAL_SIM/PAPER/LIVE，账户切换使旧审批失效并重新核对范围。
- 关联行为测试
  - [account context uses immutable versions, invalidates prior and round-trip bindings, and grants nothing](../packages/trading/test/account-selection.test.js)
  - [Hono consumes a stale UI challenge without submitting and requires a fresh review after account activity](../apps/api/test/order-flow.test.js)
  - [selection is mandatory and bound across restart, switch and switch-back. Scope widening and revoked fixed reads fail](../apps/api/test/account-activity.test.js)
  - [DU prefix and mode never prove a session, all aliases including nested financial metrics must match](../packages/trading/test/account-activity.test.js)
  - [broker checks use the current authorized Hono listing and display four outcomes without claiming connection](../apps/api/test/broker-checks.test.js)
  - [broker checks persist only after an explicit human check and remain historical when disconnected](../apps/api/test/broker-checks.test.js)
  - [direct status task reads one broker receipt, repeats idempotently and preserves it separately when a later session cannot locate the order](../apps/api/test/chat-stream.test.js)
  - [direct order tasks enforce session selection even without chatId, and refuse mismatched identities before gateway reads](../apps/api/test/chat-stream.test.js)
  - [a switch away and back during direct status lookup cancels the response and prevents a stale receipt write](../apps/api/test/chat-stream.test.js)
  - [a changed broker ID and declining observed quantities cannot replace a previous status through the task endpoint](../apps/api/test/chat-stream.test.js)
  - [a bound explicit status question cannot be transformed into a draft write or a different lookup by a model](../packages/trading/test/order-question.test.js)
  - [refresh rechecks the explicit source account even when the tool omits it](../packages/trading/test/order-question.test.js)
  - [single lookup streams only checked facts and keeps the raw assistant response private across replay](../apps/api/test/chat-stream.test.js)
  - [single lookup without trade grants refuses a claimed fill without starting an order read](../apps/api/test/chat-stream.test.js)
  - [order selections filter server-returned lists, inbox orders and detail routes without changing other browser sessions](../apps/api/test/api.test.js)
  - [order selections prevent mismatched editing, preview, refresh and discard before any invalidation or business call](../apps/api/test/api.test.js)
  - [order selections abort late order results across switches and validate returned ownership](../apps/api/test/api.test.js)
  - [denial, mismatch, replayed data, malformed sources or multiple responses cannot imply a fill](../packages/trading/test/order-answer.test.js)
  - [IBKR: status-only chat lookup preserves the entire account token and rejects ambiguity](../packages/trading/test/ibkr-paper-identity.test.js)
  - [IBKR: PAPER-only discards a newly ambiguous session even if the selection has not changed](../packages/trading/test/ibkr-paper-identity.test.js)
  - [IBKR: order lookups reject conflicting account aliases, local references and recycled identifiers](../packages/trading/test/ibkr-paper-boundary.test.js)
  - [IBKR selected read rechecks the account and PAPER flag after activity before returning](../packages/trading/test/ibkr-activity-consistency.test.js)
  - [IBKR: a single local permission does not prove that the actual gateway has a single account](../packages/trading/test/ibkr-activity-consistency.test.js)
  - [IBKR: an unverified multi-account gateway supplies scoped cash and positions without requesting account-wide activity](../packages/trading/test/ibkr-activity-consistency.test.js)
  - [IBKR: legacy fixed snapshots cannot expose a foreign activity row without stored session metadata](../packages/trading/test/ibkr-activity-consistency.test.js)
  - [IBKR: fixed activity does not silently choose one inconsistent value or modify historical evidence](../packages/trading/test/ibkr-activity-consistency.test.js)
  - [IBKR: an incomplete selection for another account cannot fall back to single-account activity](../packages/trading/test/ibkr-activity-consistency.test.js)
  - [IBKR reconnect: the persisted inbox rejects cancel and replacement actions after a lost working order](../apps/api/test/order-flow.test.js)

## F58

**跨券商资产合并视图**　T/E

持仓简报 › 跨账户资产合并 › 选取固定快照

跨账户保留分户明细，缺时点或单位不合并。跨币种汇率、日变化及真实重复持仓待验。

- 界面组件　[`ConsolidatedHoldings`](../apps/web/src/features/positions/ConsolidatedHoldings.tsx)、[`AccountComparisonView`](../apps/web/src/features/positions/AccountComparisonView.tsx)、[`StatementComparison`](../apps/web/src/features/positions/StatementComparison.tsx)
- 应用服务　[`preparePortfolioBrief`](../packages/application/src/tasks/portfolio-brief.ts)、[`compareStatements`](../packages/application/src/statement-comparison.ts)、[`prepareComparison`](../packages/application/src/tasks/account-comparison.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/prepare_portfolio_brief`、`POST /api/positions/statement-comparison`
- 原验收条件　跨账户资产合并去重并保留分户明细，币种不直接相加，金额/现金/日变化口径和FX时间一致。
- 关联行为测试
  - [same-instant fixed snapshots retain broker/account detail and exact decimal sums; duplicate selections count once](../packages/trading/test/snapshot-consolidation.test.js)
  - [time, simulation, environment and source gaps suppress sums but preserve all account facts](../packages/trading/test/snapshot-consolidation.test.js)
  - [Hono comparison uses four captured immutable snapshots, survives restart and rechecks read access](../apps/api/test/account-comparison.test.js)

## F59

**金额隐私与持仓展开**　T

持仓简报 › 金额隐藏或显示 › 展开持仓

仅在设备保存显示偏好。隐藏金额同时抑制敏感图表、导出与辅助文本，存储失败明确提示。

- 界面组件　[`PositionsFeature`](../apps/web/src/features/positions/PositionsFeature.tsx)、[`PortfolioBriefResult`](../apps/web/src/features/positions/PortfolioBriefResult.tsx)
- 应用服务　[`preparePortfolioBrief`](../packages/application/src/tasks/portfolio-brief.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/prepare_portfolio_brief`
- 原验收条件　金额隐藏/显示和持仓展开在刷新后符合用户偏好，敏感金额不会留在可见提示/读屏文本中。
- 关联行为测试
  - [display preferences retain existing amount key and persist only strict booleans, never account content](../apps/web/test/display-preferences.test.js)
  - [portfolio card uses the actual task currency DTO, hides sensitive amounts and exports only on click](../apps/web/test/render.test.js)

## F60

**Arena 榜单与分页**　T/E

对话 › 本机策略研究榜单 › 筛选、排序和分页

用个人可复核记录在统一时段排行。与外部社区榜单分开，不复制封闭数据。

- 界面组件　[`StrategyArena`](../apps/web/src/features/chat/StrategyArena.tsx)
- 应用服务　[`createStrategyArena`](../packages/application/src/strategy-arena.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/strategy-research/list`
- 原验收条件　个人策略研究榜单有收益/关注筛选、分页和统一排序区间；若接外部榜单须合法接口和来源，本地与外部明确标注。
- 关联行为测试
  - [research ranking uses a common window, deterministic pagination and scope filtering before counts](../packages/trading/test/strategy-arena.test.js)
  - [Hono research routes use fixed task archives, strict input, scope checks and no model or order effects](../apps/api/test/strategy-arena.test.js)

## F61

**Arena 策略详情与收益切换**　T

对话 › 策略研究榜单 › 固定版本详情、期间切换、PAPER 成交历史与单日结单核对

按同一批档案重算收益、回撤、持仓和成交。独立区分模拟与实际记录，全区间实源核对待验。

- 界面组件　[`StrategyArena`](../apps/web/src/features/chat/StrategyArena.tsx)、[`StrategyFlowDetails`](../apps/web/src/features/chat/StrategyFlowDetails.tsx)、[`StrategyHistory`](../apps/web/src/features/chat/StrategyHistory.tsx)、[`StrategyLocalCapture`](../apps/web/src/features/chat/StrategyLocalCapture.tsx)、[`StrategySettlementDetails`](../apps/web/src/features/chat/StrategyHistory.tsx)、[`StrategyPaperComparison`](../apps/web/src/features/chat/StrategyPaperComparison.tsx)、[`PaperCloseReview`](../apps/web/src/features/chat/PaperCloseReview.tsx)、[`parsePaperStatement`](../apps/web/src/features/chat/ibkr-statement.ts)、[`readPaperStatements`](../apps/web/src/features/chat/ibkr-statement.ts)
- 应用服务　[`createStrategyArena`](../packages/application/src/strategy-arena.ts)、[`LocalStrategyHistory`](../packages/application/src/strategy-local-history.ts)、[`compareSavedPaper`](../packages/application/src/strategy-paper-check.ts)、[`comparePaperCloses`](../packages/application/src/strategy-paper-close.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/strategy-research/detail`、`POST /api/strategy-research/history`、`POST /api/strategy-research/local/preview`、`POST /api/strategy-research/local/save`
- 原验收条件　策略详情可切换30天/创建以来等期间，收益、回撤、持仓、交易共用一致数据；回测、仿真及真实记录分开展示。
- 关联行为测试
  - [same archived run supplies period returns, drawdown, holdings and interval trades without running a model](../packages/trading/test/strategy-arena.test.js)
  - [fixed history uses one closing window for returns, cash, positions, option multipliers and signed transactions](../packages/trading/test/strategy-history.test.js)
  - [fixed history ties inception to the first immutable strategy save and an exact closing value](../packages/trading/test/strategy-history.test.js)
  - [local strategy history reconstructs stock and contract cash from fills without changing account, orders or ledger](../packages/trading/test/strategy-history.test.js)
  - [Hono fixed history paginates authorized records, keeps period units coherent and rejects mismatched settlement](../apps/api/test/strategy-arena.test.js)
  - [Hono local simulation history verifies the exact account and version before saving and never submits an order](../apps/api/test/strategy-arena.test.js)
  - [fixed record reconciliation renders explicit units, exact money and plain source text in three languages](../apps/web/test/language-strategy-flow.test.js)
  - [strategy comparison keeps exact share and money precision without a tolerance or sign inference](../packages/trading/test/strategy-paper-check.test.js)
  - [an option requires the full unambiguous contract, expiry, right, strike and multiplier](../packages/trading/test/strategy-paper-check.test.js)
  - [PAPER evidence compares saved executions within one interval and selection without writing or polling](../apps/api/test/strategy-arena.test.js)
  - [desktop IBKR statement comparisons bind one human selection, exact daily cash, positions, marks and the same performance period](../apps/api/test/strategy-arena.test.js)
  - [strategy imports and PAPER comparisons reject numbers rounded in JSON before saving or matching](../apps/api/test/strategy-arena.test.js)
  - [IBKR desktop decodes only the selected day, exact USD amounts and individual stock and standard option marks](../apps/web/test/ibkr-statement.test.js)
  - [IBKR malformed, aggregate, unsupported and ambiguous daily statements do not silently match](../apps/web/test/ibkr-statement.test.js)
  - [desktop file processing is explicitly bounded, rejects duplicate days and discards canceled reads](../apps/web/test/ibkr-statement.test.js)
  - [a secondary NAV performance section is ignored, never used as the strategy return](../apps/web/test/ibkr-statement.test.js)
  - [discard the file when the panel is closed during a read](../apps/web/test/ibkr-statement.test.js)
  - [personal strategy preview preserves exact JSON decimals or reports loss before any write](../apps/web/test/language-strategy-flow.test.js)
  - [PAPER execution history keeps broker order IDs and client references independent across every saved alias](../packages/trading/test/strategy-paper-check.test.js)
  - [a matching trade must also agree with explicit aliases for units, currency, price and contract terms](../packages/trading/test/strategy-paper-check.test.js)
  - [PAPER history checks scopes and the current selection before reading potentially conflicting orders](../packages/trading/test/strategy-paper-check.test.js)

## F62

**Arena 关注/取消关注**　T

对话 › 本机策略研究榜单 › 关注或取消

关注写入个人偏好，列表和详情复用同一记录，不分配资金或运行策略。

- 界面组件　[`follow`](../apps/web/src/features/chat/StrategyArena.tsx)
- 应用服务　[`createStrategyArena`](../packages/application/src/strategy-arena.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/strategy-research/list`、`POST /api/strategy-research/detail`、`POST /api/strategy-research/follow`
- 原验收条件　关注/取消关注在列表和详情一致并持久化；收藏不分配资金、不启动任务或订单。
- 关联行为测试
  - [follow routes persist consistent list/detail state and reject spoofed execution fields and stale revisions](../apps/api/test/strategy-arena.test.js)

## F63

**市场总览与延迟提示**　E

对话 › 市场总览 › 日总览 · 指数与国债利率

刷新加权指数和美国国债平价收益率，保留台北与纽约观察日、获取时刻和常规时段提示。日数据源发布延迟未知。已配置报价源沿用各自延迟说明。

- 界面组件　[`MarketOverview`](../apps/web/src/features/chat/MarketOverview.tsx)、[`MarketOverviewView`](../apps/web/src/features/chat/research/MarketOverviewView.tsx)、[`DailyData`](../apps/web/src/features/chat/DailyData.tsx)、[`DailyReportView`](../apps/web/src/features/chat/research/DailyReport.tsx)
- 应用服务　[`researchMarket`](../packages/application/src/tasks/market-research.ts)、[`researchDaily`](../packages/application/src/daily-market.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/research_market`
- 原验收条件　展示市场时段、指数/利率等总览，可刷新并显示准确延迟/时点，不把15分钟延迟行情标成实时。
- 关联行为测试
  - [delay labels keep 15-minute feeds, observation age, missing times and future clocks distinct](../apps/web/test/market-overview.test.js)
  - [fixed read-only FMP paths preserve source date, null units/delays and separate receipt time without leaking credentials](../packages/trading/test/market-overview.test.js)
  - [daily overview preserves index units and par yields from distinct years, zones and official paths](../packages/trading/test/daily-market.test.js)
  - [Treasury series accepts missing tenors as null and negative published values, rejects duplicate or malformed observations](../packages/trading/test/daily-market.test.js)
  - [dates use civil calendars at the named exchange and rate source even when UTC differs](../packages/trading/test/daily-market.test.js)
  - [each disabled, empty or malformed daily feed leaves the other side available](../packages/trading/test/daily-market.test.js)
  - [unverified, synthetic or mismatched market port data cannot supply an apparently current overview or stock page](../packages/trading/test/daily-market.test.js)
  - [daily research requires market scope, a single purpose and constrained page, quantity, year and source inputs](../packages/trading/test/daily-market.test.js)
  - [daily filters retain large integer strings and bind the selected ranking, page and snapshot](../apps/web/test/daily-market.test.js)
  - [session boundaries use Taipei clock and never claim an open exchange or verified live feed](../apps/web/test/daily-market.test.js)
  - [ranked rows include provenance, units, exact quantities, method and licence in each locale](../apps/web/test/daily-market.test.js)
  - [market overview includes labelled hours and independent calendar ages for exchange and Treasury in three languages](../apps/web/test/daily-market.test.js)
  - [daily market HTTP routes deny missing authentication, forbidden input and cross-purpose claims before reads](../apps/api/test/daily-market.test.js)
  - [daily market API delivers only the filtered page, advances by snapshot and never sends filter data upstream](../apps/api/test/daily-market.test.js)

## F64

**预测市场成交热度与 24h 异动**　T

对话 › 预测市场 › 成交热度与 24 小时异动

按平台和结果独立计算热度与价格变动，保留合约量、区间和百分点单位。

- 界面组件　[`PredictionActivity`](../apps/web/src/features/chat/research/PredictionActivity.tsx)、[`PredictionResearch`](../apps/web/src/features/chat/research/PredictionResearch.tsx)
- 应用服务　[`buildPredictionActivityBoard`](../packages/application/src/prediction-activity.ts)、[`researchPrediction`](../packages/application/src/tasks/prediction.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/research_prediction`
- 原验收条件　预测市场成交热度和24h异动可切换，有统计区间、结果、流动性及pp单位，不与股票涨跌百分比混用。
- 关联行为测试
  - [24h contract volume and derived YES pp retain decimal quantities, zero values and unknown window endpoints](../packages/trading/test/prediction-activity.test.js)
  - [unverified Polymarket outcome/unit is retained raw and never promoted to a pp or USD metric](../packages/trading/test/prediction-activity.test.js)

## F65

**从事件/市场观点进入策略**　E

对话 › 事件或市场研究结果 › 作为策略依据

只带入来源、标的和已知条件，预算、时点和风险另问，生成待核草案。

- 界面组件　[`ResearchStrategyDraft`](../apps/web/src/features/chat/research/ResearchStrategyDraft.tsx)、[`ResearchOriginView`](../apps/web/src/features/chat/research/ResearchOriginView.tsx)
- 应用服务　[`designStrategy`](../packages/application/src/tasks/strategy.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/tasks/design_strategy`
- 原验收条件　从事件/市场观点进入策略时携带来源与条件，仍需澄清预算/时点/风险，并生成未运行草案。
- 关联行为测试
  - [research-derived drafts preserve references across preview/save/version/readback and never start execution](../apps/api/test/composition.test.js)
  - [research references preserve source identity, conditions and unknown timestamps without inventing external verification](../apps/web/test/research-origin.test.js)

## F66

**策略转实盘的资金与暂停线**　E

持仓简报 › 资金计划与暂停线 / 收件箱 › PAPER 策略资金跟踪、复用已复核的账户保护快照

仅在获准 PAPER 计划内逐次核实跟踪资金、账户来源和分配，变更计划金额会暂停并要求更新快照。真实账户和执行差异仍待核对。 S268 资金计划和跟踪兼容 DUT，未发起资金操作。真实暂停线、费用和结算仍待验。

- 界面组件　[`StrategyAllocation`](../apps/web/src/features/positions/StrategyAllocation.tsx)、[`AllocationPlanForm`](../apps/web/src/features/positions/AllocationPlanForm.tsx)、[`AllocationMixedView`](../apps/web/src/features/positions/AllocationMixed.tsx)、[`AllocationFunding`](../apps/web/src/features/positions/AllocationFunding.tsx)、[`FundingComparison`](../apps/web/src/features/positions/AllocationFunding.tsx)、[`FundingTracking`](../apps/web/src/features/inbox/FundingTracking.tsx)、[`FundingReview`](../apps/web/src/features/inbox/FundingReview.tsx)
- 应用服务　[`createStrategyAllocation`](../packages/application/src/strategy-allocation.ts)、[`reviewAllocationFunds`](../packages/application/src/allocation-funding.ts)、[`requireAllocationFunds`](../packages/application/src/allocation-funding.ts)、[`checkCurrentTracking`](../packages/application/src/funding-decision.ts)、[`FundingTrackingService`](../packages/application/src/funding-tracking.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/strategy-allocations`、`POST /api/strategy-allocations/snapshot`、`POST /api/strategy-allocations/pause`、`POST /api/strategy-allocations/resume`、`POST /api/strategy-allocations/run`、`POST /api/strategy-allocations/funding`、`POST /api/human/funding/status`
- 原验收条件　配置策略资金与暂停线，并展示从模拟到执行的差异；当前仅PAPER演练，LIVE启用另需明确授权，不能隐藏实盘未验收。
- 关联行为测试
  - [snapshot floor pauses atomically; manual resume requires valid funding and current account permission](../packages/trading/test/strategy-allocation.test.js)
  - [allocation form converts explicit dollars and percent exactly without guessing missing inputs](../apps/web/test/strategy-allocation.test.js)
  - [mixed coverage refuses combined equity sales and uncovered calls, including pending short opens](../packages/trading/test/strategy-allocation.test.js)
  - [mixed drafts are checked against current economics, duplicate clicks reuse only identical terms](../packages/trading/test/strategy-allocation.test.js)
  - [mixed Hono plan transfers an exact option contract and ETF only on separate human draft requests](../apps/api/test/strategy-allocation.test.js)
  - [funding Hono scopes and session binding reject stale account selection and untrusted review bodies](../apps/api/test/strategy-allocation.test.js)
  - [funding Hono receipt binds the selected source and matching preview, never grants trading authority](../apps/api/test/strategy-allocation.test.js)
  - [funding review compares gross and settled cash, available funds, distinct buying power, mixed obligations and draft terms](../packages/trading/test/allocation-funding.test.js)
  - [allocation confirmation repeats review in transaction on pause, archive, newer source, disconnect and competing order](../packages/trading/test/allocation-funding.test.js)
  - [a signed change reallocates integer cents, pauses the plan atomically and clears the old report and timers](../packages/trading/test/funding-tracking.test.js)
  - [transaction failure after changing a plan rolls back the change and the receipt together](../packages/trading/test/funding-tracking.test.js)
  - [a changed cash balance, inventory, obligations or reserve rejects SET without blocking a smaller covered proposal](../packages/trading/test/funding-tracking.test.js)
  - [tracking does not grant order approval and changing tracking after a human order review blocks submit](../packages/trading/test/funding-tracking.test.js)
  - [IBKR-shaped reads require the same gateway, matching paper identity and an independently dated USD valuation](../packages/trading/test/funding-tracking.test.js)
  - [tracking cannot go back to a snapshot older than the last comparable decision](../packages/trading/test/funding-tracking.test.js)
  - [IBKR: study, monitoring, funding, budget and protection keep the same exact PAPER account](../packages/trading/test/ibkr-paper-identity.test.js)
  - [a cancelled order without fills cannot be treated as settled when linked executions report a fill](../packages/trading/test/execution-linked-fills.test.js)
  - [contradictory, partial, corrected or misattributed fills keep both exposure and capital under review](../packages/trading/test/execution-linked-fills.test.js)
  - [a newer cash or funds field cannot conceal a conflicting time, or conflicting working-order aliases](../packages/trading/test/allocation-funding.test.js)
  - [a human may explicitly align tracking with the newer checked protection snapshot without another broker request or approval](../apps/api/test/funding-tracking.test.js)
  - [only the browser and current account selection that requested both reads can accept the exact offer](../apps/api/test/funding-tracking.test.js)
  - [hitting a stop, an in-flight refresh or a new review invalidates the entire prior choice](../apps/api/test/funding-tracking.test.js)
  - [a first protected snapshot also requires explicit reuse and cannot stand in for a confirmed funding decision](../apps/api/test/funding-tracking.test.js)
  - [only a current protection offer exposes the explicit local reuse action, with source, deadline and per-order approval](../apps/web/test/funding-tracking.test.js)
  - [protection cannot recover a failed tracking read, a different gateway, a changed gate or a superseded offer](../packages/trading/test/funding-tracking.test.js)
  - [an unavailable budget record blocks protected reuse but never prevents a separate pause](../packages/trading/test/funding-tracking.test.js)

## F67

**Pro 的 10 个并行策略**　D/G

持仓简报 › 分配计划关联策略，对话 › 策略监控配额

个人版配置十个并行策略，测试超额拒绝、重启与租约恢复。增加容量不增加确认权限。

- 界面组件　[`StrategyAllocation`](../apps/web/src/features/positions/StrategyAllocation.tsx)、[`StrategyMonitoring`](../apps/web/src/features/chat/StrategyMonitoring.tsx)、[`PersonalCapabilities`](../apps/web/src/app/PersonalCapabilities.tsx)
- 应用服务　[`createStrategyControls`](../packages/application/src/strategy-controls.ts)
- [接口](../apps/api/src/response-contracts.ts)　`GET /api/capabilities/personal`、`GET /api/strategy-monitors`、`POST /api/strategy-monitors`
- 原验收条件　个人版可配置至少10个并行监控/模拟策略，限流、资源预算、重启恢复有测试；并行不绕过逐笔人工确认。
- 关联行为测试
  - [parallel quota permits ten monitors, rejects the eleventh, and paused monitor cannot overbook on resume](../packages/trading/test/strategy-controls.test.js)
  - [recovered lease can evaluate once, provider errors back off, and rewritten history is refused](../packages/trading/test/strategy-controls.test.js)

## F68

**Pro 的跨策略权重与定期再平衡**　D/G

持仓简报 › 跨策略分配 › 再平衡与待审批草案

统一分配权重、资金与占用。调度只生成差异，实际资金闭环、真实回执和全部组合条件待验。

- 界面组件　[`StrategyAllocation`](../apps/web/src/features/positions/StrategyAllocation.tsx)、[`AllocationPlanForm`](../apps/web/src/features/positions/AllocationPlanForm.tsx)、[`AllocationMixedView`](../apps/web/src/features/positions/AllocationMixed.tsx)、[`AllocationMixedFields`](../apps/web/src/features/positions/AllocationMixed.tsx)
- 应用服务　[`createStrategyAllocation`](../packages/application/src/strategy-allocation.ts)
- [接口](../apps/api/src/response-contracts.ts)　`GET /api/strategy-allocations`、`POST /api/strategy-allocations`、`POST /api/strategy-allocations/snapshot`、`POST /api/strategy-allocations/run`、`POST /api/strategy-allocations/draft`
- 原验收条件　跨策略权重、定期再平衡时间与资金占用统一核算，产生待审批调仓清单，不直接后台执行。
- 关联行为测试
  - [allocation combines common symbols, exact cents, fees and never spends prospective sale proceeds](../packages/trading/test/strategy-allocation.test.js)
  - [scheduled checks coalesce downtime, survive restart, deduplicate and honor deployment disablement](../packages/trading/test/strategy-allocation.test.js)
  - [authenticated Hono allocation workflow creates draft only; reload, stale revision and scope boundaries](../apps/api/test/strategy-allocation.test.js)
  - [mixed allocation consolidates ETF and option weights, preserves signed NAV, reserves pending and prospective delivery](../packages/trading/test/strategy-allocation.test.js)
  - [weekly allocation tick persists one mixed list after restart and never creates an order, stale or current](../packages/trading/test/strategy-allocation.test.js)
  - [allocation calendar skips nonexistent days and local minutes and uses the first occurrence in a fold](../packages/trading/test/strategy-allocation.test.js)
  - [mixed Hono plan transfers an exact option contract and ETF only on separate human draft requests](../apps/api/test/strategy-allocation.test.js)

## F69

**Pro 的交易习惯与偏好记忆**　D/G

对话 › 由你维护的偏好 › 查看、编辑或移除

本机偏好带来源和版本，单轮明确选择，发送前可移除。当前指令优先，模型只收到必要字段，不授予交易权限。

- 界面组件　[`ResearchMemory`](../apps/web/src/features/chat/ResearchMemory.tsx)、[`PreferenceSelection`](../apps/web/src/features/chat/ResearchMemory.tsx)
- 应用服务　[`ResearchMemoryService`](../packages/application/src/research-memory.ts)
- [接口](../apps/api/src/response-contracts.ts)　`POST /api/research-memory/read`、`POST /api/research-memory/entries`、`PATCH /api/research-memory/entries/:id`、`POST /api/research-memory/entries/:id/remove`
- 原验收条件　跨会话偏好有可查看、修改、删除和来源/版本，敏感记忆单独授权，冲突时当前明确指令优先。
- 关联行为测试
  - [memory access and mutation require human UI and an independent private research grant](../packages/trading/test/research-memory.test.js)
  - [preferences persist across reopen, carry user provenance and revision, and delete without leaving active text](../packages/trading/test/research-memory.test.js)
  - [preference projection preserves user text and version while omitting source notes, ids and timestamps](../packages/trading/test/research-memory.test.js)
  - [native conversation preference resolves saved language, current instructions and minimized reference together](../packages/trading/test/pi-session-runtime.test.js)
  - [memory consent is visible in the composer in all three languages without personal text or source metadata](../apps/web/test/language.test.js)

## F70

**Pro 的仓位/止损/频率约束内执行**　D/G

持仓简报 › 资金占用 / 收件箱 › 整户保护、额度、暂停与恢复

本人启用单一 USD 账户保护后，所有策略的确认与警告继续均核对同一资金、仓位、频率、快照峰值和回撤。保护不授予执行，不连续监盘。真实 IBKR PAPER 仍待联调。 S268 账户级保护与预算规则沿用独立白名单。已核对模拟身份，未通过外部并发、强制暂停及恢复验收。 S270 撤单请求失败不释放原订单的风险占用，状态不明需先只读对账。外部保护与并发仍待验。 S271 下单或警告结果不明时保留原单并阻止重复提交。待本人确认后的账户风险与资金核对。 S274 未激活不能释放原单占用或抹去部分成交。未核实终态前，同一账户同一合约须防止重复委托。真实风险与资金结果待验。 S275 同账户同合约未决原单保留数量及占用，列表暂空不会解除。待核实真实资金、并发和失联复原。

- 界面组件　[`StrategyAllocation`](../apps/web/src/features/positions/StrategyAllocation.tsx)、[`ExecutionBudgets`](../apps/web/src/features/inbox/ExecutionBudgets.tsx)、[`ExecutionBudgetSummary`](../apps/web/src/features/inbox/ExecutionBudgets.tsx)、[`ExecutionProtectionReview`](../apps/web/src/features/inbox/ExecutionProtection.tsx)、[`ProtectionFields`](../apps/web/src/features/inbox/ExecutionProtection.tsx)、[`ProtectionDetails`](../apps/web/src/features/inbox/ExecutionProtection.tsx)、[`FundingReview`](../apps/web/src/features/inbox/FundingReview.tsx)、[`FundingTracking`](../apps/web/src/features/inbox/FundingTracking.tsx)
- 应用服务　[`ExecutionBudgetService`](../packages/application/src/execution-budget.ts)、[`reserve`](../packages/application/src/orders.ts)、[`ExecutionProtectionService`](../packages/application/src/execution-protection.ts)、[`protectionSelection`](../packages/application/src/execution-protection.ts)
- [接口](../apps/api/src/response-contracts.ts)　`GET /api/execution-budgets`、`PUT /api/execution-budgets`、`POST /api/human/order-drafts/:id/challenge`、`POST /api/human/order-drafts/:id/confirm`、`POST /api/execution-budgets/check`
- 原验收条件　全策略仓位/止损/频率/资金限制在服务端约束，处理并发、失联、暂停与重启；限制内仍不等于自动审批。
- 关联行为测试
  - [two reviewed orders cannot spend the same remaining allocation; failed reserve consumes no approval](../packages/trading/test/execution-budget.test.js)
  - [uncertain, partially filled and filled orders retain allocation after restart; authoritative zero-fill termination releases it](../packages/trading/test/execution-budget.test.js)
  - [account protection explicit policy, broker read and permits are mandatory and cannot come from a model](../packages/trading/test/execution-protection.test.js)
  - [account protection reads a reconciled USD book and shows only a digest in orders while preserving manual confirmation](../packages/trading/test/execution-protection.test.js)
  - [account protection checks exposure, cash, available funds and fees independently even for non-Wheel orders](../packages/trading/test/execution-protection.test.js)
  - [account protection blocks stale, future, incomplete, cross-currency, fractional and unknown commitments](../packages/trading/test/execution-protection.test.js)
  - [account protection latches exact drawdown across a restart, pause, recovery and a separate reset without auto-resuming](../packages/trading/test/execution-protection.test.js)
  - [account protection peak advances on fresh snapshots, denies a net-value floor and permits removal only after a saved pause](../packages/trading/test/execution-protection.test.js)
  - [account protection binds a fresh digest to confirmation and rejects expiry, changed evidence and disconnected scopes](../packages/trading/test/execution-protection.test.js)
  - [account protection pending, aborted, failed and interrupted reads invalidate old evidence without silently reviving it](../packages/trading/test/execution-protection.test.js)
  - [account protection overlapping reads, late results and pause while pending never reuse a stale sample](../packages/trading/test/execution-protection.test.js)
  - [account protection concurrent human submissions on two SQLite connections reserve once and preserve cancellation while paused](../packages/trading/test/execution-protection.test.js)
  - [account protection warning replies recheck limits, reuse frequency and leave explicit decline available](../packages/trading/test/execution-protection.test.js)
  - [account protection rejects forged authority, mismatched accounts, production consumption of fixtures, and corrupt stored protection](../packages/trading/test/execution-protection.test.js)
  - [account protection enforces identity, session mode and broker NAV on IBKR-shaped test responses](../packages/trading/test/execution-protection.test.js)
  - [account protection values physical puts and calls without double counting funds, crediting proceeds or guessing deliverables](../packages/trading/test/execution-protection.test.js)
  - [account protection rounds only conservatively and respects the exact loss boundary above safe Number precision](../packages/trading/test/execution-protection.test.js)
  - [account protection needs matching terminal execution evidence in the later account read and rejects identity drift or duplicate IDs](../packages/trading/test/execution-protection.test.js)
  - [account protection prevents a switched data source from inheriting a prior peak and binds explicit rearming to a paused revision](../packages/trading/test/execution-protection.test.js)
  - [account protection retains precise USD exposure caps on a one-cent boundary and stops warning continuations after data expiry](../packages/trading/test/execution-protection.test.js)
  - [execution protection form converts exact dollars and basis points and never supplies default investing limits](../apps/web/test/execution-protection.test.js)
  - [execution protection review renders exact amounts, elapsed risk and synthetic disclaimers in all three languages without granting consent](../apps/web/test/execution-protection.test.js)
  - [execution protection HTTP requires human authority, selected revision, scopes, strict fields and CSRF before any broker read](../apps/api/test/execution-protection.test.js)
  - [execution protection HTTP selection changes interrupt pending reads without leaking the former account or creating an order](../apps/api/test/execution-protection.test.js)
  - [execution protection HTTP cannot discard the stop with a stale form or a changed policy revision](../apps/api/test/execution-protection.test.js)
  - [execution protection HTTP outages invalidate the previous quote and expose only the safe failure code](../apps/api/test/execution-protection.test.js)
  - [IBKR: study, monitoring, funding, budget and protection keep the same exact PAPER account](../packages/trading/test/ibkr-paper-identity.test.js)
  - [IBKR: a rejected or ambiguous cancel keeps the original order and requires read-only reconciliation](../packages/trading/test/order-state.test.js)
  - [IBKR: the order state machine cannot turn a failed cancellation request into rejection of its original order](../packages/trading/test/order-state.test.js)
  - [IBKR: cancellation acknowledgments with competing identities or contrary signals remain unresolved](../packages/trading/test/order-state.test.js)
  - [IBKR: an inactive local original blocks a stale preview and a new duplicate even if broker lookup goes empty](../packages/trading/test/order-state.test.js)
  - [IBKR: a partial fill on an inactive original keeps its quantity and cannot be released by a contradictory update](../packages/trading/test/order-state.test.js)
  - [IBKR: an inactive same-contract order blocks a second preview even when the list reports no fill](../packages/trading/test/ibkr-paper-boundary.test.js)
  - [IBKR reconnect: an empty lookup cancels a stale review and blocks duplicate previews until fresh working evidence](../packages/trading/test/order-state.test.js)
  - [IBKR reconnect: missing lists and detail-only results never release a partial fill or confirm cancellation](../packages/trading/test/order-state.test.js)
  - [IBKR reconnect: session switching, multiple originals, wrong local identity and unsafe history are refused without selecting an account](../packages/trading/test/ibkr-order-readback.test.js)
  - [a cancelled order without fills cannot be treated as settled when linked executions report a fill](../packages/trading/test/execution-linked-fills.test.js)
  - [contradictory, partial, corrected or misattributed fills keep both exposure and capital under review](../packages/trading/test/execution-linked-fills.test.js)
  - [a newer cash or funds field cannot conceal a conflicting time, or conflicting working-order aliases](../packages/trading/test/allocation-funding.test.js)
  - [hitting a stop, an in-flight refresh or a new review invalidates the entire prior choice](../apps/api/test/funding-tracking.test.js)
  - [local exposure and tracked capital reject colliding client references even without the original broker id](../packages/trading/test/execution-linked-fills.test.js)
  - [linked fills cross-check raw and normalized quantities and both execution id spellings](../packages/trading/test/execution-linked-fills.test.js)
  - [fresh protection evidence cannot carry an option into its expiration day](../packages/trading/test/execution-protection.test.js)
  - [an option review proof expires at the UTC cutoff even when the account read remains current](../packages/trading/test/execution-protection.test.js)
  - [protection cannot recover a failed tracking read, a different gateway, a changed gate or a superseded offer](../packages/trading/test/funding-tracking.test.js)
  - [an unavailable budget record blocks protected reuse but never prevents a separate pause](../packages/trading/test/funding-tracking.test.js)
  - [a conflicting cancellation cannot remove collateral, including fractional stock observations](../packages/trading/test/wheel-order-resources.test.js)
