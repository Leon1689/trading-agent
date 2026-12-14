# Conversation strategies and engineering acceptance

2026-12-07 · S115 · design v77. Local code, SQLite, original SDK and process tests; no interactive browser or external broker/model acceptance.

本版同时补齐会话策略关联和原生扩展启用路径，并按原验收条件关闭已经完成的工程项；114项验收正文、29条用户追溯和70项BOBBY范围不变。

策略保存从可信调用上下文记录可选originChatId，不接受模型在answers中伪造来源。预览不写入，旧记录不猜测关联、不改写。新查询按会话、当前head/历史版本权限过滤后计数分页；不同会话修订保留各自关联和精确旧版本，当前版本与监控运行版本分别显示。归档保留历史，删除会话需先恢复。React在对话内展示关联卡，进入当前或本会话版本详情；监控状态来自持久记录，不把READY/保存/模型文字当运行或成交。会话/账户/scope切换卸载旧面板，迟到响应丢弃；撤权不保留旧列表。手动模板与策略表单同样传递会话上下文。

修复可选Pi扩展的显式配置启动：dataDir/extension元数据从业务配置分离，剩余配置仍严格校验；非法执行模式、scope、UTF-8/大小与路径先拒绝。原扩展把元数据传入strict部署schema导致启动失败，本版真实官方ExtensionLoader带数据库配置已通过。注册、私人历史守卫和关闭迁strict TS；损坏历史不当空授权，退出等待业务库关闭，注册失败释放资源。四基础工具、10交易任务、原active-tool选择及READ_ONLY扩展边界保持。公共错误映射也迁TS，旧导出继续可用。

新增运行入口闭包检查：5个明确入口、356个传递源码、20个登记JS兼容/进程/路径绑定；未知JS、JS/TS跨界循环、计算型加载、缺文件、符号链接与过期登记拒绝。原440个TS分层/循环/领域副作用守卫继续，整service直接注入0；静态检查不能证明任意运行时安全。JS兼容出口与退出计划逐项登记，显式serve-legacy/migrate和旧语言字典不伪装新版主路径。

A01、A03、E01、G01按原条件提升VERIFIED：单向分层与闭包、窄端口装配、strict主路径及明确兼容边界、固定SDK的原生能力保留分别有代码审查与实际测试。原记录把剩余外部模型/券商验收反复附在这些工程项后，本次区分其验收责任；G05/G08及相关交易/来源项仍未完成，不削减范围、不把本地替身写成联调。F55提升IMPLEMENTED，API/真实SQLite/组件渲染已验证，浏览器交互依用户指示暂缓，未标完整验收。

1208项全量通过；工程专项140、原生专项50、会话功能8分别通过，strict类型/lint/格式与237模块构建通过。最初全量在未生成前端产物的临时副本中有1项CLI启动失败，构建后全量通过；保留失败日志。没有操作浏览器权限提示、真实模型、行情或券商。当前42 VERIFIED /59 IN_PROGRESS /1 IMPLEMENTED /12 TODO，共72项仍未完整验收；check:complete继续返回1。

Pi原生会话/压缩/重试/资源/扩展/MCP/TUI/Print/JSON/RPC及read/bash/edit/write保留；文件/Shell/网络与券商分别授权；订单仍仅IBKR PAPER/DU白名单、逐笔界面Human in the loop，LIVE不启用。S111语音/PWA候选仍未安装，不推送Git。

## Why four requirements can close

| ID | Original condition reviewed | Concrete coverage | Boundary |
|---|---|---|---|
| A01 | One-way route/agent → application → domain/ports; infrastructure composition; reverse/cycle rejection | `check-architecture` checks 440 typed files and 0 legacy whole-service injection; `check:runtime` extends the static graph across 356 source files/20 JS boundaries. Adversarial tests cover reverse imports, aliases, computed loaders, cycles, missing and symlink files. | Only declared static source graphs, not proof of arbitrary runtime behavior; explicit legacy entry retains old compatibility transport. |
| A03 | Each business module receives required ports, not TradingService or global container | Reviewed research/workspace/conversation compositions, task-host/task-runtime, API binders, model/order ports. Tests exercise dynamically changing allowlists, signal identity, failed resource ownership, and throwing approval getters; model tools never receive human order methods. | Composition roots own assembly. A05/A06/G05 still cover transaction completeness, jobs and external acceptance. |
| E01 | Business/HTTP/UI strict TS, noUncheckedIndexedAccess, no allowJs or any-based rewrite; JS only explicit compatibility boundaries | 440 typed sources, strict compiler and lint; public error policy and optional extension migrated this version. Twenty reachable JS boundaries are registered with exit plans; binding paths/SDK schema I/O/Node streams remain JS, legacy server/migrate only explicit commands. | Does not claim zero JS repository, migration/rollback complete, or legacy UI translated to React. G03/F43 remain incomplete. |
| G01 | Preserve configurable original capabilities and entries | Original pinned SDK 1.6.0 untouched. Actual AgentSession tools/history/fork/resources/auto-compaction/retry/settings tests, real CLI version/JSON/RPC/MCP/codemode and extension loader tests pass. Settings keys use upstream schema, not a reduced whitelist. Explicit-extension startup bug fixed and tested. | Provider OAuth/network credentials and live provider quality not tested. Full executable extensions/MCP remain in isolated native entry; Web uses explicitly granted text resources. Platform isolation is still macOS. |

Native inventory remains the 20 existing entries in `native-config.ts`: agent loop, sessions, compaction, retry, thinking, resources, themes, extensions, packages, MCP, codemode, built-in tools, models, auth, queues, CLI, exports, cache, settings, platform. Original theme/package/auth/export implementation remains in the unchanged native CLI; tests do not claim a real OAuth login, package install or external share. Native four tools remain separately gated and counted; extra configured tools are disclosed rather than deleted.

## F55 interface and storage

- `TaskStrategyVersion.originChatId?: string` is assigned by saveVersion from TaskContext, never from answers; legacy records are untouched.
- `POST /api/chats/:id/strategies/query` input is `{allowedScopes, limit?:1..200, offset?:nonnegative}`. Unknown fields, forged authority and unauthenticated/CSRF-less requests fail. Existing/deleted conversation checks precede private results.
- Response: `{chatId, items, total, offset, limit, hasMore}`. Each card includes current exact version, parameter status, archive date, authorized linked versions and independently filtered monitor id/version/status/mode. No account balance, broker credentials or execution port is returned.
- Filter before pagination/count. If later head needs additional scope it remains hidden; old versions are not rewritten. Monitor status is its stored observation, not a promise that an expired worker lease is live.
- Manual refresh and completed conversation changes reload the list. A parent key binds chat/account/scopes; unmount aborts old reads and callbacks check cancellation. Unsaved previews stay in task results. Context change never resubmits a task.

## Validation and honest status

- `node --test ...conversation-strategies...`: 8 tests passed (5 SQLite/application, 1 Hono integration, 2 static component rendering).
- Native extension + original AgentSession + native launcher: 50 tests passed; real local SDK/processes and synthetic provider responses, no external accounts.
- Architecture + runtime-boundary + composition suites: 140 passed.
- `npm test`: 1208 passed after production build, including independent compiled packages without sibling source/TS stripping.
- First full run: 1207 passed /1 failed because staging had no frontend assets. Build produced 237 modules; repeat full test passed. This failure was not suppressed or reclassified.
- Strict types, lint, formatting, original architecture checks and new runtime closure pass.
- Browser is pending because the user has not handled the previous microphone prompt and directed code work first. F55 is IMPLEMENTED, not VERIFIED. All other requirements retain their previous gaps; strict completion is still exit 1.
