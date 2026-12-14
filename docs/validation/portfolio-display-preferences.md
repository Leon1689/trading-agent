# Portfolio display preference validation

2026-12-06 · design v17 · S054. Synthetic account fixtures only.


## Portfolio display preferences (2026-12-06, S054)

PortfolioBriefResult owns the primary portfolio's currency totals and expandable holdings. Expansion is a presentation preference, independent of read authorization, snapshot selection and amount privacy. Collapsing removes holding rows from the DOM; hiding amounts removes quantities/values/costs/account labels from result markup, suppresses sensitive notes/source text and disables result export. It does not clear authorized data from JavaScript memory or hide account selection controls. Re-expansion while hidden stays masked.

Only two boolean preferences are saved in localStorage: trading.amounts-hidden (existing key preserved) and trading.positions-expanded. No account IDs, holdings or money are stored there. Both false/true states survive refresh. Unknown stored values use explicit defaults; denied storage preserves the in-memory choice and tells the user it could not persist. Native keyboard buttons expose aria-expanded/aria-controls. On narrow screens, whole financial values stay on one line and the named, focusable table region scrolls internally; the document does not overflow.

751 full local tests,40 web tests,253-file TypeScript architecture with zero whole-service injections, strict types/lint/format and175-module React build pass. Browser uses actual Hono/task/adapters with synthetic broker responses: Enter collapses/expands; collapsed and hidden states survive reload, then expanded and shown states survive another reload. Hidden result DOM contains no DU1/1000/raw cost annotation and export is disabled; collapsed rows contain no TEST. Denied Storage.setItem shows both notices while the user's current selection remains effective.390px document fits; the final table uses nowrap and keyboard focus for internal scrolling. No model was needed, no real broker or order was used.

F59 is VERIFIED for its display/refresh/privacy acceptance; this does not claim that account providers or all portfolio analysis are externally verified.26 VERIFIED/59 IN_PROGRESS/29 TODO;88 incomplete. All114 original acceptance texts,29 trace rows,70 BOBBY capabilities and122 operations remain. Pi native capabilities, four base tools,10 trading tasks, independent permissions and interface Human in the loop are preserved. See validation/portfolio-display-preferences.md.
