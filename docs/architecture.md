# trading agent architecture

## v247 · Desktop statement boundaries

The inbox compares one selected file with the visible unresolved PAPER stock order in the browser. It holds no broker port and sends no file or result. The strategy view shares the bounded CSV decoder and can send signed net deposits in integer cents with daily observations to the existing comparison endpoint.

## v246 · IBKR desktop review

The [Mac launcher](validation/ibkr-desktop.md) runs one local child with an explicit mode. Opening the native window does no brokerage I/O. The user chooses a transient read-only session, one readback of the original order, or a separate PAPER workbench. The latter validates the full selected account both before and after its native permission prompt. Its per-account records persist. Closing the launcher stops the service. This action does not cancel any order. The dedicated launcher has no model, phone service, scheduled trading, shell or agent file access.

React can fill a regular-hours USD stock form from one local sentence. The task still uses the existing contract selection, preview, server challenge and inbox. The API keeps approval credentials out of model tools. Application and domain services independently check receipt continuity, remaining quantities, amendment eligibility, portfolio limits and expiry. The funding and account protection views share a previously reviewed observation only after an explicit request.

Strategy review reads the selected immutable run and visible snapshots through the existing detail route. It compares executions and user-selected daily close observations in separate requests. The browser parses IBKR CSV locally. The server receives only the normalized observations and scope bindings, discards them after comparison and never promotes the source to broker-verified history.

## v245 · Desktop phone pairing

The workbench header opens [iPhone alert pairing](validation/iphone-pairing.md) on demand. The conversation and portfolio views stay mounted under a modal. The inbox reuses its own controller so an unfinished receipt stays editable. Both paths use the same local pairing endpoints and approval boundary. The public installation link contains no pairing parameters. The shortcut grants no access to research, accounts, or orders.

## v244 · On-device notification history

The public and private companions each have a local [notification center](validation/iphone-pairing.md). A push starts the normal fixed system alert and a separate, bounded IndexedDB transaction. The worker ignores payloads and generates a local key. Only that key, the device timestamp and a local read flag are stored. A worker message or a return to the foreground refreshes the view. A notification opens the matching local entry. The home screen bell opens history, with separate access to pairing. No notification content is fetched from the desktop. No read state, approvals, history, or analytics leave the phone.

## v243 · Manual receipt codes

The phone exposes manual entry after its encrypted handoff has been acknowledged. The phone copy action writes exactly the twelve digits displayed to the owner. A direct QR transfer stays available while a handoff is pending or unavailable. The relay and the desktop approval boundary are unchanged.

## v242 · Inbox access to iPhone alerts

An active, visible unread notice now offers one stable action. Until the desktop confirms pairing it only navigates to the phone panel. The panel can focus the originating review button after enrollment. A lookup error exposes a read-only recovery path. The browser has no authority to infer a recipient or retain a previous send approval. This change adds no transport or account permission.

## v241 · One phone receipt, two desktop inputs

The public companion can [hand off an encrypted receipt](validation/iphone-pairing.md) through one fixed HTTPS service. Only a confirmed phone subscription can start a deposit. Selecting QR-only skips it. The browser cannot call the retrieval path through the companion policy. The desktop server fetches an opaque envelope using a capability derived from the current invitation and the typed reference. A public QR carries the original sealed packet directly and needs no lookup. The private app continues to use its own listener.

Verification, enrollment and each send are distinct desktop actions. The service has no route to the desktop or broker. The owner can always use a local QR when the service is unavailable.

## v240 · Opening the right phone screen

A [desktop invitation](validation/iphone-pairing.md) opens the alert sheet on the public companion or the owner's configured HTTPS origin. That release had no external handoff. See v241 above for the current public option. The private build can resolve the short reference only through its existing same-origin exchange. Neither entry grants a research session, account access or delivery permission. The separate research QR encodes only the private root address.

The opt-in [Hub](local-hub.md) can check the signed-in Tailscale device locally without enumerating peers. The operator owns network configuration and HTTPS. The desktop, the brokerage gateway and the mobile listener retain separate boundaries.

## v239 · iPhone alerts

The optional private listener receives a narrow alert exchange with just two operations. The first resolves a desktop invitation on the authenticated private origin. The second accepts one sealed subscription from the same temporary connection. The desktop retains the original five-minute lease, owns enrollment and checks every send separately. The static public client has no relay. QR and user-initiated transfer work locally. See [device evidence](validation/iphone-pairing.md).

## v235 · User-triggered comparisons

[Strategy comparisons](strategy-records.md) read scoped local snapshots through a narrow application port. Conditional and combination studies look up one instrument and side at a time through the existing market task. The study repository has no broker write port. A mismatch discards the group. Both paths retain independent execution approval. Desktop, public mobile and private mobile keep distinct authority boundaries. See [verification limits](validation/remaining-verification.md).

## Independent Hub and mobile clients

The [local Hub](local-hub.md) starts an isolated journal, a user-configured DeepSeek session or an explicit IBKR Paper profile. A second, opt-in loopback listener can serve the [private mobile app](private-mobile.md) through the owner's Tailscale Serve endpoint. A device grant requires a matching owner, desktop session, account selection, expiry and separate research and cost permissions. The core API and Gateway stay on the computer.

The private client uses a dedicated Pi chat and a bounded number of research questions. It can read the same cost projection as the desktop without passing ledger values to the model. Public Pages distributes an independent static bundle without access to any private endpoint. Each client fills a single editable question from a microphone gesture. No automatic message or order follows. A separately paired iPhone can receive one generic alert following a per-notice desktop confirmation.

See [mobile and Hub validation](validation/mobile-hub.md). The current [matrix](agent-requirements.json) covers 117 requirements as of 2026-12-19, design v240.

2026-12-16 · design v232 · S277 and S278. The [design](agent-design.md) covers 114 requirements. The [acceptance matrix](agent-requirements.json) records 100 verified, 12 implemented and 2 blocked. Dated sections describe their respective versions.

## Conversational research and per-stock cost

The separate DeepSeek workbench boots a local PI AgentSession with a credential held in memory. Chrome receives a local authenticated UI. The native macOS launcher only receives a loopback port for reopening. Opening the research app starts neither broker connections nor scheduled work. The PAPER profile binds the existing account-specific store, verifies one simulated identity and keeps transaction review in the human UI. The original CLI, native extensions and permission controls remain available.

The conversation chooses among the ten existing trading tools. A company lookup resolves a ticker, checks the issuer against SEC submissions, and reads the exact filing period or disclosure index. A separate fixed IBKR read port runs through the persistent broker connection gate and checks identity before and after a query. Changing a grant discards the affected view.

A stock card issues a separate human request for the current selection. Its local ledger projection never becomes a model tool result. A hypothetical scenario uses only supplied numbers. The optional long-option receipts extend the existing event store and share its version, correction, source and reconciliation rules.

[Usage](deepseek-workbench.md) · [Evidence and limitations](validation/conversational-research.md)

## Previous records

S275 separates a missing list match from the last known receipt across reconnects. The order service retains prior fills and invalidates stale reviews. A new complete snapshot can restore a working state. The [one-shot reader](validation/ibkr-paper-local.md) opens private local history read-only, verifies one selected PAPER account across queries and creates no order server.

S274 gives inactive orders a separate, refreshable state. The broker adapter keeps the list observation when optional order details are missing or inconsistent. The application checks unresolved orders in the same account and contract before accepting another preview or review. The inbox and chat show the observed quantities. Only a new consistent snapshot can restore working-order actions.

S271 checks each IBKR submission or warning response against one frozen order. The contract requires a single unambiguous outcome. The application verifies supplied account and client references and keeps warning identifiers private. Uncertain results require reconciliation. The isolated browser tests cover both a blank desktop workflow and a narrow-screen draft.

S270 adds a separate [IBKR PAPER order launcher](validation/ibkr-paper-orders.md). Read-only access stays independent. Only the local human review routes can approve a broker action. The dedicated order workspace keeps per-account history for recovery and requires exactly one selected simulated account. When a forced order refresh returns an empty array, a single paced non-forced read checks the refreshed list. A cancellation error preserves the source order and its commitments until reconciled. Conflicting order identities or limit prices stop the workflow. The end-to-end exercise uses a fully synthetic gateway.

S268 adds an [isolated IBKR PAPER workbench](validation/ibkr-paper-local.md). A single selected account is bound to the read-only provider for one process. The optional paperOnly check verifies selection and environment before portfolio access, again before orders and after the snapshot. The account contract covers the existing DU form and the observed DUT form. Independent execution grants and per-action human review stay in force. Quote time, preview receipt and broker notices are shown separately. One broker What-If succeeded. No order was sent.

S265 checks account ownership before provider data is trimmed. Option screening carries original metrics and the source page into ranked results. Preview and lookup paths compare the full order terms. Strategy imports use the server clock, and funding checks revalidate position times. The UI shares notification privacy across search and inbox, releases speech permissions on navigation and waits for static shell installation. The isolated CLI test harness serves migration and Chromium checks. [Validation and remaining conditions](validation/cloud-acceptance-v226.md)

S264 used Qwen3 locally with the official Pi AgentSession and a synthetic gateway. A single explicit order lookup now displays a summary checked against one matching receipt. History and newly observed quantities remain distinct. A preview was opened and released without submitting an order. 1,923 targeted tests and 2,812 tests in the full suite passed. Live provider accounts and IBKR PAPER remain unverified. [Evidence](validation/local-model-order-review.md)

An optional read-only historical US options view checks every returned contract before local filtering and pagination. The public IBM example was tested. Provider-native fields retain unknown scales and observation times. No personal subscription or execution entitlement was verified. [Evidence](validation/historical-us-options.md)

The holdings view now reports the account list returned by each configured broker. Settings retain the last manual check across a disconnect. No account or trading entitlement was tested with a real broker. [Evidence](validation/broker-probe-coverage.md)

The RockFlow adapter accepts a single PAPER account and three pinned read tools. Two isolated application runs used simulated responses. Broker accounts, access by region and subscribed feeds remain unverified. [Evidence](validation/rockflow-read-bridge.md)

PAPER currency conversion has a separate per-account policy and requires read access through the same gateway. A person confirms each USD debit, each broker warning and each cancellation. An estimate or acknowledgement cannot establish a fill or settled cash. Verification used a loopback test service with synthetic data. No external account or funds were accessed. [Evidence](validation/paper-fx-conversion.md)

The inbox supports a separately enabled price change for an unfilled PAPER limit order on a USD stock. Each change and each broker warning require a separate human decision. The original price and cash reservation remain in effect until the same order is read back. Tests used synthetic data and a loopback server. Authenticated PAPER and currency conversion still require validation. [Evidence](validation/paper-amendments.md)

The inbox now tracks local PAPER plan capital in USD against a separately authorized read-only account snapshot. Every change needs a fresh human review. Changing plan capital pauses the plan and requires a separate snapshot and resume step. No funds move and no order is authorized. Acceptance used isolated synthetic accounts and strategies. [Evidence](validation/paper-funding-review.md)

Strategy monitors can now check the selected PAPER gateway session through a separate read-only user action. The check grants no trading authority. Two restarts, slot limits, revocation and draft retention were tested against a loopback fixture. Authenticated brokerage validation remains open. [Evidence](validation/strategy-paper-evidence.md)

Optional USD account protection now checks gross exposure, cash, NAV and drawdown from explicitly reviewed snapshots alongside allocation and frequency limits. Two independent restarts and 24 isolated browser review requests were verified. Real broker testing remains open. [Evidence](validation/execution-account-protection.md)

US option research separates quote feeds, contract pages, provider-reported metrics and unknown units. Tests covered 17 simulated browser tasks. Actual subscriptions, deployment and broker validation remain open. [Evidence](validation/us-option-metadata.md)

Public TAIFEX chains for TXO and standard CDO contracts now have explicit units, missing times and stable filters. Four read-only responses and 156 offline pages were checked. Paid feed access and broker validation remain open. [Evidence](validation/exchange-option-chain.md)

S253 implemented opt-in, single-use Pushover delivery with a generic message and persisted receipts. Tests intercepted every outbound request. Desktop and real device delivery remain unverified. [Evidence](validation/notification-channel-delivery.md)

S252 fixed cancellation of pending uploads under garbage collection and tested real loopback shutdown with partial headers and disconnected clients. G05 and G08 remain blocked on external verification and the strict completion gate. [Evidence](validation/request-body-cancellation.md)

S251 verified F30 against TWSE daily closes, recent Federal Reserve releases, SEC filings and timestamped Polymarket order books. Checks and de-duplication survived application restarts. Only the local inbox received notices. No trade or wallet action was enabled. [Evidence](validation/public-observation-alerts.md)

S250 verified F07 and F63 with TWSE daily stock rankings, the Taiwan weighted index and U.S. Treasury par yields. The exchange and Treasury keep their respective calendar dates. Publication delay remains unknown. The rankings disclose the universe and any estimated figures. [Evidence](validation/public-daily-ranking-and-overview.md)

S249 verified F02 and F09 for recent Federal Reserve policy releases and SEC 8-K filings through the read-only public index. Provider delay remains unknown. A reference populates an unsent research question or an unexecuted strategy preview. It never requests an order. [Evidence](validation/public-events-and-opportunities.md)

S248 verified F27 using two public weather markets through the official Pi runtime and an isolated local model. Single-market prediction research checks the requested identity, links official source terms and keeps timing and raw exceptions separate from the model’s interpretation. Price-implied percentages use the reported decimals. Missing quote times and final outcomes stay unknown. Both prediction platforms remain read-only. Both model replies contained repetition. Check the source cards for omitted timing and links. [Evidence](validation/prediction-rules-and-dialogue.md)

S247 verified F47 with a two-turn local model preview and human review in the browser. Inputs retain their wording, conversions, accepted defaults and revisions. An unconfirmed proposal supplies no authority to run, backtest, allocate capital or place an order. Earlier failures and a limited grammar are documented. G05 and G08 remain blocked. [Evidence](validation/strategy-questions-and-provenance.md)

S246 verified F36 with six turns on an isolated local model and the official Pi session. The first trials exposed a blank page, a missing account after compaction and an incorrect answer after release. The UI now displays the actual constraints for each turn independently of the generated answer. Only synthetic accounts were used. G05 and G08 remain blocked. [Evidence](validation/conversation-constraints-and-accounts.md)

S245 verified F43 and F69 with the official Pi SDK and a real isolated local model. After initial language, code and risk wording errors, seven fresh conversations preserved the requested fields and consent boundaries. A limited comparison flagged 11 of 30 replayed responses. Review the original text. Neither displayed preferences nor saved notes grant execution rights. G05 and G08 remain blocked. [Evidence](validation/native-language-and-preferences.md)

S244 verified F04 in a real local model session with the official Pi SDK. It compares two synthetic issuers and replays three SEC annual filings with hypothetical market caps. Explicit formulas, issuer-specific gaps and local quote checks flag observed cross-issuer and formula errors, including three wrong net margin formulas in a follow-up. The original replies remain available and free text requires review. G05 and G08 remain blocked pending configured deployments, remaining features and the strict completion check. [Evidence](validation/local-model-research-journey.md)

S243 verified F05 with six real public SEC reads for three FY2024 issuers. Forty-one facts were checked against raw rows. One missing value stayed missing. Common-date comparisons, diagnostic ratios and optional hypothetical multiples are deterministic. F04 still awaits a real model journey. No subscription, user credentials, brokerage or orders were used. [Evidence](validation/filing-evidence-and-period-analysis.md)

S242 keeps source dates and converts only unambiguous release times. A source page can be read in bounded segments, with a restart on content changes. Refresh compares observed revisions. A local JSON file may support a scoped absence only within its own indexed declaration. An empty provider page proves no such absence. The adapter was tested with synthetic GETs. Independent feed and issuer verification remain open. [Evidence](validation/earnings-coverage-and-revisions.md)

S241 adds five linked security views and a removable research context in the composer. The context carries only the selected symbol, period, observed metrics and source metadata. Switching symbols, changing the request or revoking scope invalidates it. Local React, Hono, synthetic adapter and scripted chat tests passed. Live feeds and model quality remain unverified. [Evidence](validation/security-drilldown-and-follow-up.md)

S240 closes a review on the server when the owner exits the frozen card. Refresh waits for outstanding release requests across inbox remounts. A release is session- and revision-bound. It cannot cancel a broker order or change an existing commitment. Exercised with an isolated scripted chat runner and preview-only gateway. Real model and IBKR PAPER integration remain unverified. [Evidence](validation/human-challenge-release.md)

S239 adds local-only stop, profit, OCO, reference-price and multi-leg studies. Synchronous quote batches, leg ratios, option multipliers and fees are checked without creating or splitting orders. The ordinary limit-order confirmation shows the exact scope and resting-order risk. No broker-side conditional or combination approval exists. No external connection was tested. [Evidence](validation/conditional-capability-and-leg-review.md)

S238 implements F66 funding review for plan-derived drafts. Submitted orders, a separately authorized read-only snapshot, cash bases, encumbrances and preview fees are compared in exact minor units. A review receipt grants no trading authority. Recheck at challenge and again inside reservation. Only simulated fixtures have been exercised. Real IBKR PAPER remains unverified. LIVE remains unavailable. [Evidence](validation/strategy-funds-and-transfer-review.md)

S237 verifies F68 for user-confirmed USD portfolios with whole shares, ETFs and standard physically settled options. Calendar runs produce review lists only. Shared collateral, outstanding orders and new delivery commitments constrain adjustments. Transferring a single line creates an unapproved draft. F66 still requires independent account and execution reconciliation. [Evidence](validation/cross-strategy-funding-and-rebalance.md)

S236 adds immutable history selection and inception, full, 30 and 90 day windows for F61. Optional settlement evidence reconciles units, cash, fees and closes. Dedicated local simulated fills are reconstructed separately. Imported ACTUAL statements remain self-reported pending external validation. [Evidence](validation/strategy-history-and-reconciliation.md)

S235 verifies F45 in the local application. Profile updates, read-only connection controls, logout and scoped field and record management are exercised through React and Hono. The signed five-minute preview and its receipt protect independent local records against changed content, linked data and cross-session replay. The test broker is synthetic. Live provider verification remains under F56 and G05. [Evidence](validation/personal-lifecycle-and-retention.md)

S234 implements F13 and F57 for external verification. A selected account and selection revision gate a minimal activity view. Cash, settled cash, available funds, buying power, orders and fills keep their own units, coverage and times. Application access stays separate from the brokerage session. Synthetic HTTP checks do not verify any connected account. [Evidence](validation/account-environment-and-balances.md)

S233 verifies F11. Daily briefs reconcile instrument-level P&L, opening and closing marks, signed fills, external flows and per-currency balances against a fixed account snapshot. Event times, follow-up checks and human-imported evidence retain their sources. All acceptance data was synthetic. [Evidence](validation/daily-contribution-evidence.md)

S232 verifies F12. Bound account snapshots and declared statements support explicit stock identities, single-level fund constituents, delta-equivalent option exposures, direct FX, aggregate concentration, price shocks and non-executable target gaps. Tests used synthetic documents and real local application paths. [Evidence](validation/bound-portfolio-risk.md)

S231 verifies F58. Cross-account comparisons use explicit instrument identities, separate reported cash, signed positions and time-matched direct FX rates. Daily and interval changes include flows and FX effects. The separate statement-only view has no broker, storage or trading capability. Tests used isolated synthetic sources. [Evidence](validation/fixed-asset-consolidation.md)

S230 verifies F16. Fixed holdings, the three Wheel tasks and an opt-in draft comparison share a deterministic per-account cost and delta breakdown. Scenario deltas remain separate. Wrong legs and denied snapshots cannot supply a roll or ledger amounts. Tests used synthetic sources. [Evidence](validation/wheel-account-delta.md)

S229 ran the local G05 and G08 checks, fixed two offline examples and stopped late search results after permission changes. Run npm run check:startup after building to verify the CLI, served assets, migration and restart in temporary directories. Real model, market and broker integration and the strict completion gate remain blocked. [Evidence](validation/clean-bootstrap-journeys.md)

S228 verified U06 across all 70 shortcuts. Browser checks cover desktop keyboard and narrow pointer navigation, accessible names and descriptions, retry, offline recovery, idle expiry and cross-tab logout. A Chromium accessibility tree was inspected. Physical devices and spoken output remain untested. [Evidence](validation/accessible-feature-navigation.md)

S227 verified G04. Each of the 70 source entries links to a user path, UI code, application services, registered routes, named behavioral tests and the original acceptance. All 135 linked tests ran in both suites. This traceability check leaves all 70 individual statuses unchanged. [Evidence](validation/feature-traceability.md)

S226 verified E03 and E06 locally. All 172 private routes have response contracts. The suite rejected 362 malformed requests before any business call. The browser resumed from event 8 to 11 and created one incomplete draft with zero order requests. All 2,131 tests passed with isolated data. Live integrations remain open. [Evidence](validation/input-and-response-contracts.md)

S225 verified W07 for fixed snapshots, orders, executions, ledger receipts and separately booked cash movements. Conflicts link to scoped human decisions and reversals without automatic posting. All 411 focused and 2,096 full tests passed. Live data completeness and external integration remain unverified. [Evidence](validation/fixed-reconciliation.md)

S224 verified T06 and G02 at the application boundary. Saving reports, strategy versions and backtests now requires explicit researchWrite. Real macOS CLI, RPC and MCP tests used synthetic services. All 718 focused and 2,071 full tests passed. External broker and model verification remains open. [Evidence](validation/native-authority.md)

S223 verifies W03 and W04 across account capture, holdings, human review, durable reservation and restart. The server checks pending orders and settled cash again in the approval transaction. Incomplete broker evidence requires review. All 307 focused tests and 2,046 tests in the full suite passed with isolated data. [Evidence](validation/wheel-snapshot-resources.md)

S222 verifies W08 with separate ledger events for both execution orders, credits and debits, partial fills, cancellation, cost review and restart. All 48 focused tests and 2,011 regression tests passed with synthetic data. [Evidence](validation/wheel-roll-acceptance.md)

S221: Fixed import history retains opening/buyback/delivery sources after undo or removal. Renaming records cannot duplicate a source; exact existing reimport remains idempotent. 116 focused /2009 full tests and synthetic browser/restart/390px passed.68/114 verified,46 incomplete. [Evidence](validation/ledger-import-source-history.md).

S220: Delivery now shares opening/buyback source and account checks, and immutable history prevents reuse after undo. 53 focused /2000 full tests, before/after reproduction and synthetic browser/restart/languages/390px passed. Complete reconciliation remains;68/114 verified,46 incomplete. [Evidence](validation/ledger-delivery-source.md).

S219: Actual option openings now have explicit cutoff/source review, independent cash and optional earlier-trade references without closing the old leg. 63 focused /1994 full tests plus synthetic browser, restart, languages and 390px passed. Real settlement and reconciliation remain;68/114 verified,46 incomplete. [Evidence](validation/ledger-option-open.md).

S218: Human-reviewed full/partial option buybacks now preserve exact cash, explicit old-cost allocation, atomic splits and stable source deduplication. 59 focused /1982 full tests plus synthetic browser, restart, languages and 390px passed. Real settlement and roll reconciliation remain;68/114 verified,46 incomplete. [Evidence](validation/ledger-option-close.md).

S217: Receipt identity and exact cumulative fill continuity now preserve original orders and allocation on conflicts. 116 focused /1969 full tests, synthetic browser rejection/restart/idempotence, languages and 390px passed. Real broker corrections and settlement remain;68/114 verified,46 incomplete. [Evidence](validation/order-receipt-continuity.md).

S216: Exact receipt quantities now govern lifecycle and read-only polling. Invalid observations preserve stored orders and legacy malformed snapshots display unknown. 108 focused /1961 full tests, actual synthetic scheduling, backoff, restart, pause/recovery, languages and 390px passed. Settlement and broker validation remain;68/114 verified,46 incomplete. [Evidence](validation/order-observation-quantities.md).

S215: Shared execution allocation now retains malformed final receipts and legacy submitted orders. 45 focused /1954 full tests, synthetic blocking/release, three languages, restart and 390px checks passed. F70 portfolio risk, dynamic stops and real broker validation remain. Statuses unchanged:68/114 verified,46 incomplete. [Evidence](validation/execution-budget-receipts.md).

S214: Fixed strategy records accept explicit complete end-boundary cash flows, exact cents and linked adjusted returns/drawdown. 33 focused /1949 full tests, synthetic import validation, pagination, three languages, period selection, restart and 390px checks passed. F61 still needs automatic trusted records, ownership and full reconciliation. Statuses unchanged:68/114 verified,46 incomplete. [Evidence](validation/strategy-flow-adjustment.md).

S213: Roll cash checks now read registered same-source executions and current human decisions. Conflicts, stale or mismatched selections, missing fills and ambiguous namespaces withhold totals without replacing source rows. 39 focused /1942 full tests and synthetic UI languages, restart and 390px checks passed. No ledger, settlement or reservation updates. Statuses unchanged:68/114 verified,46 incomplete. [Evidence](validation/wheel-roll-history.md).

S212: Legacy financial history now localizes labels and missing/conflicting values while retaining exact source strings and selected periods. 10 focused /1936 full tests, actual synthetic history rereads, byte-identical exports and 390px keyboard scrolling passed. The 128-file TSX scan reduced direct Chinese JSX text/attribute candidates from5 to0;34 translated array keys were reviewed. Dynamic sources and real model language behavior remain separate. Statuses unchanged:68/114 verified,46 incomplete. [Evidence](validation/legacy-financial-languages.md).

S211: Polymarket fixed 24h filtered taker shares and matching price windows passed 46 focused /1935 full tests, 19 real public GETs, three-language UI, exports and 390px checks. 56 trades totaled 65459.563001 shares, independently matching one-page and three-page reads; the live UI showed +1.25pp. F64 meets its original acceptance:68/114 verified,46 incomplete. The 0.01-share minimum, ingestion latency and identity conflicts remain explicit. [Evidence](validation/polymarket-trade-window.md).

S210: Kalshi fixed 24h trade windows retain exact quantities and evidence-backed pp changes. 58 focused /1927 full tests, 29 real public GETs, synthetic signed rankings, exports, three languages and 390px checks passed. One public window contained 2466 trades and 83415.26 contracts. F64 remains incomplete for Polymarket volume;67/114 verified,47 incomplete. [Evidence](validation/prediction-statistics-window.md).

S209: Exact returned-book liquidity and requested depth are now visible. 75 focused /1919 full tests and 47 real public GETs, Yes/No navigation, pagination, full exports and 390px checks passed. F28 meets its original acceptance:67/114 verified,47 incomplete. [Evidence](validation/prediction-liquidity.md).

S208: Local simulation UI supports three languages, explicit integer/decimal inputs and cancellation of stale preview responses. 58 focused /1913 full tests and synthetic partial fills, exact cash, remainder cancellation, privacy, restart and 390px checks passed. 66/114 verified,48 incomplete. [Evidence](validation/local-paper-languages.md).

S207: Wheel and portfolio exposure UI support three languages, strict material parsing and readable mobile option tables. 39 focused /1908 full tests and actual synthetic Wheel costs, 10-unit multipliers, 22-group FX exposure pagination and 390px layouts passed. No orders;66/114 verified,48 incomplete. [Evidence](validation/wheel-exposure-languages.md).

S206: Six holdings and contribution UI files support three languages with strict local validation and accurate missing-contract labels. 37 focused /1903 full tests, fixed snapshots, exact imported amounts, duplicate import, restart reread and 390px layouts passed. Original records unchanged;66/114 verified,48 incomplete. [Evidence](validation/holdings-brief-languages.md).

S205: Six order-candidate and allocation/rebalance UI files support three languages, typed local validation and cancelled candidate requests.70 focused /1897 full tests and exact reservation reports, scenario rebalancing, synthetic contract previews, late-result isolation and 390px layouts passed. No orders submitted;66/114 verified,48 incomplete. [Evidence](validation/allocation-orders-languages.md).

S204: Research following, monitoring, rule replay and ranking support three languages. Strict UTF-8 uploads clear stale snapshots.112 focused /1892 full tests and actual monitor lifecycle, exact proportional report, identical share files, ranking pagination/filter state and 390px layout passed. Three browser tasks; no model/provider/order calls.66/114 verified,48 incomplete. [Evidence](validation/strategy-controls-languages.md).

S203: Documents, conversation strategy cards, revisions, 13 templates and record imports support three languages.129 focused /1887 full tests passed. Actual immutable v1/v2 revisions, locale state, exact source downloads, simulation-record deduplication and 390px layout verified. Five tasks, two inactive versions, one file and one simulation record; no model/provider/order calls.66/114 verified,48 incomplete. [Evidence](validation/strategy-library-languages.md).

S202: Research-to-strategy forms, provenance and allocation cards support three languages. 98 focused /1882 full tests passed; actual draft/preview preservation, edit invalidation, source readback, exact cents and 390px layout verified. Six tasks used six synthetic GETs and saved one inactive version; no external model, orders or monitors.66/114 verified,48 incomplete. [Evidence](validation/research-strategy-languages.md).

S201: Research, backtests and legacy stock research no longer force5000 history rows against the default100 cap. Readers honor configured and explicit smaller limits; truncation still blocks backtests.76 focused /1878 full tests and actual-app default-cap history, backtest, exact exports and390px passed. Two tasks, five synthetic FMP GETs; no external/model/orders.66/114 verified,48 incomplete. [Evidence](validation/history-provider-limits.md).

S200: Market overview, opportunity cards and security charts use three languages. 104 focused /1872 full tests passed; exact source strings, 11-rate pagination, research drafts, financial chart state and 390px layout verified. Three tasks made nine synthetic FMP GETs; no model/network/orders. Existing history reads fail because fixed limit5000 exceeds default maxItems100; retained for next repair.66/114 verified,48 incomplete. [Evidence](validation/market-overview-languages.md).

S199: Backtest reports and compound scenarios use three languages. 107 focused /1867 full tests passed; actual-app drafts, independent calculations, all 36 CSV trades, retained pagination and 390px horizontal scrolling verified. Main runtime made three tasks; separate mobile recheck one. No external model/network/orders. F43 remains incomplete elsewhere;66/114 verified,48 incomplete. [Evidence](validation/backtest-compounding-languages.md).

S198: Option queries, supplier metrics, candidate screening, CSP coverage and shared research copy use three languages. 97 focused /1863 full tests and actual-app exact prices/large OI, equal exports and 390px layout passed. Final run made one task and two synthetic GETs; no external model/network/orders. Permission revocation removed results. Restore/logout were not claimed after an intercepted browser click; service stopped and page cleared. Other F43/F15 coverage remains incomplete;66/114 verified,48 incomplete. [Evidence](validation/option-research-languages.md).

S197: Shared result cards, diagnostics, charts, export feedback and history use three languages. 64 focused /1859 full tests and actual-app saved history, range/draft preservation, equal exports and 390px layout passed. One synthetic runner invoked six actual deterministic tasks; no reruns, provider calls or orders. Other F43/E06 coverage remains incomplete;66/114 verified,48 incomplete. [Evidence](validation/shared-results-languages.md).

S196: Cancel-and-replace copy is available in three languages with explicit whole-unit target input. 71 focused /1855 full tests and actual-app multilingual drafts, wheel stability, local plan/draft and mobile checks passed. One synthetic final cancellation produced quantity3 from total4 minus filled1; no gateway calls or approvals. Other F35/F43 coverage remains incomplete;66/114 verified,48 incomplete. [Evidence](validation/replacement-languages.md).

S195: Seven reconciliation, cash-evidence and execution-decision components now use Simplified Chinese, Traditional Chinese and English. Structured CSV errors retain row identity. 79 focused /1852 full tests and actual-app multilingual drafts, identical exports, precise cash arithmetic, review, revocation and mobile checks passed. Other F43/W07 coverage remains incomplete;66/114 verified,48 incomplete. [Evidence](validation/reconciliation-languages.md).

S194: Shared GET reads have a 30-second deadline covering headers and JSON bodies, explicit cancellation and late authorization isolation. 74 focused /1848 full tests and actual-app timeout/manual recovery/mobile checks passed. Writes and SSE keep their separate semantics. Other contracts and external validation remain incomplete;66/114 verified,48 incomplete. [Evidence](validation/shared-read-deadline.md).

S193: Desktop baseline and poll reads stop after a 30-second deadline, with no automatic retry and with late results isolated. 38 focused /1840 full tests passed. A synthetic controller fixture timed out after 30004ms; the actual app verified three local notices. OS/remote delivery and other E06 contracts remain unverified;66/114 verified,48 incomplete. [Evidence](validation/notification-read-timeout.md).

S192: Ten task forms and typed local errors use the 1606-entry language dictionary. Raw parameters, precision, time zones and permissions stay unchanged. 55 focused /1836 full tests passed, plus 30 localized browser forms, six draft comparisons and two deterministic tasks. Other F43 results/details and real model compliance remain unverified;66/114 verified,48 incomplete. [Evidence](validation/language-task-forms.md).

S191: Conditional/OCO scenarios, prediction alerts and monitoring settings use the 1437-entry three-language dictionary. Original values and permissions are preserved. Explicit decimal text fields prevent wheel stepping of prediction thresholds. 57 focused /1833 full tests and synthetic browser checks passed. F43 remains incomplete;66/114 verified,48 incomplete. [Evidence](validation/language-condition-alert.md).

S190: The local conditional workspace supports explicitly configured single/OCO scenario rules and manual quote evaluation. Four human routes validate projections before commit and expose no confirmation token. 38 focused /1830 full tests and synthetic UI/restart/mobile checks passed. Broker-native conditions/OCO/multileg remain blocked; F34 is incomplete. 66/114 verified,48 incomplete. [Evidence](validation/conditional-workspace.md).

S189: Seven earnings-calendar and prediction research components now use the 1264-entry Chinese, English and Traditional Chinese dictionary. Exact values, source text, dates and local error boundaries are preserved. 49 focused /1824 full tests and synthetic browser locale/export/mobile checks passed. F43 remains incomplete; 66/114 verified and48 incomplete. [Evidence](validation/language-research.md).

S188: Earnings calendars now have explicit date, symbol, display-zone and source-page queries, refresh, retained same-day revisions, and distinct unavailable/empty/no-match states. 69 focused /1821 full tests and synthetic FMP protocol browser checks passed. Real subscription, event timezone and complete coverage remain unverified; 66/114 verified and48 incomplete. [Evidence](validation/earnings-calendar.md).

S187: Prediction books preserve bounded decimal precision, missing optional history stays valid JSON, and Kalshi outcomes retain explicit Yes/No direction. 58 focused and1814 full tests passed with real public GET/browser checks. F26 is verified against its original acceptance; 66/114 verified and48 incomplete. Liquidity/time semantics and model analysis remain separate gaps. [Evidence](validation/prediction-depth-precision.md).

S186: Cross-strategy plans can account for explicitly confirmed USD stock limit-order reservations. Cash is reserved once, pending buys cannot cover sell commitments, and encumbered symbols cannot create new adjustments. 37 focused /1805 full tests passed; browser restart retained the report and created only one unapproved draft. Real broker funding and other obligations remain unverified. [Evidence](validation/allocation-order-reservations.md).

S185: Portfolio consolidation validates every consumed snapshot row, monetary field, currency and explicit source timezone. Malformed rows block the result; unknown cash currencies suppress totals even for empty positions. 41 focused /1798 full checks and synthetic browser scenarios passed; real broker, FX and full equity semantics remain incomplete. [Evidence](validation/portfolio-snapshot-boundary.md).

S184: Roll tracking and fixed execution cash views now support three UI languages (1114 entries), retaining raw provenance, exact values, confirmation state and original error traces. 33 focused /1793 full tests passed; a mobile notification wrapping fix was subsequently built, tested with 33 focused checks and verified in the browser. Other language coverage remains incomplete. [Evidence](validation/language-rolls.md).

S183: Roll tracking compares fixed execution evidence with each leg, explicit price/commission units, stable execution IDs and observed quantities. 33 focused /1790 full tests and synthetic browser checks passed. Final settlement, cross-snapshot evidence and resource/ledger closing remain unverified. [Evidence](validation/wheel-roll-execution-cash.md).

S182: Multi-security financial comparison now includes 20 reported financial, valuation, liquidity and leverage metrics with explicit period/currency groups, revision conflicts and provenance. 74 focused /1783 full tests and synthetic FMP browser checks passed. Actual feeds and complete research remain unverified. [Evidence](validation/financial-comparison.md).

S181: Ledger attribution now validates stored/query identities and shares strict response contracts across application, Hono and React. Refresh clears old forms and ignores superseded responses. 52 focused /1774 full tests and synthetic browser checks passed; E03/E06 remain in progress. [Evidence](validation/ledger-binding-boundary.md).

S180: Account attribution, opening coverage and actual delivery controls now use the shared three-language dictionary (965 messages). 43 focused /1768 full tests and synthetic browser checks passed; financial values, source text and explicit human consent remain unchanged. F43 is still in progress. [Evidence](validation/language-ledger-workflows.md).

S179: Broker support and ledger correction/reversal controls now use the shared three-language dictionary (866 messages). 35 focused /1766 full tests and synthetic browser checks passed; financial values, source text and explicit human consent remain unchanged. F43 is still in progress. [Evidence](validation/language-ledger.md).

S178：最新人工账本更正的专用撤销预览/确认，原事件与完整状态/版本核对、事务及不可变投影；90专项/1763全量和合成UI通过。W07真实事件/完整资金闭环继续，65/114完整、49未完整。 [Evidence](validation/ledger-correction-reversal.md).

S177：Webull固定签名GET只读、精确金额与生产/沙箱身份、三券商路由/共同门控/能力说明；76专项/1755全量及合成HTTP浏览器通过。F56仍进行中，RockFlow和真实地区/权限/连接未验收；65/114完整、49未完整。 [Evidence](validation/webull-read.md).

S176：moomoo固定REST只读/精确账户身份、跨券商白名单路由与共同断开门控、四券商能力说明；68专项/1742全量及合成HTTP浏览器通过。F56由TODO进入IN_PROGRESS；真实连接/地区权限、RockFlow/Webull适配仍待，65/114完整、49未完整。 [Evidence](validation/moomoo-read.md).

S175：明确输入的底层身份/ETF一层权重与时点FX、精确重复敞口和缺项；46专项/1729全量及合成浏览器通过。自动可信来源、完整风险与账户绑定再平衡继续，F12保持IN_PROGRESS。 [Evidence](validation/portfolio-exposure.md).

S174：期权有界分页、明确期限/数量/流动性门槛、身份/有效时点与精确排序；56专项/1718全量及合成浏览器通过。完整来源覆盖/真实订阅和外部验收继续，F14保持IN_PROGRESS。 [Evidence](validation/option-candidate-screening.md).

S173：人工PAPER双腿关联、独立数量观测、预计费用、源hash/版本与重新核对；51专项/1709全量和合成UI/重启通过。实际成交费用/现金/义务/账本闭环与外部联调继续，W08保持IN_PROGRESS。 [Evidence](validation/wheel-roll-tracking.md).

Fixed holdings reports accept separate human-imported net PnL materials with immutable provenance, exact per-currency residuals and explicit unknowns. 29 focused /1702 full tests and synthetic UI/restart passed; automatic broker daily attribution and external acceptance remain incomplete. [Evidence](validation/holdings-contributions.md).

Polymarket outcome-verified historical prices now retain fixed 24h request windows and actual observation times/precision. 50 focused /1694 full tests, public GETs and isolated UI replay passed. Gamma volume units/windows and Kalshi exact windows remain incomplete. [Evidence](validation/prediction-price-windows.md).

PAPER cancel-and-replace binds a new draft to final cancelled fills and immutable source identity; both cancellation and submission retain separate human approval. 74 focused /1684 full tests and synthetic UI passed. F35 is in progress; native amendments, FX, funding and real broker acceptance remain incomplete. [Evidence](validation/paper-order-replacement.md).

Wheel review now rejects inconsistent filled/remaining quantities, fractional option contracts and incomplete terminal snapshots without rewriting observations. 46 focused /1674 full tests and synthetic read-only UI passed. Full broker resource lifecycle remains incomplete; 65/114 verified, 49 incomplete. [Evidence](validation/wheel-observation-quantities.md).

Fixed strategy records now separate backtests, user-imported simulation and user-imported actual history. Exact-cent validation, immutable source identity and explicit cash-flow gaps passed 16 focused /1668 full tests plus synthetic UI checks. F61 remains in progress; 65/114 verified, 49 incomplete. [Record contract](strategy-records.md).

A07 diagnostic, ownership and trust-boundary clauses are verified; 68 focused /1660 full tests and synthetic failure/replay UI passed. Remaining requirements retain their own incomplete states. [Clause evidence](validation/diagnostic-contract-review.md).

The current request/run/account/error/transaction contracts and code owners are centralized in [diagnostic-contracts.md](diagnostic-contracts.md), with a [trust-boundary map](diagnostic-boundaries.mmd). Named source checkpoints below retain historical test and migration context; the current matrix controls status.

Committed lifecycle events now update the research status label during streaming. A display-only projection respects event cursors and authoritative HTTP metadata; revisions, leases and action inputs remain unchanged.

The product has three primary views: conversation, holdings brief and inbox. React talks to explicit Hono routes. Conversations use the original Pi SDK, and all model entry adapters share ten trading task tools. The tools compose narrow application services and deterministic domains. Human order confirmation has its own authenticated UI and application boundary.

W05 cost/cash clauses were verified independently of W07 external reconciliation in S153; subsequent implementation changes are documented below. [S153 clause audit](validation/wheel-delivery-acceptance.md).

## Explicit confirmed ledger cash

New cash writes and assignments require explicit buyback/option fee/stock fee amounts; missing values no longer become zero. Existing records remain unchanged. W01 personal-cost clauses are verified separately from W07 real broker reconciliation. [S159 evidence](validation/explicit-ledger-cash.md).

## Human execution resolution

Dedicated human routes call a narrow resolution service. A single transaction validates the session-bound preview and report/observation/decision versions, appends the immutable event, updates the CAS head and consumes the preview. New reports project explicitly selected facts through existing comparison; sources, old reports, ledger and orders are unchanged. New evidence invalidates selection; revocation restores conflict exclusion. [S158 evidence](validation/execution-resolutions.md).

## Localized order review

Order review/edit/resource and Wheel forms use the764-entry language dictionary. Typed local input errors translate during rendering; raw server/source values remain unchanged. Independent human consent and exact amounts are preserved. [S157 evidence](validation/language-orders.md).

## Localized notification workflows

Notification UI and keyed feedback use the current language; original text/UTC/operation codes remain raw. The desktop adapter reads the latest generic translation without resetting consent or delivery state. Dictionary588 entries; actual device/remote delivery remains unverified. [S156 evidence](validation/language-notifications.md).

## Local working-order resources

A strict human-only versioned read projects local CC/CSP/stock-sale resource demands. Explicit links point to existing human-reviewed rows, aggregate quantities once, and are revalidated inside approval consumption alongside account fingerprints. Partial/terminal observations require a fresh base; unresolved cash spends block CSP. These local checks do not replace complete broker reconciliation. [S155 validation](validation/wheel-order-resource-links.md).

## Localized research helpers

The typed dictionary has521 messages with single-pass named values. Voice local-error allowlists preserve raw transcripts; localized presets append reviewed drafts without sending. Memory and local sharing reuse existing scoped/versioned services. [S154 validation](validation/language-research-helpers.md).

## Localized settings and conversation actions

The static dictionary now covers399 entries across primary containers plus13 settings/conversation components. Component-level hooks supply display copy while event handlers retain request enums and raw fields. Source constraints, JSON/JSONL and history remain unchanged. Existing narrow API and human authorization boundaries are reused. [S152 evidence](validation/language-workflows.md).

## Locale and response metadata

React uses an explicit typed static dictionary under a language context. Versioned server display preferences drive the selected locale without remounting tasks. ChatTurn snapshots the validated language, records it and supplies narrow runner metadata; official Pi receives fixed policy text while original input, history and scopes remain intact. No dynamic financial/source content is translated. [S151 evidence](validation/language-preferences.md).

## Reviewed stock delivery

Human-only delivery routes check an explicit USD ledger binding under its database lock. The ledger digest binds original bytes/source/revision, binding revision and reviewed inputs; its own transaction atomically changes positions/trades/history/outbox. Integer-microshare quantities and cent cash impacts preserve Wheel cost rules. Strict delivery events project once with ledger+broker scopes, including restart replay. React compares before/after values and requires actual completion confirmation; no broker balance or order is changed. [S150 evidence](validation/wheel-reviewed-delivery.md).

## Persistent IBKR read connection policy

Human-only Hono routes use a narrow connection service. TradingHost wraps the shared read port with a persisted revision gate; new broker reads and stale responses are rejected after disconnect, including cross-process changes. Explicit account probes recheck version/configuration and audit atomically. Market reads and human-confirmed PAPER execution retain independent ports. React shows configured scope and historical checks without claiming Gateway logout. [S149 evidence](validation/broker-read-connection.md).

## Selected personal fields lifecycle

Human-only Hono routes compose a narrow personal-data service and SQLite adapter. Export/clear previews bind versions, content fingerprints, action and expiry; rechecks and one-time consumption are transactional. Known profile/display/memory fields are selected explicitly, with independent memory permission. Ledger/trading/audit and other data remain outside the clear port. React refreshes affected settings after success. [S148 validation](validation/personal-data-management.md).

## Exact ledger cash and versioned account cost

Strict decimal input and v2 integer-cent import feed BigInt aggregate accounting. The application transaction validates output precision before state/history/outbox writes. Existing numeric DTOs require exact decimal cent round trips; unsafe legacy records are preserved and reported. Account binding remains explicit and invalidates on ledger revision changes. [S147 evidence](validation/wheel-cost-precision.md).

## Local account changes and already-deducted CSP cash reserves

Order review binds the version of other submitted records in the same account. Approval consumption compares that version in the existing synchronous SQLite transaction; changes reject the stale card without another gateway write. Record revisions prevent ABA reuse. Legacy receipts and partial/cancelled observations stay relevant; unrelated accounts and unsubmitted drafts do not. The UI discloses the local scope and requires refresh/review after failure.

AVAILABLE cash uses an explicit settled-only confirmation and a per-existing-Put reserve list. Verified same-currency credit cannot exceed that obligation; duplicates are idempotent and conflicts are rejected. Gross requirement remains unchanged, and a separate requirement against the supplied available cash subtracts only already-deducted collateral. Fees and buffer count once. The pure domain takes explicit input; strict contracts and shared UI parsers preserve exact values. Existing CC deliverables must also be verified before displaying known share coverage.

These checks are not a broker reservation/settlement ledger. Full W03/W04/W08/F70 remain incomplete. [S146 behavior evidence](validation/wheel-resource-confirmation.md).

## Account selection and confirmation revocation

Each authenticated browser owns a HumanAccountSelection service: account identity, monotonically increasing revision, and cancellation signal. Selection validates the authorized catalogue before a compare-and-swap update. Hono binds every confirmation challenge to this revision and account, checks the binding after review and before consuming approval, and propagates cancellation to in-flight review/submission. Already sent requests are never reported as undone.

React obtains authoritative selection before displaying account work, resets local grants when it changes, and filters inbox orders. Cross-tab broadcasts carry only a refresh hint; clients re-read server state. Focus, visibility and reconnect also reconcile selection. Unknown account environment remains unknown.

T05 application confirmation behavior is verified with synthetic gateways; T06 broader native network configurations, F57 external account environments and F32/G05 real integrations remain incomplete. [Validation](validation/account-selection-isolation.md).

## Chat request correlation through Pi and durable jobs

Synchronous Hono chat passes trusted request correlation via the observer. Queued chat uses the persisted original job correlation. ChatTurn, host tool binding and the ten tasks share traceId; runId, turnId and each taskId retain distinct roles. Native events carry the same correlation. Retries/reconnect/recovery only read the existing records.

Metadata reveals original request IDs only to the owning browser with the original scopes. Current/history routes validate optional scopes; legacy or withheld correlation is explicit. React clears outdated diagnostics when scope changes. Native SDK session tests use fixed local model transport, never external credentials.

Background/native/admin paths are now covered by the [current diagnostic contracts](diagnostic-contracts.md). [Validation](validation/chat-diagnostics.md).

## Task diagnostics and account environment evidence

HTTP assigns traceId and validates its return; the task runtime assigns taskId before service calls. Internal provider context, the result, and start/end audit share those identifiers. Input hashes replace raw arguments. Account references require scope; environment remains UNKNOWN until matching snapshot metadata is available, and synthetic evidence stays SYNTHETIC. Metadata never grants execution. Legacy records and bounded model presentations explicitly disclose missing diagnostics. Hidden task cards omit them.

| Owner | Boundary and retained facts |
| --- | --- |
| API task routes | Trusted server trace; strict input/result; reject mismatched result trace |
| Application task wrapper/account reader | Pre-execution identity; permission and account identity checks; environment provenance |
| Infrastructure task runtime | Separate invocation/task IDs; start/end audit; no raw secrets or report content |
| Agent runtime | Bounded model projection with explicit account omissions; full details remain intact |
| React task cards | Private expandable diagnostics and exact export; existing withdrawal/unmount cleanup |

Chat/background/native/admin paths preserve their distinct run IDs and parent correlation; see the [complete contract map](diagnostic-contracts.md). Provider context is internal metadata, not remote tracing or authentication. [Validation](validation/task-diagnostics.md).

## Synchronous transactions and ledger evidence

Record, ledger and business-event repositories share synchronous callback/result guards. Async and generator callbacks are refused before invocation; promise protocols trigger rollback. Event savepoints retain their enclosing transaction, while record and ledger repositories reject nested BEGIN.

Ledger commit requires an active application transaction and consistent prior/current state, revision, source event identity, action and hashes. Ledger history/outbox remain atomic; cross-database projections remain replayable and idempotent, not globally atomic. Broker I/O follows durable approval consumption outside SQLite transactions. [Validation](validation/synchronous-transactions.md).

## Wheel evidence age and decision trace

Wheel uses explicit source time and maximum age, with the evaluation clock supplied by the application. Unknown time, policy or fees never become zero or fresh by default. Account tasks bind source time to the selected snapshot. Both CC and CSP require explicit fees; confirmed ledger costs remain unchanged.

The human approval reservation transaction re-evaluates Wheel immediately before broker writes, including warning agreement. Evidence expiring after review blocks submission even while the challenge remains valid. React shows simultaneous failures and unknowns, exact scenario inputs, age evidence and the no-action alternative. [Validation](validation/wheel-evidence-policy.md).

## Integration capability contracts

Six separately identified adapter scopes describe read-only market/event data, accounts, prediction platforms and the independent IBKR PAPER gateway. Strict capability contracts separate configuration from connectivity: every connection remains unverified here. The personal settings endpoint exposes only a credential-free projection, with no network probe or permission change. Synthetic mode lists only explicit fixture operations.

PAPER supports existing preview/query and individually confirmed submit/cancel/reply paths. Broker-order modification, FX, fund transfer, OCO and multi-leg execution remain unsupported. Existing leased research/monitor/alert workers retain deduplication, bounded backoff, pause/resume, cancellation and restart recovery; no worker port gains human confirmation. [Validation](validation/integration-capabilities.md).

## Prediction result context and followup

A context provider keyed by chat, account and scopes connects each prediction outcome to a focused detail panel. The immutable reference carries platform, market ID, title, outcome index/label and a validated source link. The view filters only fetched records and explicitly discloses that limit. Followup is appended to an editable chat draft; a separate user action sends it. No betting or order port is introduced.

The existing `research_prediction` input accepts an optional outcome label alongside its index. Application orchestration validates the exact event and outcome before a depth read, then validates returned depth again; changed labels, reordered results and mismatched identities remain unavailable. Close, context changes and scope revocation abort pending work. The ten trading tasks and native runtime capabilities remain intact. [Validation](validation/prediction-research-context.md).

## Draft differences and contract revalidation

The inbox editor first displays an exact field difference and only then saves the proposed patch. Input changes invalidate that local review. Clearing a field sends an explicit deletion. A readonly Hono edit-preview route invokes the same pure `mergeOrderFields` function as application save; the browser depends only on contracts: changed security identity cannot silently inherit the displayed old contract ID or multiplier. Broker preview still verifies any newly specified contract.

The server persists the latest `lastEdit` (prior revision/time/before/after) with the order and existing event transaction. Zod plus revision/field consistency checks reject malformed stored differences. Each edit resets preview, approval and receipt; the UI cannot supply `lastEdit`. This is the latest field difference, not a new complete historical-version store. Async review responses stay bound to the displayed order version. [Validation](validation/order-draft-differences.md).

## Explicit task views and security charts

`TaskCard` selects named components for research citations, strategy clarification, deterministic Greeks, Wheel constraints, backtests and unsubmitted order drafts. `SecurityCard` provides explicit views for the returned price, financial and news data; a single category stays directly visible. Shared source/raw-table components retain provenance and safe links.

`SeriesChart` owns metric, applied date range and paging state. Its native modal uses the same selection and restores focus and scrolling on close or permission-driven unmount. Chart, table and CSV consume the same filtered rows. Financial projection keeps duplicate period values unresolved with disclosure metadata; complete original records remain available separately. Backtests expose original equity and cash without inferred balances. This UI does not write orders or extend authorization. [Behavior and browser validation](validation/security-task-charts.md).

## Cross-snapshot execution observations

An optional human declaration identifies the provider, environment and source namespace. The stable observation key also binds the account, original execution ID and stored source provenance. This declaration never establishes broker verification or execution permission. Missing identity remains unresolved. Exact facts and every snapshot-row reference are retained; conflicting variants are excluded from order-fill aggregation.

A pure domain merge and narrow application use case write observations, a fixed report and a scoped conflict notice in one synchronous business-store transaction. No network call or ledger posting is inside this path. Repeats of the same snapshot are idempotent; changed registry versions invalidate review of prior reports without rewriting those reports. UI permission is separate and tied to the current client. [Validation and remaining gaps](validation/execution-observations.md).

## Human ledger corrections

The holdings ledger workspace supports explicit corrections to existing personal USD positions and option cash-flow records. A pure domain function changes only allowed fields and preserves identities, assignment facts and unknown metadata. Typed context/preview/save routes require a human session, Origin, CSRF and separate ledger permission; neither models nor jobs receive the correction port.

Preview digests bind the ledger source, revision, full prior state, exact requested changes, reason and source reference. Save recalculates inside the existing ledger transaction; state, immutable history and an optional correction audit payload commit together. Event projection retains ledger scope and idempotency. Existing undo restores prior state while preserving audit events. A user-provided source reference is a declaration, not broker verification. [Validation and remaining gaps](validation/ledger-corrections.md).

## Explicit return contracts and readable sources

Named TypeScript functions and methods declare their results. Domain reports, SDK sessions, scoped adapters and host assembly use named interfaces or existing schema/port projections. Business services still receive narrow dependencies. Contextually typed callbacks retain inference. ESLint rejects multiple statements on one line, comma expressions and combined variable declarations, including JavaScript compatibility modules, scripts and tests; Prettier remains mandatory.

This change does not alter runtime routing, business calculations or permission boundaries. A normalized emitted-AST comparison and the full local suite cover the refactor; build and startup tests run sequentially. [Scope and evidence](validation/readable-types.md).

## Declared cash-flow reconciliation

An optional cash-evidence block extends the existing human reconciliation route, narrow application service, pure domain arithmetic and fixed report repository. Currency-specific opening cash plus separately booked net movements are compared with an explicit snapshot cash balance. Arithmetic uses 1e-8 fixed-point integers, exact duplicate IDs count once, and conflicts preserve every observation. Unknown times, ambiguous balances or currency/account mismatches remain unresolved. No ledger posting or order execution port is involved.

React accepts one currency per report with bounded user-selected UTF-8 CSV input, preserves latest fields during delayed reads and clears private state when context or permission changes. Declared matches never imply verified complete broker history. Old reports remain readable and JSON exports include the evidence. [Validation](validation/cash-reconciliation.md).

## Human opening-coverage editor

The Wheel ledger offers an explicit inclusive cutoff/source preview and human save through two narrow authenticated Hono routes. The application validates exact revision and preview digest and commits only coverage metadata through the existing ledger transaction/history/outbox. Amounts, shares, trades, proposals and historical metadata stay intact. Older savePosition forms and the new editor refuse a shorter declared cutoff; whole-state audited undo remains available.

React invalidates previews on input changes and removes private editor content when values are hidden. Cancellation prevents late results from restoring it. No model or broker execution capability is added. This declaration does not establish complete broker cash-flow history. [Validation](validation/ledger-opening-editor.md).

## Stock and news event alerts

The existing read-only AlertService now validates explicit stock symbol, currency and quote timestamps and supports a fixed market.news source. News notifications count unseen matching titles within an explicit zoned start and rolling window, only on the returned page. Retrieval freshness and publication time are separate; unknown raw publication timezones fail closed. URL deduplication and notifications commit atomically and persist across restarts, with a bounded capacity that never silently evicts history.

The inbox provides explicit stock/news forms, status and source times, safe article references, privacy hiding and cancellable requests. Legacy and prediction alerts remain available. No model tools, order ports or execution permissions are added. Real-provider timestamp semantics and full event coverage remain unverified. [Validation](validation/market-event-alerts.md).

## Task report export and file verification

All ten task result cards offer JSON, CSV and Markdown exports through a shared file contract codec. A bounded JSON-tree check and the existing TaskResult schema reject executable properties, cycles, nonfinite values, unknown-field loss and excessive size/depth. Each artifact is decoded and compared before download. Original numbers, amount strings, units, source times, missing data and delivery omissions remain intact. CSV stores named fields as JSON values; Markdown uses a safe code fence.

React can also read a human-selected UTF-8 artifact and report equality, mismatch or invalid content without importing or executing it. Hidden values disable exports; scope/context changes discard late file reads. Downloads contain the current authorized private result and do not publish it or grant native file/Shell permissions. Existing chat/JSONL/backtest/attachment exports remain available. [Validation](validation/task-report-export.md).

## Private research sharing and proportional tracking

ResearchFollow uses explicit Hono routes, a narrow application service, the exact-money allocation domain and a private repository adapter. The existing strategy-version and portfolio libraries supply fixed source references. A whitelist projection creates a non-executable share document, with separate preview and explicit file-export consent; no account, private notes, absolute capital, internal IDs or public publishing are included. Partial rules stay partial.

Proportional research requires an explicit USD long-stock snapshot, exact basis-point weights, capital, fees, reserve and freshness. Current cash funds buys; estimated sale proceeds cannot. Non-target holdings have a zero target and the UI states this. A report persists source version/hash, configuration, targets, adjustments and scopes. Changed sources, expired data and revoked scopes reject handoff. A deduplicated handoff creates only an incomplete allowlisted PAPER draft; contract, fresh preview and individual Human in the loop confirmation remain necessary.

Contracts: ResearchSourceRef, ResearchSharePreview, ResearchFollowPreviewInput and ResearchFollowReport. All four POST routes (`/api/research-share/preview`, `/api/research-follow/preview`, `/api/research-follow/query`, `/api/research-follow/draft`) require the authenticated human session, Origin/CSRF and strict zod inputs/outputs. Portfolio/compute/trade and inherited source scopes are separate; no model submission tool is added. [Validation](validation/research-follow.md).

## Strategy time policy and monitoring

A fixed strategy version records daily or explicit weekly close signals, XNYS/XNAS, New York or UTC data labels, and next-session open or close entry simulation. Exchange-local dates remain authoritative; a closed weekly weekday is skipped. Exact 09:30 opens, DST and supplied half-day closes are preserved. Daily risk exits retain their previous next-open priority. Close entries cannot trigger an earlier intraday stop.

Human monitor configuration adds an explicit post-close delay alongside polling. Waiting survives restarts and cannot redate or duplicate signals. The UI renders the saved policy, passes cancellation through monitor operations and keeps numeric table cells readable on narrow screens. Background capabilities remain read/evaluate/notify/draft only, and broker submission still requires the human interface. [Validation](validation/strategy-time-policy.md).

## Reconciliation inbox and human review

The inbox now exposes a scoped reconciliation workspace backed by the existing narrow service. Explicit Hono routes query fixed reports, create reports from human-reviewed account/contract mappings and record review notes. Account identity, source versions, consent, scopes and CSRF are checked; the API has no ledger-posting or order-submission capability.

Report detail separates position differences, visible executions and order-fill summaries, with source timing, stale versions, unresolved fields, pagination and JSON export. A review preserves discrepancies. Source changes reject old reviews; revocation and close remove private state and fence late results. Report and review form keys are distinct so changing versions replaces old DOM. [Validation](validation/reconciliation-workspace.md).

## Wheel holdings and fixed-snapshot research

The existing prepare_portfolio_brief task supports optional includeWheel under independent ledger scope. A pure fixed-point projection joins only human-confirmed account ownership, keeps personal N/P/Q/C separate from broker cost and leaves coverage unknown when short-option deliverables, reservations, ownership or quantities are incomplete. Expiration dates are observations, not assignment events. Current ledger revision and snapshot timing remain distinct.

React holdings display stock coverage, nominal put obligations and short contracts. CC/CSP links fix account, symbol and snapshot, require separate computation/market consent and never fill trading parameters or submit an order. Revocation and context changes abort waiting; hidden amounts remove the research panel and disable exports. [Validation](validation/wheel-holdings-brief.md).

## Read-only market overview and provenance

The existing research_market task accepts a bounded overview request: NASDAQ/NYSE, one to four distinct index symbols and an optional Treasury date range of at most 90 calendar dates. A narrow FMP adapter composes fixed GET paths, isolates per-component failures, validates identities/dates/numbers and checks the response scope against the request. It adds no model tool, execution capability or configurable network host.

The React overview starts collapsed and refreshes only on explicit action with market scope. Changed inputs, close, context change or permission revocation cancel waiting and clear results. Data timestamps, receipt times and declared delay are separate. Missing delay never means real time; date-only Treasury observations do not acquire a fabricated timestamp or verified percentage unit. Raw yields are display-only until units are verified. F63 is IMPLEMENTED, pending real provider/subscription/unit acceptance. [Validation](validation/market-overview.md).

## Immutable strategy revision and rule backtests

The strategy library supports active/archived/all filtering, with scope filtering before pagination. Typed revision forms populate exact saved values, preview field differences and invalidate that preview on edits. Saving calls the existing design_strategy task with the fixed version and expectedVersion, preserving old orders, fills, backtests and monitors. Archiving requires UI confirmation and leaves history readable.

Rule backtests use the existing backtest_strategy task with an exact version, explicitly supplied dates/capital/costs/annualization/benchmark and validated calendar/OHLC/event JSON. Missing warmup or unsupported assumptions are rejected. Curves, simulated fills and assumptions remain tied to an immutable saved run. Research inputs are user declarations, not authenticated market data. Rule curves use value while portfolio curves use equity; neither maps missing observations to zero. Historical task cards identify their version and save-time state; current monitoring is read separately. [Validation](validation/strategy-revision-backtest.md).

## Mobile presentation and explicit voice controls

Voice input is permission-gated and produces reviewable text before an explicit append to the draft; it never sends or approves. Selected-message reading has separate consent. Lifecycle cleanup cancels capture/playback on context changes, hiding and unmount. A 60-second/20,000-character recognition limit and late-result fencing remain explicit.

Settings can enable or remove this application's PWA registration/cache. A separately bundled classic worker fetches only whitelisted static assets using the existing same-origin session. API/auth/query-bearing/cross-origin/write requests bypass caching. No authentication boundary is relaxed and no offline operation queue exists. The original S111 snapshot is preserved; this merged implementation fixes its authenticated-asset installation gap. F46 remains IMPLEMENTED pending real device, microphone and system-speech acceptance. [Validation](validation/mobile-voice.md).

## Durable display checkpoints after event loss

Each observed event, job revision and bounded display checkpoint commit atomically. Reads verify session ownership and original scopes, compare retained event counts, and send an explicit `chat.turn.checkpoint` projection after loss. The client validates identity/order/scopes/cursor before replacing its view, then continues after that cursor. This is display recovery only: no model/tool replay, approval, order execution or automatic event deletion. Old records without completeness evidence and projections exceeding limits remain visibly partial. Native JSONL and financial audits are not replaced. [Validation](validation/chat-checkpoints.md). E06 remains incomplete for other external contracts.

## Market opportunity cards and provenance

The conversation entry now reads news and active/gainer/loser views through the existing `research_market` task, only after explicit action and market scope. Source identity, publisher, symbol, publication/data/receipt times and unavailable data remain visible. Publication age is not feed latency. Untrusted text stays quoted and unsafe URLs are rejected. Research continuation appends an editable prompt; strategy continuation reuses the explicit hypothesis/condition preview-and-save workflow and records the current chat when present. Scope withdrawal, cancellation and navigation discard pending responses. No new model tool or trading authority is introduced.

F02 is IMPLEMENTED with local automated and synthetic browser coverage; actual provider integration remains unverified. [Validation](validation/opportunity-cards.md).

## Cross-strategy funding and review plans

The holdings view now includes a human-configured allocation workflow. An account has one versioned plan, immutable strategy-version references, integer basis-point weights, exact-cent capital/reserve/fees, an explicit NAV pause floor and optional daily IANA schedule. Symbols shared by strategies are consolidated once. Existing cash alone funds proposed buys; hypothetical sales never fund them. Configuration changes pause and invalidate prior inputs/reports. Source/time/whole-account declarations are required; stale, unsupported or unauthorized inputs block the report.

Synchronous calculation, next occurrence, immutable report, notification and audit share one SQLite transaction; concurrent workers deduplicate without external I/O inside the transaction. Restart coalesces missed occurrences. Background processing has no order approval/submission port. A person can transfer a single reviewed line to an unapproved draft; snapshot/account/symbol lineage deduplicates repeat transfers. Contracts and fresh broker preview remain required before the separate Human in the loop workflow.

This first workflow handles user-confirmed USD long-only whole-share snapshots without other obligations. It is an overlay, not a rewrite of saved strategy rules, broker buying power, or a global strategy/working-order stop. Complete mixed-asset funding and broker obligations remain unfinished under F66/F68. F55's associated conversation cards have now passed actual browser interactions, including scope withdrawal, exact details and durable local-monitor states. [Validation](validation/strategy-allocation.md).

## Native sibling data and MCP isolation review

The Web runtime keeps sessions/resources under the application home; the isolated official CLI defaults to `home-pi` beside it. Backups now include that existing sibling as `native-cli`, preserving raw JSONL/settings/auth; explicit covering roots are not duplicated and symbolic/overlapping roots fail closed. This corrects the incomplete default-directory inventory in S117. Custom native roots still require explicit selection. Restore publishes new roots without starting the application or activating credentials.

A real official CLI/stdio MCP/codemode test verifies private-file read/write denial, missing inherited broker secret, zero requests to a synthetic loopback confirmation server and rejection of a nonexistent confirmation tool. Its network grant is empty; broader explicit-network configurations remain unverified. No native ability was removed. [Verification and scope](validation/native-data-isolation.md).

## Account allocation and offline data maintenance

`GET/PUT /api/execution-budgets` is an authenticated human configuration capability. The strict policy holds account identity, USD cash allocation in integer cents, per-symbol share allocation, explicit per-order fee reserve, order-count window, pause state and optimistic revision. Review binds the policy revision; final reserve rereads all committed account orders inside the same transaction as approval consumption and order events. CC/stock sales share the share pool, CSP reserves assignment principal, and incoming premiums are not credited. Partial/filled/unknown orders retain cumulative allocation; legacy missing commitments fail closed. These limits are optional allocations, not broker buying power, margin, marked-to-market loss limits or complete F70 risk management.

The offline archive CLI snapshots complete selected roots, validates raw hashes and all SQLite tables/primary keys/content/schema versions, and restores into a new directory without starting the application. Runtime/maintenance markers coordinate current application processes; old clients must be stopped explicitly. Legacy migration now creates a full backup first and compares semantic evidence before publication. Configuration/native history remains preserved without activating old permissions. [Data maintenance commands and limits](data-maintenance.md); [verification](validation/account-budget-data-maintenance.md).

## Daily briefing schedule and report access

Holdings jobs accept an explicit daily local time and IANA time zone. Calendar calculation skips nonexistent minutes and selects the first repeated minute. Restart coalesces missed deliveries; manual generation keeps the scheduled occurrence. Interval jobs remain compatible. The account grant is rechecked after asynchronous reads/research and before the atomic snapshot/report/job/notification commit. Historical reports now require a currently allowed, unambiguous account identity; unknown legacy identity is preserved but not released.

`POST /api/positions/reports/:id/read` requires browser identity, CSRF, selected account and private scopes. Inbox monitoring offers explicit report reading with source/clock/snapshot evidence and sourced research. Daily return attribution is still unavailable because the normalized snapshot lacks reliable per-position daily PnL and its period. F11 remains IN_PROGRESS; no browser, provider or broker acceptance is implied. [Validation and limits](validation/daily-brief-scheduling.md).

## Conversation strategies and runtime boundaries

A strategy version now records optional `originChatId` from the invocation context. `POST /api/chats/:id/strategies/query` requires browser identity, CSRF and explicit scopes, filters before pagination, and returns current/linked immutable versions plus separately permission-filtered monitor records. The React conversation panel opens exact versions, distinguishes saved/needs-input/monitor states and cancels stale reads on context changes. Legacy links remain unknown. F55 has passed local API/SQLite/render validation and the S119 interactive browser acceptance using explicit synthetic data.

Optional native-extension configuration metadata is separated from deployment configuration; strict validation and READ_ONLY remain. Typed registration refuses corrupt private-scope history and awaits cleanup. The original SDK settings, original tools and native entry remain available. A new runtime check covers the static closure of six entries, including twenty-one explicitly documented JS bindings/legacy boundaries. A01/A03/E01/G01 are verified against their original engineering conditions; external model/broker and overall completion remain separate. See [validation](validation/conversation-strategies-engineering.md) and [JS boundary register](../scripts/runtime-boundaries.json).

## Opening cash-flow coverage

The personal USD ledger accepts an explicit inclusive cutoff and source reference per symbol. Writes, proposals, approvals and complete imports reject recorded cash flows at or before that cutoff; a rejected batch leaves ledger, history and outbox unchanged. Old rows remain readable with unspecified coverage; ordinary edits, assignment and undo preserve existing declarations. This is a user assertion, not verified broker history. The holdings ledger-binding panel displays coverage and unresolved overlap without adding an execution control. Dedicated React editing, per-fill history/cash reconciliation and conflict resolution remain incomplete. See [validation](validation/opening-cashflow-coverage.md).

## Multi-account snapshot research

The holdings feature now offers explicit selection of fixed account snapshots, using the existing portfolio task. A pure compatibility check separates source mode from execution environment and rejects mixed or unknown multi-account environments, reused IDs, misaligned times and source gaps before publishing sums. Rows remain available per account; currencies are not converted. Historical snapshot reads and metadata also respect the current read-only whitelist without deleting evidence. Cash plus positions is not broker net liquidation value. See [validation](validation/multi-account-snapshots.md). Real multi-broker integration and browser acceptance remain incomplete.

## Ordered stream presentation

SSE events are validated and reduced before their cursor is accepted. Text updates share one pending animation frame with a timer fallback; task results, snapshots and terminal states publish immediately. Disposal invalidates late paints, and reconnect reuses accepted state even if its last paint was cancelled. Invalid payloads stop the stream without skipping their cursor. This is presentation only: HTTP order revisions, approval records and broker writes are unchanged. See [validation](validation/reference-stream-projection.md) and the [updated reference decisions](reference-projects.md). Browser acceptance for this change is pending; the separate S111 voice/PWA candidate is not installed.

## Compatibility runner

The retained createPiRunner adapter now delegates to typed turn validation, tool execution and AgentCore orchestration. It reuses the model-stream and awaited-event boundaries; the main Web application still uses AgentSession. See [compatibility migration](validation/compatibility-runner.md) and the subsequent [schema-aware redaction fix](validation/model-schema-redaction.md). Tool declarations retain their parameter definitions; ordinary data keeps secret-field redaction.

## Optional legacy host

Task registration, HTTP input parsing, lifecycle ownership and scoped repositories are typed. The old host is independently authenticated and remains separate from the primary AgentSession/Hono application. See [validation](validation/optional-host-adapters.md).

## Current map

```mermaid
flowchart TB
  U["用户"] --> UI["修改 React + Vite<br/>对话 · 持仓简报 · 收件箱"]
  UI --> Secondary["新增 二级研究入口<br/>研究 / 策略 / 回测 / Arena / 预测 / 设置"]
  Secondary --> SecurityViews["新增 证券资料视图<br/>价格 / 财务 / 新闻 · 独立报价时点"]
  SecurityViews --> Chart["修改 共享交互图表<br/>指标 / 区间 / 放大 / 表 / CSV"]
  Chart --> Projection["新增 财务原记录投影<br/>币种周期隔离 / 重复期末缺值 / 披露出处"]
  UI --> DraftEditor["新增 草案差异复核<br/>精确字段 / 清空 / 输入变化失效"]
  DraftEditor --> DraftPatch["修改 固定PATCH及订单应用<br/>同一字段合并 / 合约重核 / 版本校验"]
  DraftPatch --> EditEvidence["新增 服务器最近差异<br/>同事务 / 预览与审批作废 / 不提交"]
  UI --> PredictionContext["新增 预测结果引用与追问<br/>平台/ID/结果标签 / 草稿转交"]
  PredictionContext --> PredictionTask["修改 research_prediction<br/>详情前核对 / 盘口后核对 / 不下注"]
  UI --> CapabilityReport["新增 严格适配能力说明<br/>配置≠连接验证≠执行授权"]
  CapabilityReport --> AdapterScopes["复用 六个独立适配范围<br/>只读数据 / PAPER人工确认 / 不探测"]
  UI --> WheelEvidence["新增 Wheel时点与决策证据<br/>失败+未知 / 输入情景 / 不操作 / 人工状态"]
  WheelEvidence --> WheelTTL["修改 明确TTL与费用<br/>服务器时钟 / 确认事务重新核对"]
  UI --> TransactionBoundary["修改 同步事务与仓储一致性<br/>拒绝异步 / 原状态+版本+事件摘要核对"]
  TransactionBoundary --> DurableEvents["复用 账本history+outbox / 审批消耗<br/>跨库幂等投影 / 网络在事务外"]
  HTTP --> TaskDiagnostics["新增 任务诊断<br/>服务器trace / 预执行taskId / 账户环境证据"]
  TaskDiagnostics --> TaskAudit["修改 task.start/end审计与结果卡<br/>来源元数据不授予执行 / 缺项不猜测"]
  HTTP --> ChatTrace["修改 聊天原请求关联<br/>持久job / ChatTurn / Pi工具binding"]
  ChatTrace --> ChatReplay["新增 轮次诊断与作用域读取<br/>重连不重跑 / task结果与事件同trace"]
  HTTP --> AccountSelection["新增 浏览器账户选择服务<br/>单调版本 / 并发校验 / 撤销信号"]
  AccountSelection --> SelectionGuard["修改 人工确认卡绑定<br/>切换失效 / 迟到拒绝 / 未知不重发"]
  UI --> HTTP["修改 Hono显式路由<br/>人类会话 / Origin / CSRF / zod"]
  subgraph Agent["复用 Pi原生能力；两种入口隔离运行"]
    Jobs["新增 ChatJob / ChatTurn<br/>持久任务 / 取消 / 恢复读取"] --> NativeHost["修改 TS原生会话编排<br/>schema语义脱敏 / 协议校验 / SDK装配"]
    NativeHost --> WebPi["复用 Web AgentSession<br/>SessionManager / Core / ModelRuntime"]
    CLI["保留 官方原生入口<br/>TUI / Print / JSON / RPC"] --> NativeLaunch["修改 TS启动计划<br/>目录 / 设置 / scope / 网络 / 环境"]
    NativeLaunch --> NativeProcess["修改 TS进程与IPC编排<br/>错误与关闭 / 清理代理 / 取消工具"]
    NativeProcess --> NativePi["保留 独立原生进程<br/>扩展 / MCP / 技能 / 模板 / 原生命令"]
    WebPi --> Guards["修改 TS运行支撑<br/>轮次校验 / 生命周期 / 模型流 / 工具桥 / 历史 / 事件"]
    WebPi <--> JSONL["复用 官方JSONL树<br/>恢复 / 分支 / 导出 / 压缩"]
    NativePi <--> NativeDir["保留 独立原生目录<br/>会话 / 资源 / 模型认证"]
    Config["修改 显式配置与资源目录<br/>官方设置 / 发现 / 重试 / 思考"] --> WebPi
    Config --> NativePi
  end
  ApiComposition["修改 TS API能力组装<br/>7组窄端口 / 审批端口单独绑定"] -. "组装" .-> HTTP
  ConfigLoad["修改 TS应用配置装载<br/>原始键/层校验 · 明确浅合并"] -. "验证" .-> Config
  CliHost["修改 TS命令行流程<br/>命令联合 / scope / 输出 / 退出清理"] -. "启动" .-> Standalone
  CliHost -. "serve" .-> ApiHost
  CliHost -. "native" .-> NativeLaunch
  Standalone["修改 TS独立应用启动<br/>真实目录 / 配置 / 具名工厂 / 投影"] -. "装配" .-> Resources
  Standalone -. "加载" .-> ConfigLoad
  ConfigLoad -. "先于资源取得" .-> Resources
  Resources["修改 TS运行时资源归属<br/>失败清理 / 共享关闭 / 逆序等待"] -. "持有资源" .-> ApiHost
  ApiHost["修改 TS HTTP宿主<br/>资源快照 / 串行维护 / 关闭等待"] -. "启动与关闭" .-> HTTP
  HTTP --> Jobs
  NativePi --> ChildIPC["修改 TS子进程桥<br/>消息校验 / 取消 / 断线 / 历史scope"]
  ChildIPC --> IPC["复用 TS父进程交易桥<br/>取消 / 预算 / 迟到结果隔离"]
  Guards --> Registry["修改 唯一10交易任务registry<br/>原生基础工具另计；无确认/提交工具"]
  IPC --> Registry
  HTTP --> Registry
  WebPi --> Builtins["保留 官方基础工具<br/>read / bash / edit / write 等8种定义"]
  NativePi --> Builtins
  Builtins --> Permissions["修改 独立权限与进程沙箱<br/>文件读 / 文件写 / Shell / 资源 / 网络"]
  NativePi --> Proxy["修改 原生网络代理<br/>独立目标授权 / 排除券商执行目标"]
  subgraph Trading["新增交易应用层与纯领域层"]
    Tasks["修改 8类任务用例<br/>研究 / Wheel / 策略 / 回测 / 拟单 / 对账 / 预测 / 简报"]
    Domain["修改 纯TS计算与规则<br/>Greeks / IV / N P Q C / CSP / 风险 / 回测"]
    Workspace["新增 私人研究服务<br/>资料 / 收藏 / 记忆 / Arena / 搜索 / 分享"]
    Monitor["修改 后台监控<br/>租约 / 去重 / 退避 / 暂停 / 重启恢复"]
    Notices["新增 通知服务<br/>筛选 / 隐私 / 保留预览 / 归档 / 恢复"]
    Tasks --> Domain
    Workspace --> Domain
    Monitor --> Drafts["仅提醒或草案<br/>不拥有确认提交端口"]
  end
  DomainChecks["新增 领域依赖与环境守卫<br/>独立52文件 / 冻结输入 / 三时区复算"] -. "开发验收；非运行调用" .-> Domain
  Orders --> Domain
  Tasks --> OptionMetrics["新增 供应商期权指标<br/>原生单位 / 分离时点 / OI身份核对 / 分页"]
  OptionMetrics --> UI
  Transport -. "可选只读GET；独立凭据引用" .-> OIMetadata["新增 合约资料来源<br/>固定Alpaca Paper资料路径；无订单权限"]
  Tasks --> Consolidation["新增 多账户固定快照汇总<br/>来源/时点/环境兼容 · 白名单回收 · 分户保留"]
  Consolidation --> UI
  Tasks --> Concentration["新增 持仓集中度视图<br/>单币种绝对市值 / 完整性 / 未穿透"]
  Concentration --> UI
  Domain --> Rebalance["新增 再平衡研究视图<br/>显式输入 / 守恒校验 / 无订单副作用"]
  Rebalance --> UI
  Domain --> Allocation["新增 研究组合预算分配<br/>精确金额 / 缺参与冲突 / 权重卡"]
  Allocation --> UI
  Domain --> BacktestView["新增 回测数据与交易明细<br/>声明来源 / 时点假设 / 全部CSV导出"]
  BacktestView --> UI
  Tasks --> Activity["新增 预测热度与异动投影<br/>当前页 / 结果身份 / 24h / pp / 未知单位"]
  Activity --> UI
  Registry --> Tasks
  HTTP --> PdfImport["新增 PDF资料导入<br/>原字节 / SHA / 页码 / 错误信息"]
  PdfImport --> PdfParser["新增 隔离文字解析<br/>无网络/写入/凭据 · 有界/可取消"]
  PdfImport --> Workspace
  HTTP --> Monitor
  HTTP --> Notices
  Notices --> Desktop["新增 显式桌面提醒<br/>仅身份只读feed / 通用消息 / 页面内"]
  subgraph Execution["保留 独立人类执行边界"]
    Human["人点击 Human in the loop<br/>固定订单版本 / 一次性challenge / TTL"] --> Orders["修改 OrderApplication<br/>联合状态 / 幂等 / 未知先对账"]
    Orders --> Paper["修改 IBKR PAPER适配<br/>DU白名单 / 固定端点 / 写入不盲重试"]
    Local["修改 本地模拟服务<br/>独立审批 / 现金和股份预留"]
  end
  HTTP --> Human
  HTTP --> Local
  Tasks --> Intent["未提交订单草案"]
  Intent -. "人在收件箱重新核对" .-> Human
  subgraph Persistence["复用持久数据；新增仓储与一致性边界"]
    Repo["修改 TS仓储端口<br/>JSON边界 / 乐观版本 / 同库事务与审计"] --> DB[("业务SQLite")]
    LedgerUse["修改 TS账本应用与纯领域<br/>命令联合 / N P Q / 行权 / 导入 / 撤销"] --> LedgerRepo["修改 TS账本repository<br/>存储校验 / 原元数据 / 原子事务"]
    LedgerRepo --> Ledger[("复用原账本SQLite")] --> Outbox["新增outbox与幂等投影<br/>跨库最终一致 / 可重放"]
    Outbox --> DB
    DB --> Events["新增有序业务事件<br/>scope校验 / 只读SSE回放 / 结果卡"]
  end
  LedgerUse --> OpeningCoverage["新增 期初覆盖检查<br/>显式截止与来源 / 重叠拒绝 / 旧数据未知"]
  OpeningCoverage --> UI
  Tasks --> LedgerUse
  HTTP --> LedgerUse
  Tasks --> Repo
  Workspace --> Repo
  Notices --> Repo
  Orders --> Repo
  Local --> Repo
  Events --> ViewState["修改 同步校验与呈现投影<br/>成功后推进游标 / 文本按帧 / 关键事件立即"] --> UI
  Tasks --> Reads["修改只读provider ports<br/>账户 / 行情 / 财报 / 预测 / 单位与时点"]
  Reads --> Transport["修改固定主机GET传输<br/>限额 / 超时 / 取消 / zod / 脱敏"]
  Transport -. "配置与真实联调待完成" .-> External["未验收 外部行情与券商只读数据"]
  Paper -. "真实模拟环境未联调" .-> Broker["未验收 IBKR PAPER<br/>LIVE未授权"]
  CompatRunner["修改 TS兼容模型运行器<br/>完整输入 / AgentCore / 工具结果"] --> Guards
  CompatRunner -. "旧API；不替换主会话" .-> Registry
  Legacy["保留旧客户端兼容入口"] --> Compatibility["修改 TS兼容组装与边界<br/>13组 / 122操作；不作为模型工具表"]
  Compatibility --> Workspace
  ExecutionHost["修改 TS订单与模拟宿主<br/>同一旧类导出 / 具名应用端口"] -. "组装" .-> Orders
  ExecutionHost -. "组装" .-> Local
  TradingHost -. "创建" .-> ExecutionHost
  TaskFactory["修改 TS任务工厂与共享契约<br/>只读/拟单端口 / ToolDefinition / Result"] -. "组装" .-> Registry
  TaskFactory -. "组装" .-> Tasks
  TradingHost -. "调用" .-> TaskFactory
  TradingHost["修改 TS交易宿主<br/>具名工厂 / scope守卫 / 资源关闭"] -. "组装" .-> BusinessComposition
  BusinessComposition["修改 TS业务组装三组<br/>研究与账户 / 工作区监控 / 会话任务"] -. "窄端口" .-> Tasks
  BusinessComposition -. "窄端口" .-> Workspace
  BusinessComposition -. "窄端口" .-> Jobs
  Composition["保留 JS兼容/路径/进程绑定<br/>显式边界与退出计划"] -. "只装配窄端口" .-> Tasks
  ConversationStrategies["新增 本会话关联策略<br/>来源版本 / 当前版本 / 实际监控状态"] --> UI
  Repo --> ConversationStrategies
  NativeExtension["修改 TS可选Pi扩展<br/>元数据分离 / 历史守卫 / 等待清理"] -.-> Registry
  DailyBrief["新增 每日简报日历调度<br/>时区 / DST / 漏跑合并 / 固定快照"] --> Jobs
  DailyBrief --> Repo
  ReportRead["修改 简报只读入口<br/>当前账户授权 / 来源scope / 明确缺收益归因"] --> UI
  Repo --> ReportRead
  HTTP --> BudgetConfig["新增 人工账户分配额度<br/>版本 / 暂停 / 金额 / 股数 / 频率"]
  BudgetConfig --> Repo
  Orders --> BudgetGuard["新增 提交事务内额度复核<br/>原子占用 / 政策版本 / 重启保留"]
  BudgetGuard --> Domain
  BudgetGuard --> Repo
  DataCLI["新增 离线备份/验证/恢复<br/>全根 / 哈希 / 版本 / 金额和事件键"] --> DataCopies["新增 全新目录发布<br/>原数据保留 / 不启动应用"]
  Standalone --> HomeLock["新增 运行/维护互斥锁"]
  DataCLI --> HomeLock
  DataCLI -. "仅离线读取" .-> DB
  DataCLI -. "仅离线读取" .-> Ledger
  DataCLI -. "保留Web会话原字节" .-> JSONL
  DataCLI -. "修改 纳入默认home-pi同级原生根" .-> NativeDir
  HTTP --> FundingPlan["新增 跨策略资金计划<br/>单账户 / 固定版本 / 权重 / 暂停线"]
  FundingPlan --> AllocationDomain["新增 整数分资金计算<br/>合并标的 / 当前现金 / 显式义务声明"]
  FundingPlan --> Repo
  Monitor --> FundingPlan
  FundingPlan --> FundingReport["新增 到期核对清单<br/>同库去重 / 通知 / 版本 / 快照时点"]
  FundingReport --> UI
  UI -- "逐项转交；不审批" --> FundingDraft["新增 快照草稿去重"] --> Drafts
  AllocationDomain -. "未实现 混合资产及券商实际占用" .-> External
  UI --> Opportunities["新增 市场机会卡<br/>来源 / 时点 / 未知延迟"]
  Opportunities --> ResearchContinuation["复用 研究任务与来源策略草案<br/>仅追加问题 / 显式预览保存"]
  ResearchContinuation --> Tasks
  Jobs --> Checkpoint["新增 显示快照与事件同事务<br/>有界 / 原scope / 完整性标记"]
  Checkpoint --> Repo
  Checkpoint -- "裁剪后只读恢复；不重跑" --> UI
  UI --> Voice["新增 语音文字复核 / 选定消息朗读<br/>本次许可 / 取消 / 不自动发送"]
  UI --> PWA["新增 显式PWA静态缓存<br/>保留登录 / 排除API / 可清除"]
  Voice -. "未验收 实际设备与麦克风" .-> External
  Secondary --> Revision["新增 策略修订与归档导航<br/>原值 / 差异预览 / expectedVersion / 不可变版本"]
  Revision --> Registry
  Secondary --> RuleReplay["新增 固定版本回测流程<br/>显式数据 / 资金费用 / 曲线与模拟成交 / 保存"]
  RuleReplay --> Registry
  Revision -. "复用 原版本订单 / 成交 / 回测" .-> Repo
  RuleReplay -. "未验收 真实来源核验" .-> External
  Secondary --> Overview["新增 市场总览<br/>交易时段 / 指数 / 利率 / 独立时点与延迟"]
  Overview --> Registry
  Tasks --> OverviewRead["新增 FMP总览适配<br/>固定GET / 逐来源失败 / 范围与身份校验"]
  OverviewRead --> Transport
  OverviewRead -. "未验收 真实订阅 / 单位 / 延迟" .-> External
  UI --> WheelBrief["新增 Wheel分户简报<br/>N/P/Q/C、券商成本、短期权与到期、缺项"]
  WheelBrief --> Tasks
  Tasks --> WheelProjection["新增 只读领域投影<br/>账户归属、定点计算、覆盖与预留未知保护"]
  WheelBrief --> WheelJump["新增 固定快照CC/CSP研究<br/>计算/行情分别授权，不提交订单"]
  WheelJump --> Tasks
  UI --> ReconUI["新增 收件箱对账工作区<br/>固定快照 / 差异 / 未决 / 导出 / 人工复核"]
  ReconUI --> ReconAPI["新增 具名Hono对账路由<br/>账户 / 版本 / scope / CSRF"]
  ReconAPI --> ReconService["复用 对账应用服务<br/>只写报告与复核，不写账本或订单"]
  Revision --> Timing["修改 固定版本时间策略<br/>日/周、时区、下一开盘/收盘、独立每日风险"]
  Timing --> RuleReplay
  Secondary --> DelayedMonitor["修改 人工监控时间配置<br/>轮询 / 收盘后等待 / 重启去重 / 仅拟单"]
  DelayedMonitor --> Monitor
  Secondary --> ResearchFollow["新增 私有分享与比例跟踪<br/>字段白名单 / 固定源版本 / 精确金额 / 私有报告"]
  HTTP --> ResearchFollow
  ResearchFollow --> Repo
  ResearchFollow -- "仅缺参草稿；无确认/提交" --> Intent
  UI --> ReportExport["新增 三格式报告导出与回读<br/>固定当前结果 / 无损比对 / 本地文件核对 / 撤权清理"]
  UI --> MarketAlerts["修改 股票/新闻/预测提醒<br/>显式币种和时区 / 当前页去重 / 本地通知 / 无订单权限"]
  UI --> OpeningEditor["新增 期初范围人工编辑<br/>差异预览 / 版本与摘要复核 / 不改N-P-Q"]
  OpeningEditor --> OpeningAPI["新增 人类范围预览/保存路由<br/>会话 / CSRF / 严格输入"]
  OpeningAPI --> OpeningService["新增 窄范围编辑用例<br/>安全错误 / 严格输出"]
  OpeningService --> LedgerUse
  UI --> CashEvidence["新增 声明现金流核对<br/>CSV / 定点计算 / 全部冲突观测 / 不过账"]
  CashEvidence --> ReconAPI
  ReconService --> CashDomain["新增 现金核对纯领域<br/>1e-8整数 / ID去重 / 未决保护"]
  ReconService --> Repo
  Readability["修改 显式返回契约与可读性检查<br/>SDK / 窄端口 / 领域报表 · lint / format"] -. "开发检查；不授予运行权限" .-> Tasks
  UI --> Corrections["新增 人工账本更正<br/>原值 / 差异 / 原因与来源 / 独立许可"]
  Corrections --> CorrectionAPI["新增 具名人类接口<br/>只读上下文 / 固定预览 / 人工保存"]
  CorrectionAPI --> LedgerUse
  LedgerUse --> CorrectionAudit["修改 不可变更正审计<br/>状态 / history / outbox同事务"]
  CorrectionAudit --> Events
  UI --> ObservationUI["新增 跨快照成交证据<br/>声明范围 / 原版本 / 冲突 / 出处"]
  ObservationUI --> ObservationUse["新增 窄观测用例<br/>稳定键 / 去重 / 缺项 / 冲突汇总排除"]
  ObservationUse --> ObservationStore["新增 观测登记 + 固定报告 + 通知<br/>同事务 / 不过账 / 不下单"]
  subgraph Governance["开发流程；不是应用运行时自动重写"]
    Design["保留 114要求 / 70 BOBBY / 29原文追溯"] --> Audit["修改 开始与收尾全量审计<br/>证据hash / 行为测试 / 知识库同步"]
    Audit --> Gate["整体完成门槛<br/>全部VERIFIED且check:complete为0"]
  end
  Missing["未完成 60项完整验收<br/>个人功能 / 浏览器 / 真实外部联调"] -.-> Gate
  LegacyHost["修改 TS可选旧宿主<br/>任务注册 / 有界HTTP / 关闭等待"] -. "旧HTTP；独立认证" .-> Compatibility
  LegacyHost -. "同一任务定义" .-> Registry
  LegacyHost -. "kind权限 / 事务" .-> Repo
  classDef reused fill:#e8f0ff,stroke:#3975d5,color:#15345c
  classDef added fill:#e8f6eb,stroke:#338c4c,color:#173e23
  classDef modified fill:#fff3cc,stroke:#bf8a1e,color:#503c10
  classDef pending fill:#f0f1f3,stroke:#8892a2,color:#414959,stroke-dasharray:5 4
  class WebPi,NativePi,JSONL,NativeDir,CLI,Builtins,Ledger reused
  class AccountSelection,SelectionGuard,ChatTrace,TaskDiagnostics,TransactionBoundary,WheelEvidence,CapabilityReport,PredictionContext,DraftEditor,EditEvidence,SecurityViews,Projection,ObservationUI,ObservationUse,ObservationStore,Corrections,CorrectionAPI,CashEvidence,CashDomain,OpeningAPI,OpeningService,OpeningEditor,MarketAlerts,ReportExport,ResearchFollow,ReconUI,ReconAPI,WheelBrief,WheelProjection,WheelJump,Overview,OverviewRead,Revision,RuleReplay,Voice,PWA,Checkpoint,Opportunities,ResearchContinuation,FundingPlan,AllocationDomain,FundingReport,FundingDraft,BudgetConfig,BudgetGuard,DataCLI,DataCopies,HomeLock,DailyBrief,ConversationStrategies,OpeningCoverage,Consolidation,OptionMetrics,OIMetadata,Concentration,Rebalance,DomainChecks,Activity,PdfImport,PdfParser,Jobs,Secondary,Allocation,BacktestView,Workspace,Notices,Desktop,Outbox,Events added
  class CorrectionAudit,Readability,Timing,DelayedMonitor,ReportRead,NativeExtension,Composition,LegacyHost,CompatRunner,ChildIPC,CliHost,Standalone,NativeLaunch,NativeProcess,LedgerUse,LedgerRepo,UI,ViewState,HTTP,ApiComposition,ApiHost,ConfigLoad,Resources,TradingHost,ExecutionHost,TaskFactory,BusinessComposition,NativeHost,Guards,Config,IPC,Registry,Permissions,Proxy,Tasks,Domain,Monitor,Orders,Paper,Local,Repo,Reads,Transport,Compatibility,Audit modified
  class External,Broker,Missing pending
```

Blue means reused native capability; green means added trading functionality; yellow means changed integration; gray means incomplete migration or external verification. These are module markers, not claims that every feature in the module is fully accepted.

## Responsibilities and dependency direction

| Layer | Code owner | Responsibility and boundary |
|---|---|---|
| Product UI | `apps/web/src/features/{chat,positions,inbox}` | Conversation first; explicitly designed research cards and forms, holdings snapshots, orders and notifications. Research/Arena remains reachable before a conversation exists. |
| HTTP | `apps/api/src/routes`, `apps/api/src/security.ts` | Host/Origin, human session, CSRF, zod input/output boundaries and named application methods. No generic operation endpoint in the primary UI flow. |
| Execution hosts | `packages/infrastructure/src/{order,simulation}-host.ts` | Original facade classes/methods and simulation closures; main host constructs typed applications directly. Human order ports remain separate from model tasks. |
| Task factory/contracts | `packages/infrastructure/src/task-host-composition.ts`, `packages/contracts/src/task-tool.ts` | Typed draft/read assembly and shared tool/result/inventory types. Registry functions are injected; native tools remain separate. Legacy task import is seven lines. |
| Trading host | `packages/infrastructure/src/trading-host.ts` | Explicit service fields, capability reports, background wiring, model guards and close; named legacy factories stay at this construction boundary. |
| Business composition | `packages/infrastructure/src/{research,workspace,conversation}-services-composition.ts` | Three explicit typed assembly groups select existing service ports; no whole TradingService dependency. The host itself is now typed; the compatibility constructor is 11 lines. |
| Application configuration | `packages/infrastructure/src/application-config-loader.ts`, `packages/contracts/src/application-config.ts` | Validate file/override layers before explicit shallow merging; retain deployment/native schema ownership. |
| Runtime ownership | `packages/application/src/runtime-resources.ts` | Acquired resources are closed service → runner → ledger; startup failures drain transferred resources and concurrent close shares one Promise. Factory-internal partial allocation remains the factory’s responsibility. |
| HTTP host lifecycle | `apps/api/src/bootstrap.ts`, `server-maintenance.ts` | Loopback listener, retained static assets, serial maintenance and shared shutdown drain. The JS runtime adapter is 49 lines. |
| API composition | `apps/api/src/composition-root.ts` | Seven typed capability binders, explicit host selection and separate human approval ports. The 39-line JS entry assembles existing services. |
| Model adapters | `packages/agent-runtime/src/native-session-runtime.ts` and supporting typed modules | Original SDK session orchestration, validated protocol projection, streams, tools, resources and lifecycle. The 58-line JS entry assembles paths/catalog/schema and the legacy import adapter. |
| Trading applications | `packages/application/src/tasks` | Eight task families composed into ten registered tasks. No approval or broker-submit port is injected into model tasks. |
| Other applications | `packages/application/src` | Orders, research library, strategy versions, monitor controls, events, Arena, notifications and human-only data management. Each owns a specific use case. |
| Supplier options | IV/Greeks snapshots and optional OI metadata | Fixed read-only paths, exact identity join, separate timestamps and native-unit disclosures; no execution port. |
| Positions research | Currency concentration and explicit-input rebalance | Validated denominators and report conservation; no order port or implicit account inputs. F12 remains in progress. |
| Pure domains | Wheel, pricing, risk, ledger and order-state rules | No outer imports; explicit values, standalone frozen-input execution and ambient-effect guard. A04 verified. |
| Prediction activity | `prediction-activity.ts`, `PredictionActivity.tsx` | Per-source page ranks, explicit units/unknowns and metadata-time separation; F64 remains in progress. |
| Native child bridge | `native-child-bridge.ts`, `native-ipc.ts` | Validated replies, cancellation/disconnect ownership and retained input-history guard. |
| CLI host | `cli.ts`, `cli-files.ts` | Command union, native pass-through, exclusive initialization and owned signal cleanup. |
| Standalone application | `standalone-runtime.ts`, `standalone-home.ts` | Canonical home/source paths, configuration, explicit factories and existing owned cleanup. |
| PDF research inputs | `pdf-document.ts`, `pdf-text-reader.ts`, `pdf-text-worker.ts` | Async file application; isolated parser injected only at API composition; original binary download. |
| Official native launch | `native-launch.ts`, `native-launch-plan.ts`, `native-process.ts` | Typed input, scoped resource/network/environment plan and owned child/proxy lifecycle. |
| Personal options ledger | `options-ledger.ts` across domain/application/contracts; SQLite repository and host | Typed commands, pure Wheel accounting, preserved v2 storage and atomic history/outbox. |
| Portfolio backtest workflow | `BacktestFields.tsx`, `portfolio-backtest-report.ts`, `PortfolioBacktestDetails.tsx` | Explicit data-source declaration, validated assumptions/trades and full CSV export through the existing task/domain. |
| Research allocations | `packages/domain/src/research-allocation.ts`, `packages/contracts/src/research-allocation.ts`, `ResearchAllocationCard.tsx` | Existing strategy task clarifies constraints and computes exact budget rows; research only, no execution port. |
| Domain | `packages/domain/src` | Pure calculations and transitions; no HTTP/React/database/provider SDK dependency. Includes Wheel, pricing, risk, rule backtests and retention eligibility. |
| Infrastructure | `packages/infrastructure/src` | SQLite repositories, adapters, read transport and PAPER execution transport. Composition injects these through narrow ports. |
| Permissions | `packages/permissions/src` | File, process, network and native-history boundaries, separately authorized from broker access. |
| Compatibility | `packages/infrastructure/src/compatibility-composition.ts`, `packages/application/src/compatibility`, retained legacy entries | Typed capability assembly preserves 122 historical operations in 13 groups. The old `execute` facade is isolated from the current task and HTTP flows; `TradingService.dispatch` is removed. |

The dependency checker covers the new typed source trees, including cycles and type-only edges. It reports zero direct whole-service injections. It does **not** prove that the entire remaining JS repository is fully layered, and no such completion is claimed.

## Native capabilities remain

The Web host still uses official `AgentSession`, `SessionManager`, Core and ModelRuntime. The independent native process preserves TUI/Print/JSON/RPC, extensions, MCP, skills, templates and commands. Native settings remain configurable through the pinned official schema: resource discovery, compaction, retries and thinking settings were not removed.

Official `read`, `bash`, `edit` and `write` remain available, along with the other supported native definitions. Ten counts the trading task registry only; enabled native tools are additional. The Web and standalone native entries keep separate directories, credentials and permission boundaries. Untrusted research documents do not authorize file access, execution or expanded scopes.

The runtime support modules now separately handle typed turn input/tool-registration envelopes, independent computer-grant selection, cancellation/session ownership, model streams, tool execution, session files, history preparation, event relay, IPC and network proxying. Native JSONL remains authoritative and byte-preserving on export. Interrupted tool calls are recorded as UNKNOWN; recovery does not replay them.

## Three important flows

1. **Research:** an explicit UI send creates a durable job; Pi selects a registered task; the task calls allowed domain/provider/repository ports. Validated results and ordered events are persisted, and React renders cards. Reconnection only reads prior events. Model text is not a verified number, source or execution receipt.
2. **Broker action:** a task can save a draft. A person reviews the fixed version in the inbox and clicks **Human in the loop**. The server checks session, action, version, expiry, independent PAPER grant and DU allowlist before transport. Changed content or new broker warnings require new review. Unknown submission outcomes are queried and reconciled rather than blindly retried. LIVE remains unauthorized.
3. **Notification:** authenticated routes query before pagination; desktop polling receives IDs/read state only. A person can hide content or explicitly enable generic page-lifetime desktop notices. Retention defaults to indefinite; saved rules are applied only after a bounded preview and an explicit batch action. Archive/restore and their audit commit together; all original notification records remain on disk.

## Persistence and lifecycle

Business records, versions, approvals and same-database events use SQLite transactions and optimistic revisions. Ledger data lives in a separate database; its outbox is projected idempotently into business events, providing recoverable eventual consistency rather than a cross-database atomic transaction. Native JSONL is separate from both and is not rewritten to fit UI schemas.

Background jobs own leases, dedupe, retry/backoff, cancellation and restart state. Strategy monitors can emit notices or drafts; they do not have a human approval or broker submission capability. Local simulation and IBKR PAPER remain distinct systems with distinct disclosures and confirmation paths.

## Status and evidence

The [native input migration](validation/native-turn-input.md) extracts preflight validation while retaining all scopes and native tool definitions; the JS host was reduced from 408 to 356 lines. The [lifecycle migration](validation/native-turn-lifecycle.md) further reduces it to 327 lines and disposes SDK sessions that resolve after cancellation. The [SDK orchestration migration](validation/native-session-runtime.md) moves that orchestration into strict TS and leaves a 58-line path/catalog/legacy-import adapter. The [API binding migration](validation/api-composition.md) now leaves a 39-line explicit JS host adapter and seven typed capability binders. The [HTTP lifecycle migration](validation/server-lifecycle.md) also leaves a 49-line JS runtime adapter. The [compatibility assembly migration](validation/compatibility-composition.md) reduces TradingService from 616 to 466 lines; the [business wiring migration](validation/service-composition.md) further reduces it to 362 lines. The [typed host migration](validation/trading-host.md) leaves a 17-line compatibility constructor. The [task factory migration](validation/task-host-composition.md) now provides typed draft-only assembly and shared tool contracts. The [execution-host migration](validation/execution-host.md) also types the order and simulation wrappers, leaving an 11-line main compatibility entry. Standalone runtime I/O/composition is now typed; remaining CLI and other entry adapters still need migration. The [status display fix](validation/turn-status-display.md) resolves the queued-label delay observed in S085. The navigation change and governance audit are recorded in [navigation validation](validation/navigation-and-acceptance.md). Recent behavior records cover [notification delivery](validation/notification-delivery.md), [retention](validation/notification-retention.md) and [native history/events](validation/native-history-events.md). The [technical design](technical-design.md) describes current interfaces and data boundaries; [operation migration](operation-migration.md) retains the complete compatibility mapping.

1135 local tests, 55 option/provider/task/React tests and a 228-module production build pass for this checkpoint. Local tests and synthetic browser sessions do not establish real model quality, external data accuracy or an actual IBKR connection. Remaining JS migration, complete BOBBY personal journeys, real OS/remote notifications and external integration are still tracked individually. Accurate Pi dependencies and third-party licenses are retained.

The [runtime ownership validation](validation/runtime-resources.md) covers acquired resources and initial projection failures. The [configuration loader](validation/application-config-loader.md) is now typed; path preparation and remaining entry adapters still need migration.

The [F21 allocation workflow](validation/research-allocation.md) is verified locally: missing budget/risk produces questions, excluded or overweight assets prevent allocation, and explicit saves remain stopped research versions.

[F22 backtest validation](validation/portfolio-backtest-workflow.md) covers explicit supplied series, provenance, no future-price influence, full trade download and restart reads after human reauthorization.

[Typed ledger validation](validation/typed-options-ledger.md) covers legacy data, atomic transitions and an independently compiled compatibility package; remaining JS entry paths are still tracked.

[Native launch validation](validation/native-launch-lifecycle.md) verifies real official CLI/RPC/MCP subprocesses using synthetic providers; startup and cleanup are typed, with a 57-line legacy path adapter.

[PDF import validation](validation/pdf-research-import.md): F42 verified locally; 1061 full/44 focused tests. Current state is 37 verified and 77 incomplete; older counts describe earlier checkpoints.

[Standalone composition validation](validation/standalone-composition.md) records preserved data and tools, corrected canonical source paths, and the remaining 77 requirements.

[CLI validation](validation/cli-host.md) records retained commands and tools, early validation and shutdown handling, with 77 requirements remaining.

[Child bridge validation](validation/native-child-bridge.md) records retained native tools and extensions, message validation and disconnect handling, with 77 requirements remaining.

[Prediction activity validation](validation/prediction-activity.md) records the current-page board and incomplete source semantics.

[Domain boundary validation](validation/domain-isolation.md): A04 is verified; 76 overall requirements remain incomplete.

[Concentration and rebalance validation](validation/portfolio-rebalance-workflow.md).

[Supplier option validation](validation/supplier-option-metrics.md); F15 remains in progress.


S160 adds actual official streamable HTTP MCP tests through the unchanged native sandbox and proxy. Granted, absent and redirected targets, protected file tools and absent confirmation capability are exercised. This does not prove authority held independently by remote services; T06 remains incomplete. [Evidence](validation/remote-mcp-isolation.md).


## Worker diagnostic correlation

Alert and assistant-job services own per-run metadata through narrow read ports; repositories atomically persist business result and terminal audit. Native composition binds one host-generated trace per launch to existing task tools. This adds no authority or submission capability. S161 initially covered alerts/jobs; S162 below adds strategy/order polling. S163 below adds legacy research and allocation runs; S164 below adds authenticated Hono management correlation; legacy compatibility and ledger source origins are covered by the current diagnostic contracts. [Flow diagram](worker-diagnostics.mmd) · [S161 behavior evidence](validation/worker-diagnostics.md).


## Strategy and order monitor correlation

Lease claims persist run metadata with STARTED audit. Strategy signals/drafts/notifications and terminal audit are atomic; watch results/notifications/end audit are atomic. Earlier order receipt persistence remains its own transaction. Narrow draft/refresh contexts link taskId and traceId into business events without changing approval or client references. [Flow](worker-diagnostics.mmd) · [S162 evidence](validation/monitor-diagnostics.md). S163 below adds legacy research/allocation; management correlation is now included in the current diagnostic contracts.


## Research and allocation run correlation

Legacy briefs persist result/file/notification/OK atomically with separate STARTED audit and process-local concurrency only. Allocation STARTED and success commit in one synchronous transaction; rollback is followed by a separate safe failure audit attempt. Draft transfer binds a fresh run to the current request and order event. User snapshots remain UNKNOWN/REQUEST_ONLY. [Flow](worker-diagnostics.mmd) · [S163 evidence](validation/research-allocation-diagnostics.md). S164 below adds authenticated Hono request correlation; legacy compatibility and the complete graph/owner review are recorded in [A07 clause evidence](validation/diagnostic-contract-review.md).


## Authenticated management request correlation

Hono binds fresh response/request IDs, a registered route template and request-only session-selection context. Per-store async scope adds copied ancestor metadata to existing audits and expires at response preparation. STARTED failure blocks work; terminal failure preserves committed business responses and exposes incomplete audit. This does not imply stream completion, distributed tracing or a global transaction. [Owners and contracts](validation/management-request-diagnostics.md) · [Request flow](request-diagnostics.mmd). Legacy compatibility is covered by the current diagnostic contracts.


## Compatibility and order-event correlation

Optional legacy HTTP has parent request IDs; each scope-validated operation has a separate host task and request-only account metadata. Per-store operation scope binds existing audits and order events without altering authority. The order adapter preserves explicit task metadata plus request ancestry and never borrows a mismatched task ID. Existing field-edit client reference regeneration remains unchanged. [Flow](compatibility-order-diagnostics.mmd) · [Evidence](validation/compatibility-order-diagnostics.md). Ledger outbox origin correlation is covered by [source and replay evidence](validation/ledger-origin-diagnostics.md).


## Ledger origin and cross-database replay

Host-bound optional origin is captured in the ledger state/history/outbox transaction. The projector uses persisted task/trace and source event IDs, with event and dedup marker in a separate destination transaction. A failed projection leaves the source committed and can retry once without adopting retry-request context. Old records retain absent origin; account context remains session selection, with broker read scope on account-bearing events. [Owners and contracts](validation/ledger-origin-diagnostics.md) · [Flow](ledger-origin-diagnostics.mmd). The full A07 graph/contract review is recorded in [clause evidence](validation/diagnostic-contract-review.md).

## v236 · Independent activity clues

The [inbox action](../apps/web/src/features/inbox/ActivityCheck.tsx) uses an authenticated human-only route. [Order scope and version checks](../packages/application/src/ibkr-history.ts) surround session checks and one read from the [IBKR activity adapter](../packages/infrastructure/src/ibkr-history-adapter.ts). A transaction persists the next eligible request time in the same local workbench. The adapter exposes no mutation of the order and returns no trade rows. No new model or mobile endpoint was added.
