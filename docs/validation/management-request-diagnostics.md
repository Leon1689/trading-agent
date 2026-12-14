# Management request diagnostics

S164 · design v125. A07 remains IN_PROGRESS. [Request flow](../request-diagnostics.mmd) and [worker flow](../worker-diagnostics.mmd).

Authenticated Hono API requests receive distinct host trace/request-task IDs. Response headers correlate with the existing JSON trace; caller headers never override identity. Request audit contains only registered route templates, methods, status, timestamps and an explicitly labeled SESSION_SELECTION/NONE context. Selection is not the operation's target or broker authentication; account environment is UNKNOWN/REQUEST_ONLY. Bodies, raw path/query values, credentials and upstream errors are not copied. Authentication/origin denials have response IDs but no private audit rows. Static assets have IDs without financial audit writes. Existing business JSON, authorization and task IDs remain unchanged.

TradingStore owns an instance-local AsyncLocalStorage scope. Existing appended events receive a parsed copied request envelope only while that scope is active; original task/run metadata is preserved. Concurrent requests are isolated, nested scopes restore their parent, and detached work loses the scope after the response. Detached jobs/streams use their own durable diagnostics. Transactions still roll their own state and audit events back.

STARTED storage failure prevents the operation. RESPONSE_READY means HTTP response preparation, not stream/job completion, execution success, broker commit or a global transaction. If completion audit fails after a business mutation, the original response is retained and x-trading-audit-status is incomplete. A successful mutation is not converted into a retryable error. The failed audit may have no terminal record.

| Owner | Contract and responsibility | Trust boundary |
|---|---|---|
| BrowserSessions / http.ts | Host/Origin/auth/CSRF, fresh response IDs and redacted error responses | Browser headers/body never create identity or approval |
| API request-diagnostics | Registered Hono route template, session-selection snapshot, response status | No raw URL, body, token or domain import |
| HttpRequestDiagnosticsSchema | Strict bounded envelope and response-status schema | No authority or business parameters |
| createHttpRequestAudit | STARTED gating, RESPONSE_READY and explicit incomplete outcome | Does not undo or retry committed operations |
| TradingStore | Per-instance async scope, cloned context and existing append transaction | No cross-request, cross-store or detached-context inheritance |
| Task/chat/worker owners | Existing task/run IDs, account evidence and durable lifecycle | Request metadata is an ancestor context, not a replacement |
| API composition root | Bind the narrow audit port to the same private store | No full runtime passed to route middleware |

Architecture allowlists add exactly hono/route for API and node:async_hooks for infrastructure; no wildcard module or forbidden API-to-domain dependency was added. Optional legacy compatibility transport/direct calls and full graph acceptance still need work; no claim of external-provider distributed tracing.

162 focused /1642 full tests passed (4 concurrency,0failures/skips),10 new behavioral tests. Coverage includes actual Hono routes, safe error matching, spoofed headers, secrets/body/query omission, selected-account UNKNOWN, start/end failure, streaming and static assets; real SQLite concurrency/copies/nested/detached contexts, two-connection reads and rollback. Initial tests found prepared headers discarded by direct Response.json and fixed response-stage binding. Test fixtures were corrected to existing account/settings contracts, and streaming route registration moved before router startup. Initial architecture rejection led to removing API→domain and explicitly declaring two exact modules. Three old full-suite assertions now distinguish new request audit from unchanged business events; zero model/order effects remain asserted. Original failed logs are retained.

Synthetic browser: first profile update committed; second injected VERSION_CONFLICT produced a visible trace matching the409 request audit. Reopening restored the committed value, not the rejected input. Request audit excludes profile text and upstream error content. Logout removed private DOM. Two screenshots inspected,390px document/300px error card; ledger unchanged,0orders, owned server stopped. The browser server loaded before the final non-API asset exclusion; profile behavior is unchanged and final asset exclusion has an actual Hono test. Existing English error prose remains a multilingual gap.

114acceptance texts/29traces/70BOBBY preserved;64verified/50incomplete. No real credentials, provider, account, device permission, submission, publication or overall completion claim.
