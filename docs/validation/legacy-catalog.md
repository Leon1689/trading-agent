# Legacy catalog validation

2026-12-06 · design v18 · S055. Local synthetic tests only.


## Typed legacy operation metadata (2026-12-06, S055)

The122-operation compatibility catalog and its five component files now live under contracts/src/legacy-catalog. Typed metadata builders and strict zod descriptor schemas validate kinds, scopes, JSON schemas, examples, uniqueness and human-only authority. All122 descriptors are deeply equal to the preceding snapshot, including examples, schemas and historical model flags. The old five JS files only re-export typed definitions. These historical flags are used by the legacy boundary, not the model registry; all model entry adapters still register exactly ten trading tasks.

Legacy wire validation now compiles the supported metadata subset to zod: required/optional fields, unknown-key policy, arrays/items, numeric bounds, enums and primitive types. It validates without coercing or replacing the caller's value. Explicit undefined for a declared field remains invalid; omitted optional fields remain valid. A bounded plain-JSON walk rejects cycles, nonfinite values, functions, unusual prototypes, pollution keys, oversized collections and excessive depth before recursive schema parsing. Failures identify the field, without copying the input value into the message. Dynamic schema references or executable expressions are not supported.

754 full local tests,53 focused compatibility/registry tests,261-file TypeScript architecture with zero whole-service injections, strict types/lint/format and175-module React build pass. Three new tests cover input semantics/mutation, unsafe open JSON and invalid metadata. Snapshot comparison proves122 metadata records unchanged. Browser real Pi session plus synthetic model computes the actual BS result10.450584, actual task count10, refresh preserves the result with2 model calls. Legacy execute and compatibility are poisoned in the fixture, confirming the primary path stays independent. No real model/market/broker calls or orders.

The public API catalog now explicitly separates the ten current model tasks from122 legacy metadata rows; its obsolete claim that72 CRUD operations are registered to models is corrected. The package README also names the current compatibility count and typed owners. Remaining runtime/composition/config/ledger-host JS, complete BOBBY journeys and external integration still require work. Pi native capabilities and four tools remain, as does interface Human in the loop.26 VERIFIED/59 IN_PROGRESS/29 TODO;88 incomplete. See validation/legacy-catalog.md.
