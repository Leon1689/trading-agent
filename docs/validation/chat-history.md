# Historical research result validation

2026-12-06 · design v21 · S058. Local synthetic tests only.


## Historical research results (2026-12-06, S058)

The conversation includes an explicit history panel. A bounded metadata-only GET /api/chats/:id/turns lists persisted turns with a creation-time/ID cursor (default 20, maximum 50). Unknown, duplicate, incomplete and malformed query parameters are rejected. The list never returns prompts, private results, request hashes or ownership tokens. Reauthorization changes neither history order nor the current turn: both are selected by creation time rather than last update.

Selecting a completed, failed or cancelled turn replays its existing validated task results through the same scope-bound SSE reader. Every result read still requires the original chat, browser session and full original scopes. Another browser session must explicitly reauthorize that selected turn with its current revision; the panel does not automatically recover active tasks, execute tools, rerun the model or approve orders. History cards show their saved time and warn that current order state belongs in the inbox.

History is unmounted when the selected conversation, account or scope set changes, and pending reads and authorization requests are aborted. Component keys include a history namespace, avoiding collisions with the research workspace. Loading clears the preceding metadata page; expired or denied access remains an explicit error. Original JSONL and business records are retained without a schema migration.

768 full local tests, 27 focused durable-history/HTTP/SSE tests, strict TypeScript, 270-file architecture checks with zero whole-service injections, lint/format and a 178-module React build pass. The browser uses real Pi AgentSession with a synthetic model, independently executes strategy saving and BS pricing, then reads each historical result without new model calls. Scope revocation removes private cards; historical browsing does not replace the current result. A duplicate-key rendering defect found by browser testing was fixed before delivery. See validation/chat-history.md for the evidence and limits.

26 VERIFIED / 59 IN_PROGRESS / 29 TODO remain (88 not fully accepted). The original 114 acceptance texts, 29 trace rows, 70 BOBBY items and 122 compatibility operations are unchanged. Full BOBBY journeys, remaining runtime/ledger JS and real provider/model/broker integration remain unfinished. Pi capabilities and read/bash/edit/write remain configurable; broker access defaults to READ_ONLY, IBKR PAPER requires individual UI Human in the loop, and LIVE is unauthorized.
