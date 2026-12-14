# Wheel ledger cash precision and account-cost validation

S147 · 2026-12-09 · design v108. Independent temporary homes, Node 26.11.1, real SQLite/Hono/React and explicitly synthetic inputs. No real broker, model or device access.

## Problem and implementation

The previous epsilon parser accepted `1.00000001` USD as 100 cents. Summing individually safe integer-cent rows could lose a cent; a numeric dollar DTO can also lose the decimal cent even when multiplying it back by 100 appears to recover the integer. Modern export/import incorrectly applied the dollar input bound to stored cents.

`options-ledger.ts` now parses strict decimal dollars with BigInt, rejects extra precision and exponent notation, sums cash in integer cents, and checks both safe-integer bounds and the actual decimal representation of numeric output. Numeric DTOs and persisted schemas remain compatible for exactly representable amounts. v2 imports convert integer cents to decimal strings once and retain the supported input range. `OptionsLedger.change` validates aggregates inside the existing transaction before state, immutable history or event writes. Invalid values leave all three unchanged. Existing unsafe legacy bytes are preserved; no automatic repair occurs.

## Executed behavior

- `node --test packages/ledger/test/*.test.js packages/trading/test/ledger-bindings.test.js packages/trading/test/wheel-brief.test.js`: 77 passed. Exact cent parsing; sub-cent input leaves original bytes/history/outbox; 91 individually valid large cash records cannot overflow the aggregate; safe-cent numeric output loss is detected; full accepted amounts survive v2 export/import; malformed imported cents reject atomically. Existing Q=0, negative P/C, per-symbol costs, assignment stock fee separation and idempotence regressions remain covered.
- `apps/api/test/wheel-cost.test.js`: real persisted ledger → account binding → task → Hono, restart, actual-fee correction, stale mapping, rebind and cross-account isolation. No legacy dispatch or external transport is needed.
- Full project suite: 1529 passed, zero failed/skipped. Type check and frontend build passed. Final design/check/strict-completion logs are archived with S147; strict completion remains nonzero because 52 requirements remain incomplete.
- Browser: N=11000, Q=200, opening P=500; two contracts with total premium123.45/buyback20.10/fees1.35 yield P602 and C51.99. Correct fees to2.35 with preview/reason/source and human save; stale association yields unknown N/P/Q/C, explicit rebind yields P601/C51.995. Broker raw cost55 and cash5000 remain separate. JSON exports preserve original numbers. DU2 cannot use DU1 cost. Desktop and390px screenshots inspected; document width stays390.

## Limits and original requirements

This is a precision and local accounting-path improvement. Recorded cash values are user-confirmed inputs; it does not verify broker fills, unknown/missing fee provenance, all imports, or the complete fill/assignment/reconciliation lifecycle. Older low-level input defaults and historical provenance still need broader W07/W01 review. W01 remains IN_PROGRESS. Existing account binding is explicit and versioned, not an automatic multi-account ledger. W03/W04 resource matching, W05/W08 settlement/two-leg execution and real integrations remain separate unfinished work. All114 acceptance texts,29 source requirements and70 BOBBY rows are unchanged.

Initial test failures were fixture issues (blank-error compatibility, missing required config/token/fixture account list); corrected fixtures and failure logs are retained. No actual repository staging, commit or push.
