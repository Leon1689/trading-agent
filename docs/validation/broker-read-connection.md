# IBKR read connection control validation

S149 · 2026-12-09 · design v110. Independent SQLite/Hono/React environments with explicit synthetic provider fixtures. No user credentials, real accounts, models or orders.

## Implemented behavior

Human settings can inspect the configured IBKR read scope, check allowed accounts and connect/disconnect the application's shared broker read port. This is not Gateway logout, credential revocation, order cancellation, a PAPER execution switch, or historical-data deletion. The UI discloses these effects before the reviewed action. Existing deployments retain their read policy until an explicit disconnect. Execution ports and per-order human confirmation are independent.

The persisted connection record has a monotonic version. A connect probe uses only broker.accounts through the existing fixed provider operation; it does not temporarily open the normal read gate. On return, the application rechecks human scope, cancellation, version, configuration fingerprint and unique allowlisted account identity before transactionally saving the policy and metadata-only audit. Failed probes leave the old policy unchanged. Configuration changes suppress obsolete last-check observations. Last successful check is historical, not a heartbeat or authentication guarantee.

TradingHost supplies the wrapped read provider to research, tasks and background compositions. A disconnect blocks all new broker.* reads and returns an empty allowed-account list. In-process requests receive cancellation; their outputs are also checked after transport. Revision/configuration changes reject late results, including ignored aborts, cross-store disconnects and disconnect/reconnect ABA. Market/prediction reads retain their original backend; PAPER execution keeps its distinct port. Closed hosts reject late results without persisting a disconnect.

## Executed evidence

- Nine vertical tests: persisted policy/reopened store, new-read rejection, market delegation, protected order/approval records, stale response/cross-store/ABA/probe races, identity/mode/duplicate validation, independent human scope, failed provider probes, audit rollback, corrupt-record rejection, shutdown, real Hono cookie/Origin/CSRF/body validation, actual host capture, a fresh runtime and no model connection tool, SSR with no implicit grant/read.
- Nineteen focused tests also cover original service composition, dynamic allowlists and caller cancellation reason propagation. Full suite:1546 passed,0 failed/skipped. Build/type/architecture/lint passed; full check/design/strict completion logs archived separately. Completion remains exit1 because52 whole requirements are incomplete.
- Browser using one shared login: tab1 disconnect version0→1; tab2's old connect rejects BROKER_CONNECTION_CHANGED. Refresh then connect succeeds at version2 with synthetic source/account/time. Disconnect toversion3; stop and restart the actual service; UI rereads DISCONNECTED/version3. Ledger state unchanged, no orders; profile/memory retained. Desktop and390px screenshots inspected; document390px, dialog client/scroll352px.
- Initial full suite had two reference-identity assertions: raw provider object and original AbortSignal. The intended gate necessarily composes these. Assertions now prove the injected provider is still the backend, ordinary reads are delegated and caller abort/reason propagate, while disconnect blocks broker reads. Full suite rerun passed. The initial SSR assertion also matched explanatory text, corrected to test the actual private field label.

F45 remains IN_PROGRESS: local read connection control is not full broker onboarding or the remaining data lifecycle. Original114 acceptances and states preserved. Real broker/model integrations remain unverified; no actual repository staging, commit or push.
