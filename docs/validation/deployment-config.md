# Deployment configuration validation

2026-12-06 · design v20 · S057. Local synthetic tests only.


## Typed deployment configuration (2026-12-06, S057)

Deployment parsing now uses strict zod contracts and a typed application resolver. The old config.js is a seven-line bridge to the official native validator. Computer, model, scheduler, monitoring, limits, providers and execution settings have explicit fields and types; malformed JSON values, misspellings, truthy strings and invalid numeric bounds fail with INVALID_CONFIG without echoing secrets. Provider defaults are resolved at this boundary, before constructing adapters. Configuration output owns its arrays and fixtures; later mutation of caller input does not alter permissions or research data.

IBKR execution configuration now shares a typed validator between deployment and the remaining JS gateway. Only a loopback /v1/api URL, explicit PAPER environment and DU allowlist are accepted. Credentials, query/fragment redirects, unknown flags, LIVE and missing PAPER configuration are rejected. The historical allowInsecureLocal boolean remains an accepted no-op and is omitted from the normalized output, matching the previous effective behavior; it never relaxes destination or environment checks.

Pi native settings continue to use the pinned official schema and native resolver, including resources, compaction/retry, tools and independent permissions. Default configuration and both published examples were compared against the prior code: computer, Pi/native, monitoring, scheduler, limits and execution are identical. Existing partial computer settings now explicitly materialize the same effective nested defaults. No configuration file, credential or account was read from a user application home, rewritten or enabled.

765 full local tests, 41 focused configuration/native/monitoring tests, 269-file TypeScript architecture checks with zero whole-service injections, strict types/lint/format and the 175-module React build pass. Initial strict parsing exposed an existing no-op compatibility flag; it was retained and all affected tests rerun. The browser uses a real Pi session with synthetic model input: actual BS price 10.450584, ten trading tasks, and refresh replay with still two model calls. No real model/market/broker calls or orders.

26 VERIFIED / 59 IN_PROGRESS / 29 TODO remain; 88 requirements need complete acceptance. Original 114 acceptance texts, 29 trace rows, 70 BOBBY items and 122 compatibility operations are unchanged. Native SDK/resource/session and gateway transport/ledger host JS, full BOBBY journeys and external integrations remain pending. READ_ONLY remains the default, PAPER remains individually approved in the UI, and LIVE is unauthorized. See validation/deployment-config.md.
