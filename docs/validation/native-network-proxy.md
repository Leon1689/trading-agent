# Native network proxy validation

2026-12-06 · design v34 · S071. Synthetic loopback servers and actual native SDK/CLI; no external account or requests.


## Native network proxy migration (2026-12-06, S071)

The native egress proxy is now strict TypeScript in `permissions/native-network-proxy.ts` with a zod resolved-target contract. The former 104-line JavaScript module is a two-line compatibility export. Its grant list is copied at startup; only exact granted host/address and port pairs can use HTTP or CONNECT, with connections pinned to the launcher's resolved IPv4 address. Invalid grants fail before listening. DNS resolution and broker-endpoint rejection remain the launcher's responsibility; this adapter does not authorize destinations itself.

Proxy authentication stays private to the loopback channel and is removed before forwarding. Ordinary HTTP method, path, query, payload and model authorization remain intact; URL credentials are rejected explicitly. Redirects are returned to the caller, never followed by the proxy. CONNECT retains initial tunnel bytes and bidirectional streaming. Closing the proxy now also destroys pending ordinary HTTP upstream requests and their sockets, fixing the prior lifecycle gap; close is idempotent. No new stream deadline or content limit is imposed on long-lived native connections.

The permissions layer explicitly permits `node:http` and `node:net` for this transport implementation. Other layers, cycle checks, zero whole-service injection budget and OS sandbox policy are unchanged; this is not an unrestricted networking grant. The launcher still denies direct native network access and broker gateway destinations. No order, approval, database or broker credential is passed to the proxy. Remaining native launch/IPC/session JavaScript still requires migration.

850 full tests and 144 focused tests pass. Six new proxy tests cover malformed grants, configuration isolation, credential stripping, HTTP forwarding/refusals, CONNECT initial bytes, redirects, shutdown and generic upstream failures. Existing actual official-CLI sandbox/network/extension/MCP/codemode tests and session/native-tool regressions pass. The isolated compiled package starts and closes the proxy with TypeScript stripping disabled and only declared dependencies. Strict checks cover 316 TypeScript files with zero whole-service injections; Vite still builds 190 modules.

Browser smoke verification exercises the unchanged Hono/React/Pi SDK path with a synthetic model: four actual native tools plus deterministic pricing, ten plus four active tools, six synthetic responses, refresh with explicit history reauthorization and a 390px viewport. This browser path does not use the native CLI proxy; its networking behavior is covered by local proxy and actual CLI tests above. Real model/broker requests and orders remain zero.

30 VERIFIED / 61 IN_PROGRESS / 23 TODO remain (84 incomplete). The 114 acceptance conditions, 29 source trace rows, 70 BOBBY capabilities and 122 compatibility operations are preserved. READ_ONLY by default, UI-only PAPER Human in the loop, and unauthorized LIVE remain unchanged. Complete BOBBY journeys, remaining hosts and real external integration still need work.
