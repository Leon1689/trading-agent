# trading agent

[简体中文](README.md) · [Architecture](docs/architecture.md) · [API catalog](docs/api-catalog.md) · [Developer handoff](docs/cloud-handoff.md)

A personal trading assistant designed and maintained by Leon1689. React/Vite conversation, holdings and inbox features call a Hono API backed by typed application services, deterministic option/Wheel domains and scoped repositories. Models share ten trading task tools. Each external broker action requires authenticated human confirmation in the interface.

## Use IBKR Paper Trading on a Mac

**2026-12-23 · v247**　[Desktop setup and checks](docs/validation/ibkr-desktop.md) · [Order review](docs/validation/ibkr-paper-orders.md)

For unresolved paper stock orders, open the statement check in the inbox. Files stay in the browser and cannot settle orders. Strategy comparisons flag conflicting daily net deposits.

Open `trading agent IBKR.app` in read-only mode after signing in to Paper Trading through the local Client Portal Gateway. This launcher works without a phone or a model. Original order lookup is a separate, one-time read. Order mode requires a fresh review. Price changes and one USD conversion pair are separate choices. Each action and warning still requires a human decision in the inbox. Live trading stays disabled.

## Run your own Hub

With Node.js 26, run `npm ci --ignore-scripts`, `npm run hub -- --check`, then `npm run hub` from the project root. Your local journal works without API credentials. Each user configures their own model and IBKR Paper connection. See [local deployment](docs/local-hub.md).

The [public phone app](https://leon1689.github.io/trading-agent/) provides one-tap dictation into the question field, read-aloud, optional notification pairing and local notification history. Chat, tools and position costs require your own [private desktop connection](docs/private-mobile.md). The phone cannot approve trades.

**2026-12-19 · v245**. Choose **Pair phone** in the desktop header. Open the bell in the Home Screen app, then scan the invitation in pairing settings. Type the 12 digits or scan the receipt on the Mac. Review and confirm the device yourself. The separate installation code opens only the public page. [Pairing guide](docs/validation/iphone-pairing.md).

**2026-12-19 · v244**. Tap the bell to see the last 50 generic alerts received by this installation. Filter unread items or mark them read locally. Pairing is under **Bell → Pairing**. History starts with this release. The desktop inbox keeps the original details, read state and approvals. See the [phone guide](docs/validation/iphone-pairing.md).

**2026-12-19 · v243**. Once **Copy 12-digit code** appears on the phone, type the digits on your desktop or copy and paste them. Only the digits are copied. You can also scan the QR code on the phone. If the handoff fails, select **Retry manual entry**. See the [pairing guide](docs/validation/iphone-pairing.md).

**2026-12-19 · v242**. Open a visible, unread inbox notice and choose **Review iPhone alert**. Its status shows whether the phone is paired. The button leads to pairing or a separate preview. Only your explicit confirmation can send the alert. See the [pairing guide](docs/validation/iphone-pairing.md).

**2026-12-19 · v241**. Type the 12 digits shown on your iPhone or scan its QR code. Neither path needs a clipboard. For the public app, manual entry uses a [short-lived encrypted receipt service](docs/validation/iphone-pairing.md). Choose QR only before generating a receipt to bypass it. Pairing and each notification still require separate confirmations.

**2026-12-19 · v240**. Scan the [desktop invitation](docs/validation/iphone-pairing.md) with Camera and tap the link to open the pairing screen. Scanning from the bell → Pairing in the Home Screen app fills the 12 digits directly. Notification permission and desktop approval remain separate. The [local Hub](docs/local-hub.md) can optionally use the current Tailscale identity.

**2026-12-18 · v239** adds [two 12-digit pairing codes](docs/validation/iphone-pairing.md). Enter the codes on the private connection, or use the public app to scan or copy encrypted data. Each alert still requires its own desktop review.

**2026-12-18 · v238** distinguishes service errors, missing rows and empty results in [activity checks](docs/validation/ibkr-history.md). The inbox shows when you can check again. Orders remain protected.

**2026-12-18 · v237** checks the [reference stock and shared underlying](docs/validation/conditional-capability-and-leg-review.md) and explains execution constraints for simulated trigger and combination plans.

**2026-12-18 · v236** adds a [read-only activity check](docs/validation/ibkr-history.md) for missing IBKR Paper stock orders. The desktop inbox shows only contract-level observations. They cannot resolve an order or enable a replacement.

**2026-12-18 · v235** adds [read-only leg checks and cross-tab invalidation](docs/validation/remaining-verification.md), [saved PAPER execution comparisons](docs/strategy-records.md) and [mobile recovery](docs/private-mobile.md). The current matrix still requires device and provider evidence. Trade approvals remain separate desktop actions.

**2026-12-18 · v234** brings a [white and navy chat interface](docs/ui-design.md) to desktop and phone. Open Sample chat for a fixed cost example. The private view separates tool status from data quality and shows authorized ledger costs beneath single-stock replies. See [verification scope](docs/validation/mobile-design.md).

**2026-12-17 · v233** adds G09, U07 and U08, bringing the total to 117. See the [current matrix](docs/agent-requirements.json) and [test scope](docs/validation/mobile-hub.md). Dated results below apply to earlier versions.

## Ask a question

Start with “Find Apple’s latest annual report and explain operating cash flow.” Follow up with “What has it disclosed since?” DeepSeek can call research tools and bring evidence back into the conversation. Suggestions fill a draft. Sending a message shares that turn and authorized context with the provider and may incur charges.

After configuring the macOS Keychain item, run `npm run deepseek -- --keychain --open`. The research profile keeps an independent personal journal. The separate IBKR PAPER profile requires a verified, single simulated account. Order submission, modification and cancellation require individual human review. LIVE remains disabled.

Review the opening holdings, option cash flows and account in Positions. The stock card calculates the adjusted basis locally. The model receives no private amounts from this display request. See the [guide](docs/deepseek-workbench.md) and [verification](docs/validation/conversational-research.md).

**2026-12-16 · v232**. Of 114 requirements, 100 are verified, 12 await verification, and two are blocked. The original PAPER order still has no verified terminal state. No replacement was submitted.

## Earlier releases

2026-12-15, design v231. **98 of 114 verified, 16 pending.** The [IBKR PAPER order workbench](docs/validation/ibkr-paper-orders.md) separates order review from read-only access. Submission, price changes and cancellation each require personal confirmation. An inactive order remains available for readback. The desk flags conflicting time-in-force reports and blocks changes, cancellation and duplicate orders for the same contract and account. Three browser scenarios use an in-memory broker. An unmatched lookup after reconnect preserves the last receipt and pauses changes. The [read-only check](docs/validation/ibkr-paper-local.md) compares one saved order with the broker list and recent executions.

Historical record · 2026-12-15, design v227. **98 of 114 verified, 16 pending.** The [IBKR PAPER guide](docs/validation/ibkr-paper-local.md) covers the local read-only workbench, selected-account checks, and DUT support. One authorized stock What-If was verified. No order was placed.

Historical record · 2026-12-14, design v226. **98 of 114 verified, 16 awaiting acceptance**. This update covers option provenance, account identity, order previews, strategy and valuation timing, notification privacy and mobile access. After building, run `npm run check:browser` with Chrome or Chromium. Authorized data, devices and broker accounts still require verification. [Evidence](docs/validation/cloud-acceptance-v226.md)

Historical result for design v225. **98 of 114 verified, 16 incomplete**. S264 used Qwen3 locally with the official Pi AgentSession and a synthetic gateway. A single explicit order lookup now displays a summary checked against one matching receipt. History and newly observed quantities remain distinct. A preview was opened and released without submitting an order. 1,923 targeted tests and 2,812 tests in the full suite passed. Live provider accounts and IBKR PAPER remain unverified. [Status](docs/agent-requirements.json) · [Evidence](docs/validation/local-model-order-review.md)

S221: Fixed import history retains opening/buyback/delivery sources after undo or removal. Renaming records cannot duplicate a source; exact existing reimport remains idempotent. 116 focused /2009 full tests and synthetic browser/restart/390px passed.68/114 verified,46 incomplete. [Evidence](docs/validation/ledger-import-source-history.md).

S220: Delivery now shares opening/buyback source and account checks, and immutable history prevents reuse after undo. 53 focused /2000 full tests, before/after reproduction and synthetic browser/restart/languages/390px passed. Complete reconciliation remains;68/114 verified,46 incomplete. [Evidence](docs/validation/ledger-delivery-source.md).

S219: Actual option openings now have explicit cutoff/source review, independent cash and optional earlier-trade references without closing the old leg. 63 focused /1994 full tests plus synthetic browser, restart, languages and 390px passed. Real settlement and reconciliation remain;68/114 verified,46 incomplete. [Evidence](docs/validation/ledger-option-open.md).

S218: Human-reviewed full/partial option buybacks now preserve exact cash, explicit old-cost allocation, atomic splits and stable source deduplication. 59 focused /1982 full tests plus synthetic browser, restart, languages and 390px passed. Real settlement and roll reconciliation remain;68/114 verified,46 incomplete. [Evidence](docs/validation/ledger-option-close.md).

S217: Receipt identity and exact cumulative fill continuity now preserve original orders and allocation on conflicts. 116 focused /1969 full tests, synthetic browser rejection/restart/idempotence, languages and 390px passed. Real broker corrections and settlement remain;68/114 verified,46 incomplete. [Evidence](docs/validation/order-receipt-continuity.md).

S216: Exact receipt quantities now govern lifecycle and read-only polling. Invalid observations preserve stored orders and legacy malformed snapshots display unknown. 108 focused /1961 full tests, actual synthetic scheduling, backoff, restart, pause/recovery, languages and 390px passed. Settlement and broker validation remain;68/114 verified,46 incomplete. [Evidence](docs/validation/order-observation-quantities.md).

S215: Shared execution allocation now retains malformed final receipts and legacy submitted orders. 45 focused /1954 full tests, synthetic blocking/release, three languages, restart and 390px checks passed. F70 portfolio risk, dynamic stops and real broker validation remain. Statuses unchanged:68/114 verified,46 incomplete. [Evidence](docs/validation/execution-budget-receipts.md).

S214: Fixed strategy records accept explicit complete end-boundary cash flows, exact cents and linked adjusted returns/drawdown. 33 focused /1949 full tests, synthetic import validation, pagination, three languages, period selection, restart and 390px checks passed. F61 still needs automatic trusted records, ownership and full reconciliation. Statuses unchanged:68/114 verified,46 incomplete. [Evidence](docs/validation/strategy-flow-adjustment.md).

S213: Roll cash checks now read registered same-source executions and current human decisions. Conflicts, stale or mismatched selections, missing fills and ambiguous namespaces withhold totals without replacing source rows. 39 focused /1942 full tests and synthetic UI languages, restart and 390px checks passed. No ledger, settlement or reservation updates. Statuses unchanged:68/114 verified,46 incomplete. [Evidence](docs/validation/wheel-roll-history.md).

S212: Legacy financial history now localizes labels and missing/conflicting values while retaining exact source strings and selected periods. 10 focused /1936 full tests, actual synthetic history rereads, byte-identical exports and 390px keyboard scrolling passed. The 128-file TSX scan reduced direct Chinese JSX text/attribute candidates from5 to0;34 translated array keys were reviewed. Dynamic sources and real model language behavior remain separate. Statuses unchanged:68/114 verified,46 incomplete. [Evidence](docs/validation/legacy-financial-languages.md).

S211: Polymarket fixed 24h filtered taker shares and matching price windows passed 46 focused /1935 full tests, 19 real public GETs, three-language UI, exports and 390px checks. 56 trades totaled 65459.563001 shares, independently matching one-page and three-page reads; the live UI showed +1.25pp. F64 meets its original acceptance:68/114 verified,46 incomplete. The 0.01-share minimum, ingestion latency and identity conflicts remain explicit. [Evidence](docs/validation/polymarket-trade-window.md).

S210: Kalshi fixed 24h trade windows retain exact quantities and evidence-backed pp changes. 58 focused /1927 full tests, 29 real public GETs, synthetic signed rankings, exports, three languages and 390px checks passed. One public window contained 2466 trades and 83415.26 contracts. F64 remains incomplete for Polymarket volume;67/114 verified,47 incomplete. [Evidence](docs/validation/prediction-statistics-window.md).

S209: Exact returned-book liquidity and requested depth are now visible. 75 focused /1919 full tests and 47 real public GETs, Yes/No navigation, pagination, full exports and 390px checks passed. F28 meets its original acceptance:67/114 verified,47 incomplete. [Evidence](docs/validation/prediction-liquidity.md).

S208: Local simulation UI supports three languages, explicit integer/decimal inputs and cancellation of stale preview responses. 58 focused /1913 full tests and synthetic partial fills, exact cash, remainder cancellation, privacy, restart and 390px checks passed. 66/114 verified,48 incomplete. [Evidence](docs/validation/local-paper-languages.md).

S207: Wheel and portfolio exposure UI support three languages, strict material parsing and readable mobile option tables. 39 focused /1908 full tests and actual synthetic Wheel costs, 10-unit multipliers, 22-group FX exposure pagination and 390px layouts passed. No orders;66/114 verified,48 incomplete. [Evidence](docs/validation/wheel-exposure-languages.md).

S206: Six holdings and contribution UI files support three languages with strict local validation and accurate missing-contract labels. 37 focused /1903 full tests, fixed snapshots, exact imported amounts, duplicate import, restart reread and 390px layouts passed. Original records unchanged;66/114 verified,48 incomplete. [Evidence](docs/validation/holdings-brief-languages.md).

S205: Six order-candidate and allocation/rebalance UI files support three languages, typed local validation and cancelled candidate requests.70 focused /1897 full tests and exact reservation reports, scenario rebalancing, synthetic contract previews, late-result isolation and 390px layouts passed. No orders submitted;66/114 verified,48 incomplete. [Evidence](docs/validation/allocation-orders-languages.md).

S204: Research following, monitoring, rule replay and ranking support three languages. Strict UTF-8 uploads clear stale snapshots.112 focused /1892 full tests and actual monitor lifecycle, exact proportional report, identical share files, ranking pagination/filter state and 390px layout passed. Three browser tasks; no model/provider/order calls.66/114 verified,48 incomplete. [Evidence](docs/validation/strategy-controls-languages.md).

S203: Documents, conversation strategy cards, revisions, 13 templates and record imports support three languages.129 focused /1887 full tests passed. Actual immutable v1/v2 revisions, locale state, exact source downloads, simulation-record deduplication and 390px layout verified. Five tasks, two inactive versions, one file and one simulation record; no model/provider/order calls.66/114 verified,48 incomplete. [Evidence](docs/validation/strategy-library-languages.md).

S202: Research-to-strategy forms, provenance and allocation cards support three languages. 98 focused /1882 full tests passed; actual draft/preview preservation, edit invalidation, source readback, exact cents and 390px layout verified. Six tasks used six synthetic GETs and saved one inactive version; no external model, orders or monitors.66/114 verified,48 incomplete. [Evidence](docs/validation/research-strategy-languages.md).

S201: Research, backtests and legacy stock research no longer force5000 history rows against the default100 cap. Readers honor configured and explicit smaller limits; truncation still blocks backtests.76 focused /1878 full tests and actual-app default-cap history, backtest, exact exports and390px passed. Two tasks, five synthetic FMP GETs; no external/model/orders.66/114 verified,48 incomplete. [Evidence](docs/validation/history-provider-limits.md).

S200: Market overview, opportunity cards and security charts use three languages. 104 focused /1872 full tests passed; exact source strings, 11-rate pagination, research drafts, financial chart state and 390px layout verified. Three tasks made nine synthetic FMP GETs; no model/network/orders. Existing history reads fail because fixed limit5000 exceeds default maxItems100; retained for next repair.66/114 verified,48 incomplete. [Evidence](docs/validation/market-overview-languages.md).

S199: Backtest reports and compound scenarios use three languages. 107 focused /1867 full tests passed; actual-app drafts, independent calculations, all 36 CSV trades, retained pagination and 390px horizontal scrolling verified. Main runtime made three tasks; separate mobile recheck one. No external model/network/orders. F43 remains incomplete elsewhere;66/114 verified,48 incomplete. [Evidence](docs/validation/backtest-compounding-languages.md).

S198: Option queries, supplier metrics, candidate screening, CSP coverage and shared research copy use three languages. 97 focused /1863 full tests and actual-app exact prices/large OI, equal exports and 390px layout passed. Final run made one task and two synthetic GETs; no external model/network/orders. Permission revocation removed results. Restore/logout were not claimed after an intercepted browser click; service stopped and page cleared. Other F43/F15 coverage remains incomplete;66/114 verified,48 incomplete. [Evidence](docs/validation/option-research-languages.md).

S197: Shared result cards, diagnostics, charts, export feedback and history use three languages. 64 focused /1859 full tests and actual-app saved history, range/draft preservation, equal exports and 390px layout passed. One synthetic runner invoked six actual deterministic tasks; no reruns, provider calls or orders. Other F43/E06 coverage remains incomplete;66/114 verified,48 incomplete. [Evidence](docs/validation/shared-results-languages.md).

S196: Cancel-and-replace copy is available in three languages with explicit whole-unit target input. 71 focused /1855 full tests and actual-app multilingual drafts, wheel stability, local plan/draft and mobile checks passed. One synthetic final cancellation produced quantity3 from total4 minus filled1; no gateway calls or approvals. Other F35/F43 coverage remains incomplete;66/114 verified,48 incomplete. [Evidence](docs/validation/replacement-languages.md).

S195: Seven reconciliation, cash-evidence and execution-decision components now use Simplified Chinese, Traditional Chinese and English. Structured CSV errors retain row identity. 79 focused /1852 full tests and actual-app multilingual drafts, identical exports, precise cash arithmetic, review, revocation and mobile checks passed. Other F43/W07 coverage remains incomplete;66/114 verified,48 incomplete. [Evidence](docs/validation/reconciliation-languages.md).

S194: Shared GET reads have a 30-second deadline covering headers and JSON bodies, explicit cancellation and late authorization isolation. 74 focused /1848 full tests and actual-app timeout/manual recovery/mobile checks passed. Writes and SSE keep their separate semantics. Other contracts and external validation remain incomplete;66/114 verified,48 incomplete. [Evidence](docs/validation/shared-read-deadline.md).

S193: Desktop baseline and poll reads stop after a 30-second deadline, with no automatic retry and with late results isolated. 38 focused /1840 full tests passed. A synthetic controller fixture timed out after 30004ms; the actual app verified three local notices. OS/remote delivery and other E06 contracts remain unverified;66/114 verified,48 incomplete. [Evidence](docs/validation/notification-read-timeout.md).

S192: Ten task forms and typed local errors use the 1606-entry language dictionary. Raw parameters, precision, time zones and permissions stay unchanged. 55 focused /1836 full tests passed, plus 30 localized browser forms, six draft comparisons and two deterministic tasks. Other F43 results/details and real model compliance remain unverified;66/114 verified,48 incomplete. [Evidence](docs/validation/language-task-forms.md).

S191: Conditional/OCO scenarios, prediction alerts and monitoring settings use the 1437-entry three-language dictionary. Original values and permissions are preserved. Explicit decimal text fields prevent wheel stepping of prediction thresholds. 57 focused /1833 full tests and synthetic browser checks passed. F43 remains incomplete;66/114 verified,48 incomplete. [Evidence](docs/validation/language-condition-alert.md).

S190: The local conditional workspace supports explicitly configured single/OCO scenario rules and manual quote evaluation. Four human routes validate projections before commit and expose no confirmation token. 38 focused /1830 full tests and synthetic UI/restart/mobile checks passed. Broker-native conditions/OCO/multileg remain blocked; F34 is incomplete. 66/114 verified,48 incomplete. [Evidence](docs/validation/conditional-workspace.md).

S189: Seven earnings-calendar and prediction research components now use the 1264-entry Chinese, English and Traditional Chinese dictionary. Exact values, source text, dates and local error boundaries are preserved. 49 focused /1824 full tests and synthetic browser locale/export/mobile checks passed. F43 remains incomplete; 66/114 verified and48 incomplete. [Evidence](docs/validation/language-research.md).

S188: Earnings calendars now have explicit date, symbol, display-zone and source-page queries, refresh, retained same-day revisions, and distinct unavailable/empty/no-match states. 69 focused /1821 full tests and synthetic FMP protocol browser checks passed. Real subscription, event timezone and complete coverage remain unverified; 66/114 verified and48 incomplete. [Evidence](docs/validation/earnings-calendar.md).

S187: Prediction books preserve bounded decimal precision, missing optional history stays valid JSON, and Kalshi outcomes retain explicit Yes/No direction. 58 focused and1814 full tests passed with real public GET/browser checks. F26 is verified against its original acceptance; 66/114 verified and48 incomplete. Liquidity/time semantics and model analysis remain separate gaps. [Evidence](docs/validation/prediction-depth-precision.md).

S186: Cross-strategy plans can account for explicitly confirmed USD stock limit-order reservations. Cash is reserved once, pending buys cannot cover sell commitments, and encumbered symbols cannot create new adjustments. 37 focused /1805 full tests passed; browser restart retained the report and created only one unapproved draft. Real broker funding and other obligations remain unverified. [Evidence](docs/validation/allocation-order-reservations.md).

S185: Portfolio consolidation validates every consumed snapshot row, monetary field, currency and explicit source timezone. Malformed rows block the result; unknown cash currencies suppress totals even for empty positions. 41 focused /1798 full checks and synthetic browser scenarios passed; real broker, FX and full equity semantics remain incomplete. [Evidence](docs/validation/portfolio-snapshot-boundary.md).

S184: Roll tracking and fixed execution cash views now support three UI languages (1114 entries), retaining raw provenance, exact values, confirmation state and original error traces. 33 focused /1793 full tests passed; a mobile notification wrapping fix was subsequently built, tested with 33 focused checks and verified in the browser. Other language coverage remains incomplete. [Evidence](docs/validation/language-rolls.md).

S183: Roll tracking compares fixed execution evidence with each leg, explicit price/commission units, stable execution IDs and observed quantities. 33 focused /1790 full tests and synthetic browser checks passed. Final settlement, cross-snapshot evidence and resource/ledger closing remain unverified. [Evidence](docs/validation/wheel-roll-execution-cash.md).

S182: Multi-security financial comparison now includes 20 reported financial, valuation, liquidity and leverage metrics with explicit period/currency groups, revision conflicts and provenance. 74 focused /1783 full tests and synthetic FMP browser checks passed. Actual feeds and complete research remain unverified. [Evidence](docs/validation/financial-comparison.md).

S181: Ledger attribution now validates stored/query identities and shares strict response contracts across application, Hono and React. Refresh clears old forms and ignores superseded responses. 52 focused /1774 full tests and synthetic browser checks passed; E03/E06 remain in progress. [Evidence](docs/validation/ledger-binding-boundary.md).

S180: Account attribution, opening coverage and actual delivery controls now use the shared three-language dictionary (965 messages). 43 focused /1768 full tests and synthetic browser checks passed; financial values, source text and explicit human consent remain unchanged. F43 is still in progress. [Evidence](docs/validation/language-ledger-workflows.md).

S179: Broker support and ledger correction/reversal controls now use the shared three-language dictionary (866 messages). 35 focused /1766 full tests and synthetic browser checks passed; financial values, source text and explicit human consent remain unchanged. F43 is still in progress. [Evidence](docs/validation/language-ledger.md).

S178：最新人工账本更正的专用撤销预览/确认，原事件与完整状态/版本核对、事务及不可变投影；90专项/1763全量和合成UI通过。W07真实事件/完整资金闭环继续，65/114完整、49未完整。 [Evidence](docs/validation/ledger-correction-reversal.md).

S177：Webull固定签名GET只读、精确金额与生产/沙箱身份、三券商路由/共同门控/能力说明；76专项/1755全量及合成HTTP浏览器通过。F56仍进行中，RockFlow和真实地区/权限/连接未验收；65/114完整、49未完整。 [Evidence](docs/validation/webull-read.md).

S176：moomoo固定REST只读/精确账户身份、跨券商白名单路由与共同断开门控、四券商能力说明；68专项/1742全量及合成HTTP浏览器通过。F56由TODO进入IN_PROGRESS；真实连接/地区权限、RockFlow/Webull适配仍待，65/114完整、49未完整。 [Evidence](docs/validation/moomoo-read.md).

S175：明确输入的底层身份/ETF一层权重与时点FX、精确重复敞口和缺项；46专项/1729全量及合成浏览器通过。自动可信来源、完整风险与账户绑定再平衡继续，F12保持IN_PROGRESS。 [Evidence](docs/validation/portfolio-exposure.md).

S174：期权有界分页、明确期限/数量/流动性门槛、身份/有效时点与精确排序；56专项/1718全量及合成浏览器通过。完整来源覆盖/真实订阅和外部验收继续，F14保持IN_PROGRESS。 [Evidence](docs/validation/option-candidate-screening.md).

S173：人工PAPER双腿关联、独立数量观测、预计费用、源hash/版本与重新核对；51专项/1709全量和合成UI/重启通过。实际成交费用/现金/义务/账本闭环与外部联调继续，W08保持IN_PROGRESS。 [Evidence](docs/validation/wheel-roll-tracking.md).

Fixed holdings reports accept separate human-imported net PnL materials with immutable provenance, exact per-currency residuals and explicit unknowns. 29 focused /1702 full tests and synthetic UI/restart passed; automatic broker daily attribution and external acceptance remain incomplete. [Evidence](docs/validation/holdings-contributions.md).

Polymarket outcome-verified historical prices now retain fixed 24h request windows and actual observation times/precision. 50 focused /1694 full tests, public GETs and isolated UI replay passed. Gamma volume units/windows and Kalshi exact windows remain incomplete. [Evidence](docs/validation/prediction-price-windows.md).

PAPER cancel-and-replace binds a new draft to final cancelled fills and immutable source identity; both cancellation and submission retain separate human approval. 74 focused /1684 full tests and synthetic UI passed. F35 is in progress; native amendments, FX, funding and real broker acceptance remain incomplete. [Evidence](docs/validation/paper-order-replacement.md).

Wheel review now rejects inconsistent filled/remaining quantities, fractional option contracts and incomplete terminal snapshots without rewriting observations. 46 focused /1674 full tests and synthetic read-only UI passed. Full broker resource lifecycle remains incomplete; 65/114 verified, 49 incomplete. [Evidence](docs/validation/wheel-observation-quantities.md).

Fixed strategy records now separate backtests, user-imported simulation and user-imported actual history. Exact-cent validation, immutable source identity and explicit cash-flow gaps passed 16 focused /1668 full tests plus synthetic UI checks. F61 remains in progress; 65/114 verified, 49 incomplete. [Record contract](docs/strategy-records.md).

A07 diagnostic, ownership and trust-boundary clauses are verified; 68 focused /1660 full tests and synthetic failure/replay UI passed. Remaining requirements retain their own incomplete states. [Clause evidence](docs/validation/diagnostic-contract-review.md).

Historical checkpoint S166: persists ledger event origins in the source transaction and preserves them on cross-database replay; 95 focused /1655 full tests and synthetic UI passed. Full A07 graph and contract review remains. [Evidence](docs/validation/ledger-origin-diagnostics.md).

Historical checkpoint S165: correlates compatibility calls and order events;57focused/1648full tests and synthetic UI passed. Ledger outbox correlation and full graph acceptance remain. [Evidence](docs/validation/compatibility-order-diagnostics.md).

Historical checkpoint S164: correlates management requests and audit;162focused/1642full tests and synthetic UI passed. Legacy compatibility and full graph acceptance remain. [Evidence](docs/validation/management-request-diagnostics.md).

Historical checkpoint S163: correlates research/allocation runs;46focused/1632full tests and synthetic UI passed. A07 management paths remain incomplete. [Evidence](docs/validation/research-allocation-diagnostics.md).

Historical checkpoint S162: correlates strategy/order monitor runs;65focused/1623full tests and synthetic UI passed. Remaining A07 paths are incomplete. [Evidence](docs/validation/monitor-diagnostics.md).

Historical checkpoint S161: correlates alert, assistant-job and independent native runs;84focused/1614full tests and synthetic UI passed. Remaining A07 paths are incomplete. [Evidence](docs/validation/worker-diagnostics.md).

Historical checkpoint S160: adds actual remote-MCP protocol boundary tests; T06 remains incomplete. See [limits and evidence](docs/validation/remote-mcp-isolation.md).

Pi's native sessions, discovery, compaction, retries, read/bash/edit/write, extensions and separate native entry are retained. See [third-party notices](THIRD_PARTY_NOTICES.md). Models explain results; code calculates amounts and Greeks, and the model cannot confirm or submit an order.

[Data backup and restore](docs/data-maintenance.md) · [Technical design](docs/technical-design.md) · [BOBBY scope and gaps](docs/bobby-coverage.md)

## Features

- Black–Scholes and CRR pricing, implied volatility, Greeks, scenarios, and covered-call / cash-secured-put checks.
- A SQLite strategy ledger with integer-cent accounting and per-symbol option cash flows.
- Financial research, technical indicators, portfolio backtests, prediction-market comparisons, reports, and local alerts.
- Conversational order preparation: missing-field questions, contract lookup, what-if preview, human review, broker warning handling, and status reconciliation.
- File and shell tools, resource discovery, compaction, retry, session trees, and an isolated native CLI for TUI, RPC, extensions, and MCP.

## Run locally

The full application is tested on **macOS with Node.js 26**. File, shell, and native-CLI isolation currently require macOS `sandbox-exec`.

For native `grep` / `find` and the full test suite, install the search executables with `brew install ripgrep fd`. Sandboxed tools cannot download dependencies. The default four file/Shell tools do not need these executables.

```sh
git clone https://github.com/Leon1689/trading-agent.git
cd trading-agent
npm ci --ignore-scripts
node apps/trading-agent/cli.js init --home "$HOME/.local/share/trading-agent"
npm start -- --home "$HOME/.local/share/trading-agent" --port 3100
```

Open the local authentication URL printed by the server. The default configuration leaves models and data providers disabled; local calculations and the ledger remain available.

Configure `config.json` in the selected data directory. Store credentials in environment variables; `.env.example` lists names, and the application does not automatically load `.env` files.

## Execution modes

| Mode | Behavior |
|---|---|
| `READ_ONLY` | Research and broker queries; no broker order submission. |
| `LOCAL_PAPER` | Local order book with explicit manual simulation fills. |
| `IBKR_PAPER` | Allowlisted DU accounts; separate human confirmation for orders and each broker warning. |

The release contains the IBKR paper protocol adapter, verified against controlled responses. Live model and brokerage connections require configuration and independent acceptance checks. Funded-account execution, copy trading and native multi-leg execution remain unavailable. Paper FX requires an explicit launch grant and per-action review.

## Project layout

`apps/trading-agent` hosts the standalone app. `packages/trading` contains domain tools and runtime adapters; `packages/ledger` owns the ledger. `packages/preset` retains legacy Harness compatibility and is not required by the main application. Documentation, credential-free examples, and CI live in `docs`, `examples`, and `.github`.

The application implements the trade-intent state machine, human-confirmation workflow, scoped service catalog, deterministic calculations, strategy ledger, and provider adapters. The external runtime supplies the generic agent loop, native tools, and terminal capabilities. See [implementation](docs/implementation.md) and [runtime integration](docs/runtime-integration.md) for the boundaries and code references.

```sh
npm run check
npm test
node examples/option-pricing.mjs
```

See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), and the [verification notes](docs/verification.md).

## License

[MIT](LICENSE). Upstream attribution is preserved in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Reconciliation and monitoring

Version 3.4 adds saved position/execution comparisons with explicit account and contract mappings, plus per-order opt-in background status queries. Reports do not post to the ledger; monitoring never submits or replays an order. See [usage, contracts and limits](docs/reconciliation-and-monitoring.md). Run `node examples/reconciliation.mjs` for an offline synthetic example.

## Personal assistant (3.5)

Investment plans with human acceptance, holdings briefings, same-expiry multi-leg option payoff and Greeks, public prediction order books, persistent research/condition jobs, and opt-in browser notifications. See [design and limitations](docs/personal-assistant.md) and [coverage](docs/bobby-coverage.md). Run `node examples/personal-assistant.mjs` without credentials.

Development instructions: the root `AGENTS.md` and every file referenced by the acceptance matrix are part of the release source. `npm run check:publication` rejects untracked evidence; prepare and review a complete Git candidate before running it.

Conversation opportunity cards retain provenance and continue into question or strategy drafts. Live-source integration remains unverified.

Persisted display checkpoints recover trimmed conversation events without replaying tasks; legacy and bounded partial views are labeled.

Mobile/PWA and permission-gated dictation review/selected-message reading are implemented. Real microphone, system voice and phone installation remain unverified.

Market overview uses the existing research task for exchange status, indices and raw Treasury observations. Real provider entitlement, delay and yield units remain unverified.

Wheel holdings now separate personal and broker costs, expose coverage gaps and link to fixed-snapshot CC/CSP research with independent permissions.

The inbox supports fixed-snapshot reconciliation details and human review notes, without ledger posting or order execution. Source changes invalidate old reviews.
