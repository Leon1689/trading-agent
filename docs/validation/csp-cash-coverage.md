# CSP cash coverage validation

2026-12-06 · design v32 · S069. Explicit synthetic financial inputs, actual local Hono/domain/React; no model or external account.


## CSP cash coverage breakdown (2026-12-06, S069)

F17 now passes its local personal-assistant acceptance. The existing suggest_csp task and explicit Hono route return a deterministic breakdown of existing puts across symbols, proposed puts, one buffer, total fees, required cash, remaining cash and shortfall, with currency and per-obligation provenance. The React card shows the cash definition and unknown inputs, a scrollable obligation table and JSON export. No new model tool or approval path is introduced.

With confirmed gross settled cash of 20,000 USD, existing and proposed obligations of 10,000 each, a 1,000 buffer and zero fees, required cash is 21,000, remaining cash is -1,000 and the explicit shortfall is 1,000: BLOCK. At 21,000 cash, the shortfall is zero, without granting execution authority. Available cash or unconfirmed cash does not receive another reserve deduction: remaining cash and shortfall stay unknown until the gross/reserved definition is reconciled. Future premiums do not contribute, and currencies are not converted or summed implicitly.

Existing as well as proposed puts now require verified standard deliverables before cash coverage can pass. Missing multipliers, currencies, obligation lists, deliverables, fees or buffer keep the relevant amount unknown. Identical obligation IDs are counted once; conflicting or cross-collection IDs fail. The former positive test lacked an explicit existing-deliverable confirmation; that fixture now declares its intended verified input, while new negative tests ensure missing confirmation cannot pass. This tightens an evidence gap without changing the confirmed Wheel formula.

Buffer and fee input text remains exact across the UI/task boundary instead of first converting through a JavaScript number. The task contract accepts existing finite numeric inputs and bounded nonnegative decimal strings up to six places. Domain arithmetic remains fixed-point. Existing totals and remaining fields are retained for compatibility; old history without the new shortfall field displays unknown rather than zero.

838 full tests, 76 focused tests, strict checks on 311 TypeScript files, zero whole-service injections and a 190-module Vite build pass. Seven new tests cover the task acceptance, exact decimal and non-100 multiplier cases, incomplete inputs, available/unconfirmed cash, future premiums, duplicate identities, UI input preservation and rendering. The browser uses actual Hono/services/domain/React with an isolated home and no model: deficit, unknown-basis and fully-covered cases all export their actual result, with submitted:false and no effects. The 390px viewport fits; no real broker or model requests occur.

The matrix is 30 VERIFIED / 61 IN_PROGRESS / 23 TODO (84 incomplete). F17 alone moves from TODO to VERIFIED; W04 account reconciliation, reservation coordination and other requirements remain independently incomplete. All 114 original acceptance conditions, 29 trace rows, 70 BOBBY capabilities, 122 operations, native capabilities and historical source text remain. Default READ_ONLY, UI-only PAPER Human in the loop and unauthorized LIVE remain. This version also completes the prior S068 source ID in the design front matter, without altering its immutable snapshot.
