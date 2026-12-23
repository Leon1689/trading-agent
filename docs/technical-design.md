# trading agent technical design

## v247 · Readback and account evidence

IBKR activity from a selected session requires a second check of its account set, selection and environment. Duplicate order IDs and possible execution corrections invalidate the affected section. Readback and protection compare exact fill prices against side-specific limits. The local statement review binds the account and order revision, discards stale reads and never creates a receipt. Daily net deposit conflicts suppress the strategy performance comparison.

## v246 · IBKR desktop lifecycle and comparison

`IBKRDesk.swift` exchanges newline-delimited JSON over a private child pipe with `scripts/ibkr-desktop.mjs`. Read-only and one-shot requests cannot carry order settings. A native review grants only the current PAPER session and optional price-change and currency limits. The process checks the selected full account again before opening its home. The native view receives a loopback port or a bounded status message. A closed pipe or stop signal aborts pending read work and closes any service that finishes starting late. The browser can reopen an existing session without reissuing an authorization link.

Order payloads preserve identifiers as strings and quantities as exact decimals. The IBKR adapters reconcile aliases and use full account and contract identity before projecting activity. A clipped order list cannot establish a complete account. Submission acknowledgements, warning replies, final status, replacement eligibility and historical transaction evidence remain separate. The order study binds the immutable terms, individual query identities and time order. An eligible leg never enables group execution. Account protection and funding both check the same account selection, session, provider, snapshot revision and expiry before reusing a reviewed snapshot. Older records without these bindings require a fresh read.

A `POST /api/strategy-research/detail` request may select a `paperCheck` or a `paperClose`. An explicit history request binds the current snapshot ID and revision. Older observations are bounded, deduplicated and checked against other visible versions in the same account. Missing, contradictory, corrected or incompletely identified fills cannot prove attribution. The close request requires the selected account revision and confirmation of a dedicated strategy account. [Supported CSV fields](strategy-records.md) are decoded before transport. Positions use integer units of 10⁻⁸ and USD amounts use integer cents. Recalculation reuses the original cash-flow convention only when every observation date is supplied. No write to the run, order history, ranking or ledger is made.

## v245 · Desktop pairing lifecycle

A header click requests one invitation after the pairing status is known. The existing controller can reuse a waiting invitation until its original deadline. Paired and unavailable states do not trigger writes. A lost reply causes a read to recover state. The desktop can switch to a public installation QR and back while retaining the active invitation. The scanner suspends during installation. User confirmation for enrollment stays separate from approval of a specific generic notice. Browser tests decode both rendered symbols and record only action counts and masked examples.

## v244 · Phone notification history and navigation

The worker and foreground share a scoped IndexedDB object store, independent of the release-specific cache of six static assets. The newest 50 receipt times are retained with locally generated UUIDs and read flags. Transactions apply reads and clears to the selected IDs in the current committed snapshot. A concurrent receipt survives. Blocked or failed storage does not prevent the visible alert. A storage error in the view is distinct from an empty list.

The notification carries a same-scope navigation fragment derived exclusively from the local UUID. Supporting browsers can follow [the notification navigation URL](https://developer.mozilla.org/en-US/docs/Web/API/Notification/navigate). The click handler for other browsers focuses an existing app window and posts a typed navigation message, or opens the same local route if focus fails. The page accepts messages from its controlling worker only, consumes the fragment once, and highlights the matching row. A stale target cannot restore deleted data or change desktop status. Pairing links still lead directly to the enrollment sheet.

## v243 · Short-code readiness

The receipt view distinguishes pending, confirmed, QR-only and retryable transfers. Only a confirmed transfer offers a copy button, which accepts exactly the displayed digits. A valid bare public invitation uses the phone’s existing five-minute bound. Timestamped invitations keep their shorter limit. The desktop enforces its original session and deadline. Manual retry reuses the same subscription, checks the sender, generates a fresh envelope and preserves the original deadline. No transfer confirmation can substitute for the desktop operator’s approval.

## v242 · Recovering the alert review

The desktop renders pairing status from the current session. Only a validated, unexpired paired response can open the per-notice review. Matching a code only enables the separate enrollment checkbox. An interrupted write is followed by a single status read, with no write replay. A failed read presents an explicit unknown state. Selection and navigation use the originating notification ID in the current view. If that notice disappears, review does not silently move to another notice. Reloading clears local confirmation state.

## v241 · Encrypted receipt handoff

A phone pairs using the existing P-256 key agreement, HKDF-SHA-256 and AES-GCM authenticated with the invitation. Only the Mac holds the ephemeral receiver private key. The public manual-entry path pads the encrypted packet to 4,160 bytes and applies an independent AES-GCM wrapper with a fresh 96-bit nonce. The 5,584-character box has a fixed length. The service receives a lookup digest and the deadline with the box. It cannot derive the invitation or desktop private key from those fields.

The desktop derives a domain-separated lookup token from the complete invitation and typed digits. The [worker](../services/receipt-relay/worker/receipt.ts) indexes by a second digest. One transaction clears the box while keeping the slot until expiration to reject replays. The initial five-minute lease is never extended. Network metadata and [provider backups](https://developers.cloudflare.com/d1/reference/time-travel/) have different retention. The service is capacity bounded and can be unavailable. The phone can opt for direct QR only. The private build never contains the relay destination.

The local desktop verifies the original packet, recomputes its digits, validates the Apple endpoint, and discards late responses after replacement or revocation. The original desktop session must still approve enrollment. A successful match does not grant notification delivery. No account or trading surface is shared. See [checks and constraints](validation/iphone-pairing.md).

## v240 · Camera links and device identity

A fixed public path and query load the static application even when a previous offline worker has cached its root. Only the fragment carries an expiring public invitation. The sheet clears the location before asynchronous validation, checks the reference and both P-256 points, and never navigates to a scanned target. The private path carries the short reference and expiry, accepts only the current origin, and waits for the user to claim the invitation. The desktop enforces the original lease and the device owner still approves binding and individual delivery. No subscription or encrypted receipt travels in an invitation URL.

[Home Screen Web Push](https://webkit.org/blog/13878/) requires a user gesture. A browser landing provides an explicit copy action. Scanning inside the installed application skips the handoff. The two paths are tested separately with local camera frames and synthetic permissions.

The optional Tailscale lookup uses the platform client with a time and output limit. It resolves the current untagged user by an exact decimal ID and checks the device DNS suffix, online state and certificate domain. A successful check cannot establish reachability or issue a certificate. The operator configures [Serve](https://tailscale.com/docs/features/tailscale-serve) independently.

The mobile worker verifies all six offline responses against SHA-256 values generated from the final bundle, including the rewritten HTML. If a rollout mixes versions or an asset is unavailable, installation discards the candidate cache and leaves the previous worker active. The public camera navigation reuses the verified home document. The URL and fragment never become cache keys. No automatic reload interrupts an active pairing.

## v239 · Short references for encrypted pairing

The [desktop and phone](validation/iphone-pairing.md) calculate a 12-digit reference over the complete invitation or ciphertext using the same domain-separated SHA-256 input. The first six digest bytes map to separate decimal ranges for the two directions. These numbers identify pending packets. They never replace the ECDH exchange, HKDF, authenticated encryption or manual review.

The private listener checks the configured origin and identity. A separate random 256-bit HttpOnly, Secure, SameSite=Strict cookie binds the second handoff to the first. Lookup admits at most 12 attempts in a minute. A consumed invitation cannot be claimed again. Three wrong receipt attempts invalidate it. The process drops temporary state on cancellation, expiry or a session change. The public client has no network path for pairing. Its camera starts after a click and the [QR library](https://github.com/paulmillr/qr) decodes frames locally. Builders carry its MIT notice.

## v235 · Evidence and invalidation

A bound strategy detail request checks the account and selection revision before and after the read. Its application service receives only the saved-list and saved-by-ID methods. The domain compares unique observations using exact decimal units and never guesses an option series from the underlying. The shared protection check indexes recent executions by broker and client references, rejects conflicting aliases and checks funds timestamps before considering any earlier action accounted for.

Account change broadcasts carry one invalidation marker. Queries against the server resolve concurrent responses. A failed phone turn requires a new user question and its exact prior terminal request ID. Starting a new chat consumes the same grant and carries no prior content. A lost start acknowledgement cannot trigger a second launch. [Protocol changes](api-catalog.md) and [tests](validation/remaining-verification.md).

## Mobile contracts and user actions

Design v233 covers 117 requirements. The [Hub](local-hub.md) selects one profile and checks its environment without copying credentials. The desktop listener owns pairing, grants, revisions and revocation. The phone listener has six narrowly typed POST operations, a separate session and an exact static file list. The application binds research and costs to the current selection and aborts work on revocation. Client-generated request identifiers are scoped to that grant. The phone reads the latest known turn without issuing a second model request. A cost view discards stale or cross-symbol data and rechecks the authorized journal every five seconds.

A single microphone action starts recognition. Only final text passes to the controlled textarea. Backgrounding, cancellation and disabled controls stop the active session. Browsers own device permissions. The two mobile builds cache only static assets. User-approved iPhone delivery uses a separate short-lived pairing flow, one recipient, one visible notice and a fixed message. The Web Push worker ignores any payload text. See [evidence](validation/mobile-hub.md).

2026-12-16 · design v232 · S277 and S278. The [design](agent-design.md) covers 114 requirements. The [acceptance matrix](agent-requirements.json) records 100 verified, 12 implemented and 2 blocked. Dated sections describe their respective versions.

## Conversational research and per-stock cost

`scripts/deepseek-workbench.mjs` resolves an opt-in profile. `apps/api/src/standalone-runtime.ts` passes the selected model secret into the model runner. The macOS launcher uses a fresh environment, runs the installed Node binary and reopens Chrome with the local origin. Research and PAPER data remain in separate stores. The PAPER profile denies LIVE, unrestricted amendment, conversion and unattended activity.

`research_market.companyBrief` accepts a stock and report view. CIK hints require issuer verification. Ambiguous periods and amendments fail closed. Index and XBRL observations are reused within a request. Only completed read-only company lookups can be reused within a turn. The final permitted DeepSeek call can be reserved for prose. A length-limited turn never inherits an old answer. `research_market.ibkrOptions` is session-bound, requires three scopes and returns typed observations. Disconnection aborts pending reads.

`assess_position.showStockCost` carries a symbol and local-display marker. The human browser separately reads the current account selection, matching ledger version and eligible saved observation. Receipt previews bind the exact input and revision. A separate explicit mapping choice may confirm the single next ledger revision. If it fails, the receipt remains saved and requires review. No automatic replay follows. Confirmed long-option debit, credit and fees affect P immediately. No fair-value mark enters cash.

[Usage](deepseek-workbench.md) · [Evidence and limitations](validation/conversational-research.md)

## Previous records

S275 persists the first unmatched lookup and a constrained detail result. UNMATCHED is a non-reviewable projection of a previously acknowledged record. An unchanged miss leaves its revision intact. A matching snapshot clears the gap even if the older receipt has the same fingerprint. A status returned outside the order list is advisory. The separate reader checks identities and quantities through a GET-only transport after Gateway authentication.

S274 projects a legacy acknowledgement with an Inactive receipt to INACTIVE outside the reviewable union. The optional detail GET uses the existing account permission and a validated order ID. Only matched fields are retained. The receipt fingerprint keeps its prior shape when there is no detail. A later working snapshot needs complete quantities and positive remaining size. Terminal observations and known fills retain their existing checks. See [PAPER readback](validation/ibkr-paper-orders.md).

S271 parses one broker outcome with Zod before saving it. Conflicting identifiers, unsafe numeric IDs, mixed errors, repeated warnings and ambiguous replies to a decline stay pending reconciliation. A bare order ID cannot establish a fill. A cancellation response must match the source order. The simulated desktop exercise also covers contract selection and an extra warning.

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

## Compatibility model API

The 19-line pi-runtime.js supplies catalog, environment and optional Agent injection to compatibility-runner.ts. compatibility-turn-input.ts validates and copies full SDK history and captures tool definitions; compatibility-tools.ts validates results and discards late progress. Shared native model streams and event relay retain budgets, usage, cancellation and persistence ordering. AgentSession remains the primary runtime with all native settings. The S109 bounded redactor preserves schema property definitions only in system tool declarations, while ordinary data retains secret-field redaction. Sensitive-named schema literals are checked before SDK creation; the SDK still owns complete schema semantics. See [S109 validation](validation/model-schema-redaction.md). See [S108 validation](validation/compatibility-runner.md).

## Optional legacy transport and lifecycle

The legacy host has four typed adapters: compatibility-task-host, compatibility-http, compatibility-lifetime and scoped-record-repository. They receive named ports, capture kind grants, bound and validate requests, and drain work before awaiting service then ledger disposal. Failed registration also cleans up. The main Hono route and model task paths remain separate from legacy execute. See [S110 validation](validation/optional-host-adapters.md).

## Runtime and module ownership

The primary path is React/Vite → Hono route → named application service → domain and repository/provider ports. `TradingService.dispatch` has been removed. The retained `execute` facade serves historical adapters only; current task, HTTP and React flows do not call that generic compatibility boundary.

| Owner | Main code | Responsibility |
|---|---|---|
| Browser features | `apps/web/src/features/chat`, `positions`, `inbox` | Conversation, fixed-snapshot holdings and human decisions. Research, strategies, backtests, Arena, prediction and settings are secondary entries. |
| HTTP and sessions | `apps/api/src` | Authentication, input parsing, CSRF, explicit application calls, error projection and event delivery. |
| HTTP host lifecycle | `apps/api/src/bootstrap.ts`, `server-maintenance.ts`; `packages/infrastructure/src/web-assets.ts` | Listener, asset snapshot, serialized timers and shared cleanup; no broker-write capability in maintenance. |
| API composition | `apps/api/src/composition-root.ts` | Seven named capability groups with typed inputs and separate human order ports; legacy host selection is 39 lines. |
| Agent integration | `packages/agent-runtime/src` | Official SDK session orchestration, validated model protocol, turn input/tool registration, lifecycle, model streams, tool execution bridge, history preparation, session management, event relay and IPC lifecycle. |
| Applications | `packages/application/src` | Task composition, orders, jobs, strategy versions/monitoring, research and notification management. |
| Pure domains | `packages/domain/src` | Pricing, Wheel, risk, rule execution, financial arithmetic and transitions. |
| Persistence/providers | `packages/infrastructure/src` | SQLite adapters, bounded read transports and a separately authorized PAPER order gateway. |
| OS/resource permissions | `packages/permissions/src` | Independent file/process/network grants and protected native-history paths. |
| Remaining JS | `packages/trading/service.js`, `apps/trading-agent/runtime.js`, the 49-line server and 39-line API host adapters, compatibility entry points and the 58-line `pi-session-runtime.js` path/catalog adapter | Explicit migration debt; native session orchestration is now typed, while the full application still has JS composition and legacy imports. |

HTTP bootstrap validates listen/settings inputs, binds loopback and retains asset bytes. Maintenance schedules a new tick only after the previous one settles. Close callers share one promise; request abort, listener/maintenance drain and host release are ordered. Missing assets/listen failures clean up the owned host; cleanup errors are reported. No order approval or submission port enters maintenance.

The API composition root selects only the capabilities each binder uses. The ledger mapping reads through the existing zod ledger-view contract before scalar conversion; unavailable optional research services return a named 503 error. Source failure preserves account snapshots, while cancellation remains an error. Transport traceId remains metadata, and order business events now persist the chosen task/trace plus request ancestry; the client order reference is unchanged by tracing.

Legacy capability assembly now lives in `packages/infrastructure/src/compatibility-composition.ts`. It takes narrow typed services, separate human order ports and only two contract lookups. The existing compatibility boundary still checks all 122 mappings, identities/scopes and audit. Monitor transport shapes are parsed before the typed use case. The host logic is now typed in `trading-host.ts`, with an 11-line compatibility constructor supplying configuration/schema, registry and public-error adapters. Order and simulation hosts are also typed; E01 is verified for the primary typed paths, with the remaining JS kept at explicit compatibility boundaries and tracked exit plans.

Strict TypeScript and `noUncheckedIndexedAccess` cover the new typed trees. The architecture checker rejects forbidden dependency edges and cycles, including type-only edges, and reports zero direct whole-service constructor injections. Its declared scope is narrower than the entire legacy repository; passing it does not complete E01 or prove runtime isolation by itself.

## CLI host

The 40-line terminal adapter supplies official entry and host ports to the typed CLI. A command union validates arguments before runtime creation; infrastructure owns exclusive config initialization. Native arguments and exit codes remain, with shared tool grants and narrow output schemas. Serve owns its signal listeners and coalesces cleanup; model and CLI have no confirmation command. See [S102 validation](validation/cli-host.md).

## Standalone application startup

The 16-line legacy entry supplies official SDK/schema factories to a typed composition root. Infrastructure validates/canonicalizes home and source paths, preserves data and derives isolated computer defaults. Config and computer policy resolve before ledger/runner/service acquisition; the existing resource owner remains responsible for close ordering and failure cleanup. Caller-supplied runner/providers/clock remain unchanged. See [S101 validation](validation/standalone-composition.md).

## PDF research inputs

The Hono library port injects `readPdfText` into asynchronous file import. A fixed sandbox child accepts base64 over stdin and returns a validated page extraction; errors and limits stop persistence. Original PDF bytes/hash are separate from extracted text. List projections omit body/page content; task projections retain only scoped text and source metadata. React uses the existing research library and original-file download. See [validation and limits](validation/pdf-research-import.md). No new model tool or execution permission is added.

## Supplier option metrics

research_market.options reuses the market read port. A typed metrics adapter separates native IV/Greeks from local valuation, quote/trade times from calculation times, and OI data dates from retrieval times. Optional metadata is an exact-identity join against one bounded GET page at a fixed Paper-domain path, with independent credential references; it adds no broker execution port. React renders the result in research and CC/CSP cards, preserves source cursors and clears edited or revoked results. See [configuration](provider-setup.md) and [validation](validation/supplier-option-metrics.md).

## Concentration and rebalance research

The portfolio brief presents validated currency/source-symbol concentration. A positions secondary workflow calls the existing research_market task with only compute permission and explicit scenario inputs. Application and UI share the rebalance report schema: exact amounts, quantity deltas, fees, cash and weights must reconcile. Legacy provenance/original holdings remain unknown when absent. Reports are research-only and are cleared on input, permission or context changes. Repeated underlying/ETF exposure and FX-normalized risk remain incomplete. See [validation](validation/portfolio-rebalance-workflow.md).

## Pure domain boundaries

Wheel, pricing/IV, risk, ledger assignment and order transitions use explicit values and domain-only imports. HTTP/schema validation, SDK, clocks/IDs, database and provider I/O stay in outer layers. CI refuses common ambient effects; independent frozen-input tests run all domain modules without application dependencies and compare outputs across three timezones. This does not substitute for authenticated human order confirmation. See [A04 validation](validation/domain-isolation.md).

## Prediction activity

Provider adapters normalize source statistics with explicit unknown units and times. A pure domain ranks a returned page; application projection validates source/market identity and embeds the board in research_prediction. React switches views locally; legacy predict.board reuses the projection. Non-trading metadata time is separate from quote asOf. No execution authority is added. See [S104 validation and remaining source gaps](validation/prediction-activity.md).

## Native child bridge

A 30-line Node adapter supplies process IPC, disconnect events, IDs and selected credential-presence checks. The typed child validates messages, owns pending calls and cancellation, and retains a closed-input/history guard until shutdown. The parent dispatcher keeps budgets and domain execution. Literal support-file sandbox grants preserve application-source isolation; no active-tool replacement or human approval port is introduced. See [S103 validation](validation/native-child-bridge.md).

## Official native entry

`createNativeLaunchPlanner` validates the selected deployment values, constructs resource/network/environment grants and invokes the unmodified official CLI. The permissions layer owns DNS resolution and process groups; `runNativeProcess` consumes error/close before callbacks and removes owned listeners. `runNativeTrading` holds only launch/tool/configuration capabilities, closes acquired proxies on every failure path and aborts pending IPC work. The JavaScript wrapper supplies paths and the official schema adapter. Stored metadata is preserved and malformed settings are not overwritten. See [S099 validation](validation/native-launch-lifecycle.md).

## Personal options ledger

`OptionsLedger` composes a narrow repository with clock/ID/hash ports. Pure domains retain personal USD N/P/Q and assignment rules; zod discriminates commands and checks persisted input. `SqliteOptionsLedgerRepository` retains v2 data/history/outbox tables and atomic writes, preserves unknown existing metadata, and refuses corrupt state without replacing it. The eight-line legacy export loads the typed host. `packLedgerPackage` compiles ledger-only transitive modules to a self-contained JS archive with zod; no workspace siblings or TS loader are required. See [S098 validation](validation/typed-options-ledger.md).

## Ten model-visible trading tasks

The unique registry uses [trading-tasks.ts](../packages/contracts/src/trading-tasks.ts) and the [task composition](../packages/application/src/trading-tasks.ts). Eight task families receive specific domain ports. Neither a generic operation string nor confirmation/submit capability is exposed.

| Task | Purpose |
|---|---|
| `research_market` | Sourced research, explicit quantitative calculations and allowed documents. |
| `assess_position` | Wheel state, cost definitions and risk/coverage checks. |
| `suggest_cc_roll` | Compare covered-call hold, close and roll scenarios. |
| `suggest_csp` | Cash-secured-put obligations, reserves and coverage. |
| `design_strategy` | Clarify constraints, preview and explicitly save a strategy version. |
| `backtest_strategy` | Execute explicit historical assumptions and optionally save the run. |
| `draft_order` | Create/amend an unsubmitted order draft or preview. |
| `reconcile_account` | Compare fixed snapshots; never post ledger corrections automatically. |
| `research_prediction` | Research events, rules, outcomes and order-book data; never place bets. |
| `prepare_portfolio_brief` | Produce an authorized research brief with accounts/currencies separated. |

Ten is the trading-task count. Official native tools such as `read`, `bash`, `edit` and `write` are additionally visible when their independent grants are enabled. The legacy catalog's 72 historical model flags are not the current registry.

Every `TaskResult` is discriminated by `task` and includes `taskId`, `generatedAt`, `status`, `sources`, `missing`, `warnings`, `nextActions`, `effects` and `submitted: false`. Status is `COMPLETE | NEEDS_INPUT | PARTIAL | BLOCKED`; task completion is not order execution. Bounded model presentation records omitted paths and preserves full task details. Only validated task results become factual UI cards; model prose and arbitrary Shell output cannot manufacture such cards.

## Request, record and version boundaries

Hono validates path/query/body inputs with zod. Application adapters validate persisted records and provider responses; legacy envelopes intentionally preserve additional metadata where needed rather than rewriting historical data. Unknown input keys, non-finite numbers and malformed units/identities are rejected at the relevant strict boundary. Remaining migration gaps are tracked under E03 rather than assumed covered.

| Record/boundary | Identity and behavior |
|---|---|
| `taskStrategyHead`, `taskStrategyVersion` | Stable strategy identity and immutable version, parameter sources and private scopes. Head/version update commits together. Preview does not save; saved does not mean running. |
| `taskBacktestRun` | Strategy version, requested and executed assumptions, series manifests, input/output hashes and sources. Saving is explicit. |
| `ledgerAccountBinding` | Symbol, explicitly selected account/currency, exact ledger revision and human binding revision. Missing identity is not filled with a default. |
| Existing order records | Canonical discriminated state with a compatibility projection; read adaptation does not resubmit or rewrite history. |
| Chat jobs/events | Stable job/turn IDs, request idempotency/input hash, lease/version fencing and ordered server cursors. |
| Notification retention | Versioned policy plus exact notice IDs/revisions, prepared timestamp and a five-minute apply window; archive/restore keeps original content. |
| Private research memory | Human-maintained preference version; explicit per-turn selection before model projection. A preference is not execution authority. |

Business SQLite contains optimistic records and append-only operation/events. Same-database state transitions and their audit/event effects are transactional. Network calls are outside database transactions. The original ledger has its own SQLite database; its outbox projects into business events with stable identities and dedupe. This is recoverable eventual consistency across databases, not an atomic distributed transaction.

## Business service composition

Research/account, workspace/monitoring, and conversation/job assembly each have a typed infrastructure module with explicit input and return ports. The shared provider port accepts only enumerated read operations. Native session methods remain bound to their original runner, while per-turn tool creation stays at the host boundary. Dynamic account allowlists, source limits, cancellation signals, domain rules and storage adapters retain their earlier behavior. No module receives the entire TradingService or adds an approval capability to model work.

The typed trading host explicitly assigns each assembled service and owns capability reports, background wiring, close and model-grant guards. Native scope validation precedes lazy task creation, and issued tools recheck closing. Legacy provider operation names are parsed against the read-only union. Disconnected ledgers fail explicitly. The host directly uses typed task assembly and receives `TaskToolDefinition[]`. Shared contracts describe task context, options, text output, TaskResult/error details and inventory; the existing registry/native checks continue to validate runtime values. Only createTools/inventory are injected from the agent adapter. Native definitions remain separate.

## Runtime ownership

`createRuntimeResources` takes typed factories for ledger, runner, service and initial projection. Ownership transfers only after a factory returns. Failed startup drains acquired resources service → runner → ledger; all cleanup attempts run and original/cleanup failures remain inspectable. Concurrent close shares a Promise installed before cleanup starts. Factories must clean partial allocations before returning; TradingService now closes its newly acquired store if later assembly fails; a supplied store remains caller-owned until construction succeeds. Allocation inside the store constructor before it returns is not covered by that outer guard. Standalone configuration/path glue and resource factories are now typed; historical migration checkpoints remain in their validation files.

## Conversation and native Pi behavior

`ChatJobService` commits a request-bound job before model work begins. Reconnect uses read-only ordered event replay rather than resending the prompt. Jobs bind their human identity and original scopes; explicit recovery can renew read ownership or mark an interrupted job, but does not restart a model turn or submit an order. Late workers are fenced after cancellation/recovery.

The original SDK `AgentSession`, `SessionManager`, Core and ModelRuntime remain. Native JSONL owns context; export preserves bytes, branch creation follows official SDK ancestry, and absent history is not created merely by viewing it. Legacy import validates/redacts the complete batch before beginning import; SDK multi-entry writes are not represented as an atomic transaction. An unresolved final tool batch can receive an UNKNOWN interruption marker, never an automatic replay or a guessed execution result.

`prepareNativeTurnInput` checks the 1 MiB UTF-8 message budget, legacy-array and scope envelopes, image/model compatibility, callable callbacks, bounded tool definitions and forbidden/duplicate names before provider work. Schema envelopes retain object keywords and nested values; the original SDK owns inner schema semantics. Parsed metadata/arrays are copied, not deeply frozen. `nativeToolsForTurn` uses the shared file-read/file-write/Shell grant mapping; broker scopes do not confer computer access. All scopes and native definitions remain.

Model-stream, tool-bridge and event-relay modules have separate bounded ports. They enforce call/output budgets, cancellation and public failures. AgentCore awaits event persistence; cancellation releases the wait without claiming rollback of an already-started persistent action. Incremental UI events omit partial-message/reasoning payloads; original final-event semantics are retained. Usage snapshots are copied, and displayed monetary/token observations are not guarantees of provider billing accuracy.

`native-session-runtime.ts` now owns actual SDK orchestration. Its injected configuration, filesystem and computer-tool ports do not carry TradingService or broker approval. The JS entry only supplies explicit paths/catalog/schema-file access and the preserved loose legacy-import callback. Model requests, assistant messages and twelve stream-event variants are validated after bounded redaction against the pinned protocol contracts. Unknown provider metadata is retained. Boolean JSON schemas are normalized to equivalent object forms at the SDK boundary because the pinned validator rejects primitive WeakMap keys; original caller definitions are unchanged. This does not replace historical JSONL validation or claim every legacy message is migrated.

`createNativeTurnLifecycle` owns the timeout, external cancellation listener, first failure, SDK session and event subscription. Pending creation remains observed after cancellation; late sessions are aborted/disposed rather than activated. Close is idempotent, unsubscribe failure still attempts disposal, and the host releases its busy lock in an independent finally block. This resource cleanup does not roll back initialized history or persistently completed work; it never replays a tool or resends a prompt.

Official settings remain configurable through the pinned SDK schema, including resource discovery, compaction, retries and thinking. The independent native entry retains TUI/Print/JSON/RPC, extensions, MCP, skills, templates and commands. Its session/resource/auth directories are separate from the Web entry. Web resource loading validates explicitly allowed paths; executable native resources continue through the isolated native entry.

## Multi-asset backtest workflow

The existing task accepts optional `seriesDeclaration` only alongside supplied series; source/currency/total-return basis remain unverified user declarations in requested parameters and archives. `BacktestFields` supports configured history or bounded three-column pasted data without filling or sorting. `PortfolioBacktestReportSchema` validates the detailed presentation, and React exports all trades separately from pagination with escaped textual metadata. Costs, date coverage, adjusted units and execution timing are visible; computation still uses the pure original engine. Preview is nonpersistent, saveRun requires portfolio scope, and neither owns execution authority. See [F22 validation](validation/portfolio-backtest-workflow.md) for 1039 tests and actual browser CSV readback.

## Research portfolio allocation

`design_strategy` now returns optional `researchAllocation`, a strict READY/NEEDS_INPUT union. Existing archived results without it remain valid. The pure domain calculates budget rows using exact decimal ratios and largest remainders at 0.01 research-budget units. It requires explicit budget/currency/risk/limit and exact positive weight totals, retaining exclusions and refusing silent normalization. Amounts are not trade quantities or broker currency instructions. React displays sources and constraints; proposal metadata never becomes approval. Preview remains nonpersistent and explicit saving creates an immutable stopped strategy version.

[1031 tests and F21 browser acceptance](validation/research-allocation.md) cover clarification, conflicts, exact totals, hidden results and saved-version behavior.

## Application configuration loading

The typed loader validates persisted and override operands separately before spreading. Allowed root/pi/execution keys derive from the deployment schema and are checked before JSON projection. Only pi and execution merge one level; all other sections replace. The existing resolver owns final field/native-schema validation. Invalid layers fail before resource acquisition, with generic errors and no configuration writes. JSON value limits do not constitute a file-read byte limit. See [configuration validation](validation/application-config-loader.md).

## Execution host compatibility

`TradeFlow` and `PaperExecution` now live in typed infrastructure modules and are re-exported by their legacy paths. The main host creates these exact classes directly. Order methods preserve their original application/human delegation and legacy status projection. Simulation preserves instance-owned bound method closures and config metadata; conditional assembly gets only validation and preview callbacks. Existing money, state, transaction, approval and reservation rules are unchanged.

## Independent permissions and order confirmation

File read, file write, Shell, resource directories, network targets, broker read access and broker execution are separate grants. Native tools run in their configured sandbox; private business data, confirmation credentials and broker endpoints cannot be accessed through a fallback unsandboxed tool. Model-provider credentials are held separately from broker credentials and human review state.

The [order contracts](../packages/contracts/src/orders.ts) and [state transitions](../packages/domain/src/order-state.ts) represent missing-input, preview, submission, broker warning, acknowledgement, partial/full fill, cancel, terminal and unknown-result cases. The legacy stored status and canonical UI state are not interchangeable.

Only a person in the authenticated interface clicks **Human in the loop**. A one-use challenge is bound to the human session, action, frozen order version and expiry. Editing invalidates prior review; new broker warnings require new human review. The server commits submission state before transport and queries/reconciles unknown outcomes before considering any further action. No task, native tool, background job or chat phrase can stand in for human approval.

Broker execution is limited to independently configured IBKR **PAPER** and DU allowlists. LIVE remains unauthorized. Local simulation uses a separate application, risk reservations and confirmation path; it is not an IBKR Paper account. Transport/schema tests with fake gateways do not constitute real broker verification.

## Financial and research semantics

Wheel calculations retain N/P/Q/C and distinguish personal cost from broker tax cost. P uses confirmed same-symbol option cash flows; C is defined only when Q is known and positive. Covered-call strikes are compared strictly against the pre-new-premium cost. Cash/share coverage includes verified multipliers, deliverables, existing obligations and reservations; unknown cash basis, fees or currency remain explicit missing data.

BS/CRR, IV, Greeks, scenario and portfolio calculations remain deterministic domain functions with explicit assumptions. Provider values preserve source, units and timestamps; estimates are labeled separately. Financial/price comparisons keep report periods, dates and currencies separate. Compounding is an explicit fixed-rate scenario with independently recomputed annual cash flows and optional prior-result comparison, not a posted ledger return.

Four strategy categories and thirteen templates compile accepted rules. Events preserve availability/publication/occurrence times and dedupe identities. Rule backtests use supplied trading sessions and explicit fill/cost/corporate-event assumptions; uploaded data is not relabeled as independently verified market data. Saved versions, runs and manifests remain inspectable. Arena compares saved runs on explicit common dates, keeps missing valuations unknown and records following as a local research preference rather than funded copying.

Read-only providers use fixed-host GET transports with deadlines, response limits, identity checks and per-source control. Account allowlists are checked before reads. Exact option selection resolves ambiguity rather than choosing the first contract. FMP/Alpaca, IBKR read and Kalshi/Polymarket adapters are present; real sources, subscriptions and complete field coverage require their own evidence. Configuration is not a verified connection.

## UI and local personal features

Conversation is the default primary view; holdings brief and inbox are the other two. Research, strategies, backtests, Arena, prediction and settings are secondary controls, not twelve primary API-console tabs. Arena now appears even before a conversation exists, while its private-scope gate remains. The research workspace unmounts when conversation/account/scope identity changes so stale results cannot enter another context.

Research status display combines authoritative HTTP job metadata with validated persisted lifecycle events. Only status/failureCode are projected, and an observation must be newer than the metadata cursor; terminal HTTP metadata wins. Context/scope changes clear old observations. Model text and tool results cannot set the label. Cancel/recover inputs, revisions, leases and action controls still use HTTP metadata, with no extra network calls or approval state changes.

Designed components display actual task results, sources, missing inputs, financial tables, charts, comparisons, Wheel scenarios and order previews. UI history reads do not rerun research. Human-managed memory is selected by exact version per turn and projected temporarily; deletion clears active preferences without claiming erasure of old answers or backups. Share previews are explicit, versioned, expiring loopback-served snapshots rather than automatic public hosting.

PNG/JPEG/WebP/GIF image inputs share bounded validation and preserve original bytes; GIF support does not guarantee frame-by-frame interpretation. PDF remains incomplete. Personal capability reports expose loaded configuration/limits without credential values or endpoint/account details. Languages, PWA/voice, all multi-account/multi-broker journeys and other BOBBY items remain individually tracked rather than implied complete by this list.

## Notification delivery and retention

`GET /api/inbox/notifications` returns only unique IDs/read state for optional desktop polling. Explicit page-lifetime enable seeds an existing-notice baseline, then polls every 30 seconds within a 200-row window. OS messages contain generic text and opaque tags. Permission/read/display failures, late responses and bounded-memory limits stop delivery; display counts are attempts, not receipts. Browser throttling and window gaps can miss notices. Actual OS/remote delivery is not yet verified.

Notification views use server-side filtering before 50-item UI pagination. A persisted boolean hides titles/bodies from the DOM. Active and archived views support mark-read and versioned restoration. Retention defaults to indefinite; optional 7/30/90/365-day rules measure read notices' database last-change time in UTC. Saving a rule does not schedule cleanup. A human previews at most 100 exact IDs/revisions and explicitly applies that batch within five minutes. Revisions, eligibility and policy are rechecked; audit failure rolls back all local changes. Archiving is reversible and does not delete notification content, orders, ledger entries or backups.

## Background operation

Strategy monitoring has explicit human start/pause/resume/end/replace-snapshot controls, configurable leases, quotas, polling and backoff. It can emit notices or incomplete PAPER drafts; submission still requires the separate human UI. Stale/static data produces waiting states rather than fabricated refreshes. Prediction-price alerts bind platform/event/outcome/selected quote, source timestamp, payout-price units and timezone; evaluation state and deduped notification commit together.

Notification retention currently runs only when requested by a person. No background archive worker or remote push service is claimed. The main server must be running for its configured local monitoring loops; a closed browser has no page-lifetime desktop delivery.

## Validation and implementation sequence

- Run `npm test`, `npm run check` and `npm run build:web` for relevant implementation changes, plus isolated browser flows. `check` includes types, architecture, design integrity, lint and formatting.
- `check:design` audits all 114 declarations and evidence integrity. `check:complete` returns 0 only if every mandatory declaration is VERIFIED with valid evidence; valid-but-incomplete returns 1, invalid evidence/configuration returns 2. The checker does not execute behavioral evidence or prove external integrations.
- `AGENTS.md → agent.md` requires a full start/end audit and truthful state updates for every development task. Verifying that protocol and its current tests does not promise compliance by every future invocation or launch a background rewriting agent.
- The historical [execution-host validation](validation/execution-host.md) records 1013 full tests, 63 focused tests and an isolated SDK/browser research flow. The earlier [task factory validation](validation/task-host-composition.md) records 1011 full tests, 71 focused tests and isolated SDK/browser checks. The earlier [typed host validation](validation/trading-host.md) records 1011 full tests, 58 focused tests and isolated SDK/browser checks. The earlier [business service composition validation](validation/service-composition.md) records 1007 full tests, 67 focused tests and isolated SDK/browser checks. The earlier [runtime ownership validation](validation/runtime-resources.md) records 1001 full tests, 20 focused tests and isolated SDK/browser checks. The earlier [compatibility assembly validation](validation/compatibility-composition.md) records 991 full tests, 64 focused tests and offline SDK/browser checks with old primary-path dispatch disabled. [HTTP lifecycle validation](validation/server-lifecycle.md) remains its earlier checkpoint. [API composition validation](validation/api-composition.md) remains its prior checkpoint. The [status-display validation](validation/turn-status-display.md) remains its earlier behavior record. The queued-label gap noted in [SDK orchestration validation](validation/native-session-runtime.md) is fixed; remaining JS migration and broader stream/API acceptance stay tracked. [Lifecycle validation](validation/native-turn-lifecycle.md) retains its cancellation and late-session evidence. [Native input validation](validation/native-turn-input.md) retains its separate boundary tests. The [navigation/checker validation](validation/navigation-and-acceptance.md) records the separately accepted entry and governance conditions. See [notification retention](validation/notification-retention.md) and [native runtime history/events](validation/native-history-events.md) for their respective behavior proofs.
- Continue the explicit compatibility exit plans and incomplete personal journeys, then verify configured real providers/broker PAPER separately. Keep the [122-operation mapping](operation-migration.md), [70-capability mapping](bobby-coverage.md), native capabilities, original records and permission boundaries intact. The complete gate must remain nonzero while any requirement is incomplete.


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

## v236 · Contract activity and order evidence

A seven-day IBKR activity response can describe trades in the same direction without identifying the original order. [The response schema](../packages/contracts/src/ibkr-history.ts) keeps order submission and verification false. A missing array, nonzero service result, ambiguous direction, wrong identity or stale time window fails closed. The account and order are checked again before presentation. A reserved 15-minute interval survives cancellation, transport failure and restart in the same workbench. [Verification and limits](validation/ibkr-history.md).
