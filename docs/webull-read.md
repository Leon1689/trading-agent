# Webull read adapter

S177 / design v138 / 2026-12-11. Existing broker account and snapshot tasks now route explicit Webull identities to three fixed signed GET endpoints. No real account/credential was used or connection verified.

Configure optional `providers.webull` in the existing deployment settings:

```json
{
  "appKeyEnv": "WEBULL_APP_KEY",
  "appSecretEnv": "WEBULL_APP_SECRET",
  "accessTokenEnv": "WEBULL_ACCESS_TOKEN",
  "environment": "SANDBOX",
  "accountIds": ["<explicit raw account ID>"]
}
```

Replace the placeholder with an explicit allowed ID. Environment must be PRODUCTION or SANDBOX; there is no default, first-account selection or automatic credential setup. Production and sandbox credentials are distinct. Current identity support is alphanumeric/hyphen, 1–31 characters so the complete application ID fits the existing 40-character contract. Longer or other-form IDs fail validation; they are never truncated. Public IDs are `WEBULL-P-{rawId}` or `WEBULL-S-{rawId}`. Prefixes describe configured endpoints, not verified account environments. Values remain in authorized environment variables, never tool arguments or chat. `accessTokenEnv` may be omitted only when the upstream account does not require its 2FA access token; the app does not disable 2FA, obtain or refresh tokens.

Only `https://api.webull.com` or `https://api.sandbox.webull.com` is permitted. GET `/trading/accounts/list` has no query. GET `/trading/assets/positions/list` and `/trading/assets/balances/get` accept only `account_id`. Snapshot scope is checked before credentials/network; then membership is checked against the current account response. No arbitrary URL, write path, redirect, authentication retry or trade operation exists in this adapter. Each request keeps its own bounded transport deadline; three sequential reads are not atomic.

The local signer uses HMAC-SHA256, canonical sorted headers/query, RFC3986 encoding and a secret with the documented `&` suffix. A fresh nonce and UTC timestamp are prepared after the transport queue/rate wait. App Secret is never sent. The optional 2FA token is sent in its dedicated header. Credential/signature echoes remain redacted while public protocol fields (e.g. signature version `1.0`) are not used as redaction patterns that could corrupt amounts. Official account endpoint boilerplate lists `x-app-secret` and older defaults, conflicting with the dedicated authentication instructions; this implementation follows the latter. The official worked signature vector is tested as a pure function with public example values, never as an order request.

Account metadata and source position IDs are validated; duplicate identities/currencies are refused, including duplicates outside the retained position slice. Unknown fields such as account numbers are dropped. Decimal amounts are strings, with bounded exact scientific-notation expansion (at most 32 integer and 24 fractional digits after normalization). Blank/missing money remains null, invalid/numeric money fails. `maxItems` truncation is explicit. Single EQUITY rows retain source quantities; other asset types/combination legs retain observations with unresolved normalized quantities and multipliers. Source position IDs are not verified cross-broker contract identities.

No per-position market value or valuation timestamp is supplied by this endpoint. Both remain null; price times quantity is not invented as a source value. Source cost is not personal Wheel cost. Native-currency cash/settled cash are separate from converted totals and buying power, and do not establish CSP availability. Source totals are retained but are not a verified consolidated total. FX time, source environment, orders, executions, fees, corporate actions and full historical ledger coverage remain unknown/unrequested.

The IBKR/moomoo/Webull router merges only explicit configured namespaces. Partial list failures are disclosed by source; a requested snapshot never falls back to another broker. The persistent common read gate includes Webull endpoint, allowlist and credential references in its configuration fingerprint. Changing those invalidates prior checks; rotating a secret under an unchanged reference is not detected as a new connection. Disconnect does not revoke upstream credentials or change independent PAPER execution. Native tool sandboxes receive only literal read access to the newly imported contract file, with their existing file/network protections intact.

The four-broker capability view now lists Webull as READ_ADAPTER, CONFIGURED_UNVERIFIED only for configured external-provider mode; synthetic mode/unconfigured remain BLOCKED. It makes no authentication request and shows no private IDs/references. RockFlow remains planned. F56 stays IN_PROGRESS pending RockFlow implementation and actual per-broker region/permission/connection verification.

Sources: [authentication](https://developer.webull.com/apis/docs/authentication/overview/), [signature](https://developer.webull.com/apis/docs/authentication/signature/), [SDK hosts](https://developer.webull.com/apis/docs/sdk/), [accounts](https://developer.webull.com/apis/docs/reference/account-list.md), [positions](https://developer.webull.com/apis/docs/reference/account-position.md), [balances](https://developer.webull.com/apis/docs/reference/account-balance.md). Authored notes record read scope and documentation conflicts; no authenticated external requests. [Validation](validation/webull-read.md).
