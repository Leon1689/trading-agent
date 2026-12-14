# Typed application configuration loading

2026-12-06 · design v58 · S095. Isolated local evidence.

Application configuration loading now lives in strict TypeScript. The infrastructure loader reads optional config.json, validates each merge operand, merges only pi/execution one level deep, and calls the existing deployment resolver. Other sections replace completely. Valid overrides can still repair incorrect scalar values; files and caller objects remain unchanged.

The shared contract derives root/pi/execution keys from the deployment schema and checks original keys before JSON projection. False/array/null roots, non-object merge sections, unknown keys (including reserved own keys), cycles and non-finite/non-JSON values are rejected rather than silently defaulted or discarded. Malformed file JSON retains a generic error without echoing contents. The reused bounded JSON projection happens after file read/JSON.parse; this does not add a file byte limit. Official native schemas/settings, execution defaults and credential references remain unchanged.

Seven new regressions cover defaults, persisted and override shapes, finite JSON, shallow precedence, original-key validation, final schema behavior and failure before database/runner acquisition. 1020 full tests, 22 focused tests, types/lint/format, 374 scoped TS files/zero direct whole-service injections and the 210-module build pass. The runtime JS entry shrinks from 89 to 74 lines; path and remaining entry adapters are still pending.

The final isolated SDK/browser instance loads persisted pi.enabled=false, overrides only enabled=true, preserves provider/model and remains READ_ONLY. Four official native tools and assess_position succeed with old dispatch disabled. Desktop and 390px screenshots were inspected; refresh reads saved results after explicit grants without new calls. Six synthetic provider calls, one completed job and no orders. No real external model, data or broker was used. 34/114 requirements remain VERIFIED, 80 incomplete; approval and independent permissions are unchanged.
