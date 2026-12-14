# Read-only transport validation

2026-12-06 · design v11 · S048. Local fixtures only, no real model/market/broker connection or order.

- Full suite: 735 passed, zero failures/skips. Provider/service/transport targeted suite: 42 passed. Strict types, 222-file architecture with zero whole-service injections, lint, format and 167-module React build pass.
- Fixed GET hosts/relative paths, loopback IBKR gateway, redirects, input finite values and unknown sources are checked. Header credential echoes and their URL-encoded forms are redacted.
- A transport that ignores cancellation is bounded by the caller's deadline; late response bodies are cancelled. Queued cancellation never starts a fetch; other provider queues remain independent. A stalled streaming body times out without partial JSON escaping.
- HTTP failures and streamed byte-limit overruns dispose bodies and return safe error codes. Invalid, nonfinite and overly deep JSON are rejected. Existing provider and service behavior regressions pass unchanged.
- Browser: real Pi session plus synthetic two-step model executes real research_market and provider transport. Three fixed-host GETs use redirect:error; the synthetic quote is 123.45 USD and explicitly OFFLINE_TRANSPORT_FIXTURE. Reload/reselect restores the card; model calls stay 2 and GETs stay 3. At 390px document width is 390px.
- Old execute and CompatibilityBoundary.execute both throw in the browser fixture; the primary path remains functional. Pi native and independent permissions remain in full regression coverage.

Limitations: provider-specific configuration/normalizers still use JS. Network cancellation cannot be guaranteed for an implementation that ignores AbortSignal. No credentials/real feeds/PAPER environment were exercised; all 114 original requirements remain, with 23 VERIFIED, 57 IN_PROGRESS and 34 TODO. Complete gate remains 1.
