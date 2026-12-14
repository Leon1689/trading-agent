# PDF research import

2026-12-06 · design v63 · S100. Local synthetic validation.

PDF research inputs now pass through the existing authenticated Hono library route, an asynchronous application import use case and an injected isolated PDF.js 6.5.438 reader. Original bytes/SHA-256, page numbers/text, parser version and import time are retained. Downloads return the original binary even when extracted text exists. Lists omit all text/binary page data. Scoped research receives text, checksum and parser summary; binary source and repeated pages are excluded.

The macOS subprocess has a fixed read-only runtime, no application data, inherited credentials, writes, network or process forks. String code generation is disabled and PDF scripts/actions/forms/links are not invoked. Limits are 2 MiB, 200 pages, 1 MiB extracted text, 15 seconds, two active parsers and 128 MiB V8 old-space (not a total RSS guarantee). Cancellation kills and awaits the child, then checks again before persistence. Other platforms refuse without a verified isolation backend. Existing synchronous imports retain their text/image behavior; PDF enters through the new asynchronous HTTP composition.

Encrypted, malformed, oversized and excessive-page files are rejected without partial persistence. Passwords are not accepted or stored. Empty/scanned pages explicitly indicate NO_TEXT/OCR needed. Text extraction does not guarantee diagrams, tables, reading order or off-page text. No OCR or real model visual accuracy is claimed.

1061 full and 44 focused tests pass with strict types, lint/format, 396 scoped TS modules, zero direct whole-service injection and a 217-module build. New cases exercise real isolation, page identity, original bytes, limits, passwords, no-text pages, cancellation/concurrency, malicious actions, files-scope denial, lists, upload and compiled-package execution without TS stripping or sibling sources. The network probe first verifies a parent-accessible local listener and then verifies child denial. Runtime dependencies are pinned in the root and publishable trading package.

An isolated browser imports a two-page synthetic document, observes denial without files scope, downloads identical 930-byte source, and reads persisted data after server restart. Official SDK executes read/bash/edit/write plus assess_position/research_market: fourteen tools and seven synthetic model calls. Desktop/390px views preserve page references and 123.45; there are no orders or approvals. Sources are untrusted content, not grants. No real model or broker interaction occurred.

F42 is VERIFIED against its unchanged input/format/error/source/permission acceptance on the documented macOS platform. Vision quality, GIF frame interpretation, OCR and other platform isolation are not claimed by this evidence. All 114 requirements, 29 source mappings, 70 BOBBY items and 122 compatibility operations remain; 37 VERIFIED, 59 IN_PROGRESS, 18 TODO (77 incomplete). Human UI confirmation remains mandatory for IBKR PAPER; LIVE remains unauthorized.

Primary reference: [Mozilla PDF.js Getting Started](https://mozilla.github.io/pdf.js/getting_started/), installed version 6.5.438 API types and Apache-2.0 license. Package integrity is pinned in package-lock.json. All documents are generated synthetic fixtures.
