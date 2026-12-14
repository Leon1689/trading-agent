# Opening cash-flow coverage and atomic import guards

2026-12-07 · S114 · design v76. Synthetic local tests; no external broker, model or browser operation.

## Input and accounting semantics

Optional position metadata, accepted by existing savePosition/proposal and version-2 import paths:

```json
{"openingCoverage":{"throughDate":"2026-10-10","scope":"ALL_OPTION_CASH_FLOWS_THROUGH_DATE","sourceRef":"reviewed-statement-1"}}
```

This is a user-recorded calendar-date boundary, inclusive, for all prior option cash flows of the same symbol in the personal USD ledger. It is not an account mapping or a broker completeness assertion. No holding asOf, zero net amount, receipt time or model guess can manufacture it. sourceRef is a reference string, not a verified uploaded document. Invalid dates, extra keys, empty references and cutoffs later than holding asOf are refused.

The guard detects any recorded trade with nonzero gross/buyback/fee components on or before the cutoff. It deliberately refuses a historical aggregate straddling the cutoff rather than guessing how to divide its later buyback or fees. Later-dated aggregate entries rely on their recorded date; they do not prove complete per-fill history. Legacy rows without metadata remain unchanged and explicitly unspecified, including zero opening amounts. Existing conflicts remain readable, are surfaced in the audit view and are not automatically repaired.

Ordinary old-form edits preserve prior coverage. Assignment and undo preserve it; assignment before the trade date is refused. Imports compare existing cutoff/scope/source and reject mismatches; successful identical imports remain idempotent. Transaction rollback retains all symbols, revision, history and outbox after a conflict. Draft creation and human approval revalidate before any confirmed write. No broker read, submit, cancel or additional model tool was added.

## Presentation and validation

The existing holdings ledger-binding panel displays cutoff, source and explicit unknown/conflict status. Hidden display suppresses source references and conflicting trade IDs. React uses shared contracts; the architectural guard caught and rejected an initial direct domain-type import, which was replaced without changing the guard. The current React panel does not yet edit this metadata or supply a correction preview.

- 49 focused ledger/binding/component-render tests passed, including 12 new tests.
- 1192 full tests passed; strict types, architecture (433 TS, zero whole-service injection), lint, formatting and production build (234 modules) passed.
- Fixed source/installation evidence is archived in knowledge-base S114. Static rendering is not interactive browser acceptance. The user requested code work while the existing microphone permission prompt remains unresolved; no browser workaround was used.
- All 114 acceptance rows and 29 original-request mappings remain unchanged. W07 moves TODO to IN_PROGRESS only; 38 VERIFIED /64 IN_PROGRESS /12 TODO. Strict completion remains exit 1.

## Still required

Stable real broker execution/assignment identity across imports, full opening per-event provenance, complete cash reconciliation, conflict inbox routing, human correction diff preview, dedicated coverage editing UI and real external/browser acceptance. Native capabilities and separate human-only PAPER execution remain unchanged. The S111 voice/PWA candidate remains uninstalled.
