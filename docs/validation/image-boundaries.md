# Image boundary validation

2026-12-06 · design v25 · S062. Actual Pi SDK with synthetic model; no external verification.


## Image boundaries and GIF (2026-12-06, S062)

React chat attachments and the research library now accept GIF alongside PNG, JPEG and WebP. Original GIF bytes reach the native Pi model interface and can be downloaded unchanged. The UI explicitly says that animated GIF frame-by-frame interpretation depends on the model and that PDF parsing is still missing. Imported contents do not authorize tools, orders or Shell access.

A shared TypeScript contract validates canonical base64, encoded/decoded size and MIME signatures before persistence or model invocation. HTTP chat, task input, native SDK and compatibility runtime all use this boundary; the native helper strips imported-file metadata without changing native image messages. This is a signature check, not a complete image decoder or malware scanner. Existing limits remain: four chat images, five native images, 8 MiB per image and the chat request's aggregate budget. Original bytes are preserved, not recompressed. File access requires a separate scope; refresh requires reauthorization before attachment history becomes visible.

790 full tests, 63 focused image/native/HTTP tests, strict type/lint/format checks, a 289-file architecture check with zero whole-service injections and a 185-module Vite build pass. Tests reject forged MIME signatures, noncanonical base64, invalid names and mixed-invalid batches before persistence/model calls, while preserving existing scopes. Browser validation with the actual Pi SDK and a synthetic model rejects a forged GIF and missing file scope, sends one 42-byte GIF unchanged, then downloads identical bytes. After refresh, file history appears only after scope is granted again; reading and downloading do not start another model call. The library fits a 390px viewport. No real model, market provider or broker was contacted and no order was submitted.

F42 remains IN_PROGRESS: PDF parsing and real vision/animated-image quality are not verified. The matrix remains 27 VERIFIED / 60 IN_PROGRESS / 27 TODO (87 incomplete). All original 114 acceptance texts, 29 trace rows, 70 BOBBY capabilities and 122 compatibility operations remain. Ten trading task tools and the separately counted native capabilities are preserved; PAPER submission stays exclusively behind human UI confirmation, with LIVE unauthorized.
