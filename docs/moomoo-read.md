# moomoo and broker read connections

S176 / design v137 / 2026-12-11. The application implements moomoo REST account, position and funds reads alongside the existing IBKR read adapter. This is not verified connectivity or authorization to trade.

Configure `providers.moomoo` in the existing deployment configuration:

```json
{
  "accessTokenEnv": "MOOMOO_ACCESS_TOKEN",
  "accountIds": ["<explicit raw decimal account ID>"],
  "fundsCurrency": "USD"
}
```

The placeholder must be replaced with the explicitly selected uint64 decimal string. No account is selected by default; no currency default is provided. Set the token outside chat/source control using an authorized local environment. This work did not obtain/read a user token. OAuth registration, PKCE consent, token refresh and revocation are not implemented. Request `trade:read` when completing a separately authorized OAuth setup; this adapter never calls a write path even if the supplied token has broader upstream permissions. Token permissions/region/environment are not introspected or verified by this app.

Only `https://webapi.moomoo.com` is used. GET `/api/v1.0/accounts/authorized_trd_accs`, GET `/api/v1.0/accounts/{rawId}/positions` and GET `/api/v1.0/accounts/{rawId}/funds?currency={explicitCurrency}` are allowed. Redirects fail, credentials remain in a Bearer header, bounds/deadlines/cancellation use the existing read transport, no retry. Each HTTP request has its configured deadline; these three sequential reads are not atomic. Response bodies/error details cannot expose the token. JSON source integer text is preserved for large IDs on the supported Node 26 runtime; unavailable exact text fails closed.

External application IDs are `MOOMOO-{rawId}`; existing IBKR IDs are unchanged. Namespaces cannot collide. Account discovery filters the configured allowlist; snapshot reads verify it again against the current token's returned accounts. The multi-broker list can retain another source's accounts when one source fails, with an explicit source warning; cancellation/deadline does not become partial success. A snapshot cannot fall back to a different broker. More than 1000 combined accounts is refused.

FUTUJP and nonempty Japanese subaccounts are currently unsupported for snapshots, including Japanese cash accounts conservatively; they may appear in the authorized list but cannot silently use an unqualified category. Region eligibility and market entitlements must be verified separately. Source firms/market codes are retained as source metadata, not transformed into a trading authorization.

Amounts remain decimal strings. LONG quantity/value must be nonnegative; other sides retain raw observations but normalized signed fields remain unknown. Duplicate codes are rejected across the entire response before truncation; retained rows are bounded by `maxItems`, and truncation is disclosed. Cost is exposed only when the source validity flag is true and is never personal Wheel cost. No multiplier is guessed.

Named per-currency cash fields are distinct from the converted funds summary. Blank cash stays null; buying power/available funds never becomes settled CSP cash. Valuation time, FX time, settled cash, environment, option multiplier, orders/fills and complete historical accounting remain unknown or unrequested. Opening time is not a valuation timestamp. These fixed snapshots cannot supply a verified atomic consolidated total.

The existing persistent broker gate controls IBKR, moomoo and (since S177) Webull together. Its legacy `ibkr-read` storage key remains to preserve disconnection state; `BROKER_READ_ONLY` describes moomoo-enabled configurations. The configuration fingerprint includes moomoo's token reference, raw IDs and currency, but not token contents. Changing the reference invalidates prior observations; rotating the value under the same reference is not a revalidation. Disconnect does not log out of Gateway, revoke OAuth or change independent PAPER execution. Connect checks returned allowed identities, not all broker regions or enduring online state.

Four-broker configuration disclosure appears in Positions and personal settings; it performs no credential probe. Only configured external read adapters show CONFIGURED_UNVERIFIED; synthetic input and absent adapters stay BLOCKED. RockFlow remains planned; Webull now has a separate [read adapter](webull-read.md) since S177. The view does not display private IDs or credential references. Static configuration is not the persisted gate state; use the separately authorized connection controls to inspect that state.

Sources (read specified API sections, authored notes; no authenticated requests): [moomoo REST setup](https://open.moomoo.com/api/overview/getting-started), [accounts](https://open.moomoo.com/api/trading/account/get-accounts), [positions](https://open.moomoo.com/api/trading/account/get-positions), [funds](https://open.moomoo.com/api/trading/account/get-funds), [naming dictionary](https://open.moomoo.com/api/trading/naming-dictionary), [RockFlow MCP](https://rockflow.ai/zh-Hans/mcp), [Webull signing](https://developer.webull.com/apis/docs/authentication/signature/). IBKR's existing integration documentation remains the implementation basis; its Campus page retrieval failed in this research round, so no fresh IBKR verification is claimed.

[Validation](validation/moomoo-read.md). F56 remains IN_PROGRESS: actual connections, full region/permission evidence and other adapters are incomplete.
