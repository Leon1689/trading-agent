# Notification delivery validation

2026-12-06 · design v43 · S080. Local fixtures; no actual OS grant or external push.


## Notification center and desktop delivery (2026-12-06, S080)

The React inbox now has all/unread/read filters, versioned mark-read actions, and a persisted boolean preference that removes notification titles and bodies from the DOM. This preference is a display control, not an account permission or deletion policy. Only the boolean is stored in browser storage; unavailable storage leaves the current choice effective and reports that it was not saved.

Desktop delivery is explicit opt-in for the current page lifetime. A narrow authenticated read endpoint returns at most 200 unique notification IDs and their read state, never titles, messages, orders or account data. The controller polls every 30 seconds after the initial baseline, skips existing records, remembers IDs for this page, and shows only a fixed generic OS message with an opaque tag. Refresh, logout or stop ends delivery, clears listeners and closes retained notices. No background push subscription, service worker, external account, permission auto-grant or model tool was added.

Strict TypeScript ports isolate browser permission, read transport, notification display, scheduling and state reporting. Revoked permission is checked after baseline and poll requests. Epoch checks discard late permission/read/display results; one read can be outstanding. Denial, unsupported browsers, read/display failures, a fully replaced 200-row window or 10,000-ID dedupe limit stop with explicit public states. Desktop handles are bounded at 40. The display count records attempts, not OS delivery receipts. Browser throttling, network interruptions and notifications outside the recent window can cause missed delivery; the inbox remains the record of reference.

927 full tests and 31 focused tests pass, with 342 checked TypeScript files, zero whole-service injections and a 207-module Vite build. Eight controller tests cover opt-in, cancellation, stale generations, permission revocation, dedupe, limits and synchronous/asynchronous display failure; API, rendering and display-preference regressions also pass. Actual Hono/React browser verification uses three synthetic notices: private content is absent after hiding, unread/read counts are 1/2 after marking one read, refresh retains the preference, and no polling occurs before explicit enable. Desktop and 390px screenshots are inspected without horizontal overflow. The fixture contains three notices and no chat/order records or model/broker requests. OS permission was not requested and actual OS delivery is not claimed as validated.

F31 moves from TODO to IN_PROGRESS: retention/cleanup configuration is still missing, remote delivery is unconfigured, and actual OS delivery remains unverified. Status is 32 VERIFIED / 62 IN_PROGRESS / 20 TODO, 82 incomplete. All 114 acceptance conditions, 29 trace rows, 70 BOBBY capabilities and 122 compatibility operations remain; the ten trading tasks, original Pi capabilities, independent grants, READ_ONLY defaults and per-action human PAPER confirmation are unchanged. LIVE remains unauthorized.
