# Option candidate screening

S174 · design v135 · 2026-12-11. F14 remains IN_PROGRESS.

The existing research_market input accepts optionScreening alongside options; screening without a query is blocked. No additional task or API route is introduced. Both market and compute scopes are explicit. The options-only path has no equity/news/account/model calls. Original manual option-screening calculations remain separate.

## Ownership and contract

contracts/option-candidate-screen.ts owns required rules and typed results. Rules have no defaults: maxPages1–5, maxResults1–100, maxQuoteAgeSeconds1–86400, maxRelativeSpread decimal0–2 with up to6 fractional digits, minOpenInterest up to24 integer digits, and openInterestOnOrAfter date no later than current UTC date. Existing options supplies symbol/from/to/right/limit/cursor.

application/option-candidate-screen.ts reads bounded source pages through a narrow port. Each page has at most query.limit rows (maximum100), total maximum500, with a30-second shared deadline and caller cancellation/current-context checks. No retries. Invalid first page fails; later page errors retain prior valid pages and disclose incompleteness. Source/mode changes, malformed or repeated cursors and complete-plus-cursor contradictions stop reading. The first raw page remains available as optionChain; normalized screening output preserves separate coverage and reasons.

OCC root/expiry/right/strike must agree with row and requested range. Exact strike comparison rejects near-equal decimal mismatches. Quote time must agree between row and supplier metrics, precede receive/current time and satisfy the explicit age rule. OI needs its own date and verified CONTRACTS unit. Missing dates/values, inconsistent feed/mode and conflicting duplicate rows cannot rank. Identical normalized rows including source clocks collapse; any conflicting observation excludes that contract. Greeks are not used for liquidity ranking.

domain/option-candidate-screen.ts computes 2*(ask-bid)/(ask+bid) using bounded decimal BigInt arithmetic. Positive uncrossed prices are mandatory. Thresholds and ranking use exact cross products, then descending exact OI and contract code; only displayed relativeSpread is approximate. Unsupported precision is disclosed, not silently rounded.

## UI and permission lifecycle

OptionResearchWorkbench asks for every rule, clears on input changes, aborts on close/unmount or revoked permission, and sends market+compute only when screening. The parent remounts workbenches on scope changes. Without compute, reopening can still use market-only raw research; the screening checkbox remains usable outside the disabled fieldset. OptionCandidateView shows coverage, source time/date, counts, ranking and excluded reasons in a horizontally scrolling region. Continuation reuses saved rules and explicitly represents only the later pages.

This is bounded research, not complete-chain certification, contract selection or executable quote verification. Indicative prices are modified. Currency, multiplier, deliverables, session volume and native Greek units remain separate unresolved evidence; source OI metadata has its existing bounded adapter coverage. Real subscriptions and external validation remain pending. No order, broker account or ledger-write capability is added.
