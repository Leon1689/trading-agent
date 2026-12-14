# Rakazo、OpenMausBot 与 trading agent 的设计对照

本文按 [agent设计](agent-design.md) 的114项要求核对两个用户指定项目，并说明本项目采用、调整和拒绝采用的设计。初读2026-12-06，2026-12-07复核固定源码与本地实现；源码固定在当日读取的提交，不以持续变化的main作为证据。本次未安装或运行两个参考项目，没有声称其测试、安全隔离或外部服务已通过本项目验收。

| 来源 | 固定提交 | 核对范围 | 许可 |
|---|---|---|---|
| [Rakazo](https://github.com/elie222/rakazo) | `02920b73781efab362a13ff6cdced9b41b5729de` | 工具注册、Pi运行层、Hono接口、contracts、审批/租约、依赖守卫和React待办页 | [Apache-2.0](https://github.com/elie222/rakazo/blob/02920b73781efab362a13ff6cdced9b41b5729de/LICENSE) |
| [OpenMausBot](https://github.com/milind-soni/OpenMausBot) | `4da6c5a5c92a9ce4fe0e6b4b92317eb23f9fca6a` | ProviderAdapter、路由、工具菜单、权限、RuntimeEvent、SSE、UI状态、架构预算与打包边界 | 主代码Apache-2.0；[enterprise目录有单独许可](https://github.com/milind-soni/OpenMausBot/blob/4da6c5a5c92a9ce4fe0e6b4b92317eb23f9fca6a/LICENSING.md) |

结论：**Rakazo更适合参考目标技术栈、共享契约和持久待办；OpenMausBot更适合参考运行事件、恢复与渐进拆分机制。两者都不应整套替换本项目。** 它们没有提供用户的Wheel规则或BOBBY完整投资领域实现；交易权限也比本项目允许的逐笔人工确认更宽。本次代码独立实现参考的设计模式，没有复制其运行时、企业目录或品牌资产。

## Current continuation: S119 / design v81

Task-sized capabilities remain limited to ten. Explicit Hono routes, narrow application ports, pure allocation arithmetic and SQLite atomic publication extend the earlier S035/S036 design study. Reference snapshots and the original 114 acceptances are unchanged. Human review remains separate from background planning; current manual snapshots do not prove actual broker funding.

## Current continuation: S118 / design v80

Preservation includes the actual isolated CLI sibling directory, not only the main Web home. Capability isolation is exercised through the original CLI and stdio MCP with synthetic data. S035/S036 reference snapshots remain fixed; this is local follow-through, not a new upstream claim. Broader explicit-network and real broker acceptance remain open.

## Current continuation: S117 / design v79

S035/S036 fixed reference snapshots remain the sources; no fresh upstream audit is claimed. Narrow application/port boundaries extend to account allocation; atomic reservation and explicit human decisions remain server-side. Offline archives use staged publication with source preservation. These are this project's adaptations, not claims that either reference project implements financial risk controls. Current acceptance: 44/114 verified, 70 incomplete.

## Current continuation: S116 / design v78

The prior S035/S036 fixed reference snapshots remain the evidence; no new upstream revision is claimed. Narrow service/port boundaries and explicit human interaction are extended to daily brief scheduling and report reads. Full validation is 1218 local tests; 42/114 remain VERIFIED, with F11 still in progress because source-backed daily return attribution and interactive acceptance are outstanding.

## 1. Rakazo如何组织Agent

```mermaid
flowchart TD
    UI[React/Vite] --> API[Hono / oRPC / 用户身份]
    API --> Routes[主题router / 服务 / repositories]
    Routes --> Data[Prisma / PostgreSQL / 持久asks和events]
    Routes --> Jobs[持久任务]
    Jobs --> Worker[worker / executor]
    Worker --> Runtime[AgentRuntime端口]
    Runtime --> Pi[pi-agent-core / pi-ai实现]
    Pi --> Tools[直接工具 + 延迟工具目录]
    Tools --> Approval[规则与never/auto/ask审批]
    Approval --> Adapters[连接器 / computer / memory]
    Approval --> Ask[等待输入的持久卡片]
    Ask --> UI
    UI --> Answer[认证answer路由]
    Answer --> Data
    Contracts[Zod contracts / MessageBlock] --- API
    Contracts --- UI
```

这张图归纳已检查链路，不表示全仓完成严格分层。它具有严格TS配置和导入守卫，但部分route仍直接访问Prisma，`RouterDeps`/`ExecutorDeps`也较大。分文件和使用Hono本身不等于完成窄服务边界。[严格TS](https://github.com/elie222/rakazo/blob/02920b73781efab362a13ff6cdced9b41b5729de/tsconfig.base.json#L9-L19) · [Hono请求适配](https://github.com/elie222/rakazo/blob/02920b73781efab362a13ff6cdced9b41b5729de/apps/api/src/http/rpc-route.ts#L18-L84) · [route直接访问DB示例](https://github.com/elie222/rakazo/blob/02920b73781efab362a13ff6cdced9b41b5729de/apps/api/src/routes/routines.ts#L118-L140)

工具目录分直接暴露与延迟发现；`find_tool/use_tool`或连接器的search/load/execute缩小一次传给模型的菜单。它解决的是“如何发现大目录”，不等于将工作组合为10个业务任务。交易任务不能按此模式把122操作藏进任意名称参数。[工具分区](https://github.com/elie222/rakazo/blob/02920b73781efab362a13ff6cdced9b41b5729de/packages/adapters/src/tools/builtin-tool-bridge.ts#L27-L112) · [通用工具执行器](https://github.com/elie222/rakazo/blob/02920b73781efab362a13ff6cdced9b41b5729de/packages/adapters/src/tools/lazy-tool-catalog.tool-definition.ts#L21-L90)

值得借鉴的审批机制是持久卡片、用户身份绑定、数据库内核对等待状态与消息；不能采用的是`never/auto/ask`整体审批模式，尤其`never`可以先直接放行，`auto`可依赖自动评审。交易确认必须继续是UI人类专用路径。[审批判定](https://github.com/elie222/rakazo/blob/02920b73781efab362a13ff6cdced9b41b5729de/packages/core/src/runs/action-approval.ts#L783-L859) · [人类答复路由](https://github.com/elie222/rakazo/blob/02920b73781efab362a13ff6cdced9b41b5729de/apps/api/src/routes/threads.ts#L120-L146) · [事务绑定用户和等待状态](https://github.com/elie222/rakazo/blob/02920b73781efab362a13ff6cdced9b41b5729de/packages/db/src/threads/thread-ask.ts#L245-L283)

## 2. OpenMausBot如何组织Agent

```mermaid
flowchart TD
    UI[React/Vite聊天与卡片] --> Commands[类型化HTTP命令]
    Commands --> Auth[身份 / Origin / scope]
    Auth --> Routes[route工厂 + 旧index]
    Routes --> Host[宿主运行协调]
    Host --> Providers[ProviderRegistry / ProviderAdapter]
    Providers --> Engines[多个本地CLI与模型引擎]
    Engines --> Events[标准RuntimeEvent联合]
    Events --> Bus[EventBus / NDJSON / replay buffer]
    Bus --> SSE[SSE游标与缺口通知]
    SSE --> Reducer[UI快照恢复 / 按帧归并]
    Reducer --> UI
    Engines --> Requests[问题或许可请求]
    Requests --> UI
    Requests --> Policy[full / auto / session allow]
    Policy --> Host
```

它把发送、取消、模型切换、压缩/恢复等能力放在`ProviderAdapter`接口，前端不直接运行模型。实际HTTP为Node自建路由，并未采用Hono；有zod边界，但存在宽泛any及大型入口/store，不能作为全面严格TS分层已完成的范本。[提供方契约](https://github.com/milind-soni/OpenMausBot/blob/4da6c5a5c92a9ce4fe0e6b4b92317eb23f9fca6a/server/contracts.ts#L265) · [路由叶契约](https://github.com/milind-soni/OpenMausBot/blob/4da6c5a5c92a9ce4fe0e6b4b92317eb23f9fca6a/server/routes/pass.ts#L1) · [窄依赖路由工厂](https://github.com/milind-soni/OpenMausBot/blob/4da6c5a5c92a9ce4fe0e6b4b92317eb23f9fca6a/server/routes/bot-lifecycle.ts#L7)

它将审批请求登记到pending，以唯一requestId结算，超时或abort拒绝，问题回答与许可分开；这些生命周期规则有参考价值。但该提交默认模式为`full`，支持自动允许和会话授权，本项目不继承这些权限语义。[请求生命周期](https://github.com/milind-soni/OpenMausBot/blob/4da6c5a5c92a9ce4fe0e6b4b92317eb23f9fca6a/server/drivers/chat-tool-approval.ts#L26) · [默认审批模式](https://github.com/milind-soni/OpenMausBot/blob/4da6c5a5c92a9ce4fe0e6b4b92317eb23f9fca6a/packages/phone-protocol/src/approval-mode.ts#L72) · [自动判定](https://github.com/milind-soni/OpenMausBot/blob/4da6c5a5c92a9ce4fe0e6b4b92317eb23f9fca6a/server/auto-approve.ts#L100)

统一事件包含provider/thread/turn/item/request及eventId。SSE判断游标后事件是否完整，缺口时客户端先加载快照；前端按帧归并以减少刷新。它的NDJSON日志在队列超额时允许丢弃，不能用作不可丢失的订单/审批/账本唯一事实源。[事件联合](https://github.com/milind-soni/OpenMausBot/blob/4da6c5a5c92a9ce4fe0e6b4b92317eb23f9fca6a/packages/phone-protocol/src/runtime-events.ts#L24) · [回放缓冲](https://github.com/milind-soni/OpenMausBot/blob/4da6c5a5c92a9ce4fe0e6b4b92317eb23f9fca6a/server/host/sse-replay.ts#L14) · [快照恢复](https://github.com/milind-soni/OpenMausBot/blob/4da6c5a5c92a9ce4fe0e6b4b92317eb23f9fca6a/src/lib/live-events.ts#L378) · [按帧归并](https://github.com/milind-soni/OpenMausBot/blob/4da6c5a5c92a9ce4fe0e6b4b92317eb23f9fca6a/src/state/app-store.ts) · [日志丢弃边界](https://github.com/milind-soni/OpenMausBot/blob/4da6c5a5c92a9ce4fe0e6b4b92317eb23f9fca6a/server/harness/bus.ts#L208)

## 3. 当前采用情况（2026-12-07，design v77）

S037时的“72工具未迁移、Hono/React未实现、4处大服务注入”已过时。当前10任务、Hono/React三界面和122操作映射已经落地；114项完整验收仍为42项通过、72项未完成。不要用第4节历史交付范围描述今天的应用。

### 来源与落点

| 参考机制及来源定位 | 本项目采用方式与实际落点 | 验证入口 | 对应要求与剩余范围 |
|---|---|---|---|
| Rakazo `scripts/checks/import-boundaries.test.mjs`：导入边界可执行检查 | `scripts/check-architecture.mjs`使用TS语法树覆盖未跟踪文件、反向边、循环、动态加载、领域环境依赖；新TS层440文件，旧整service直接注入预算0 | `scripts/check-architecture.test.mjs`、`packages/trading/test/domain-isolation.test.js` | S115增加运行入口闭包、逐项JS兼容说明及窄接口核对，A01/A03/E01按原条件验收；不是任意运行时安全或真实外部联调证明 |
| 两项目工具目录与能力描述 | 采用共享描述符和实际计数；独立实现10个交易任务，`contracts/src/trading-tasks.ts`、`application/src/trading-tasks.ts`、`agent-runtime/src/task-tools.ts`；不照搬任意工具执行器 | `packages/trading/test/task-registry.test.js`、`task-composition.test.js` | T01–T04/T07已VERIFIED；T05/T06的完整执行隔离仍需验收 |
| OpenMausBot `server/routes/bot-lifecycle.ts`的窄路由工厂；Rakazo分层端口 | Hono路由→具名用例→纯领域/仓储端口，`apps/api/src/routes`、`packages/application/src`；122旧操作保留兼容映射，主链不进dispatch | `docs/operation-migration.md`、`packages/trading/test/compatibility-boundary.test.js` | A02、E02已VERIFIED；剩余JS入口/工厂和跨模块边界继续迁移 |
| Rakazo `run-state.ts`、leases；OpenMausBot RuntimeEvent | `domain/src/chat-jobs.ts`、`order-monitor.ts`、`order-state.ts`分别拥有研究、监控、订单状态 | `chat-jobs-boundary.test.js`、`order-state.test.js`、`reconciliation-monitor.test.js` | E04已VERIFIED；后台恢复和所有外部供应商能力仍属A06/E06缺项 |
| OpenMausBot `sse-replay.ts`/`live-events.ts`：观察恢复；Rakazo持久ask | `infrastructure/src/event-repository.ts`保存有序事实，订单同库事务、账本跨库outbox；`apps/api/src/routes/chat-jobs.ts`只读事件流，`apps/web/src/shared/sse.ts`校验信封 | `event-repository.test.js`、`order-events.test.js`、`ledger-events.test.js`、`apps/web/test/stream.test.js` | A05/E06仍IN_PROGRESS；跨库是最终一致，不能声称全局原子；裁剪后快照协议未完整实现 |
| OpenMausBot `src/state/app-store.ts`按帧通知及隐藏窗口计时后备 | **本版新增**`apps/web/src/features/chat/turn-projection.ts`与`shared/next-paint.ts`：逐条同步校验/归并后推进游标，只合并文本呈现；关键卡片和结束状态立即发布 | `apps/web/test/turn-projection.test.js`、`stream.test.js`、`client.test.js`共22专项 | E06/U03局部推进；本轮无浏览器端到端验收，不提升完整状态 |
| Rakazo `MessageBlock`和持久审批；OpenMausBot问题/许可分型 | `contracts/src/chat-task-results.ts`类型化结果卡，React三个feature独立组织；收件箱引用服务器订单版本，独立人类认证与一次性确认 | `chat-task-results.test.js`、`apps/web/test/render.test.js`、现有订单/权限测试 | U01/U02已VERIFIED；70功能完整可达、无障碍、外部PAPER仍待验收 |

表内省略目录前缀的交易测试均在`packages/trading/test/`；源码目录以仓库根`packages/`为前缀。精确状态与证据hash以`docs/agent-requirements.json`为准。


## 4. S037初始实施历史（2026-12-06；不是当前状态）

### 4.1 OrderMonitor成为独立用例

旧实现接收整个TradingService、直接读取配置和SQLite，并通过大对象访问交易流程。新实现接收窄端口与配置，应用服务只负责监控生命周期。状态、错误、通知格式、指纹算法、租约、退避、暂停失效和未知结果只查询保持兼容。

```mermaid
flowchart LR
    Service[迁移中的旧TradingService] --> Factory[createOrderMonitor装配]
    Factory --> App[TS OrderMonitor]
    App --> Domain[纯类型 / 终态规则]
    App --> Read[OrderReader：仅查单]
    App --> Repo[WatchRepository]
    App --> Audit[通知 / 审计端口]
    Repo --> SQLite[SQLite适配器 + zod]
    Audit --> SQLite
    Read --> Broker[既有TradeFlow只读回调]
```

代码入口：[领域契约](../packages/domain/src/order-monitor.ts)、[应用服务](../packages/application/src/order-monitor.ts)、[适配与装配](../packages/infrastructure/src/order-monitor-adapters.ts)。模型和后台没有因此获得提交、撤单、换汇或审批能力；用户仍需在UI执行人类确认。

zod对持久watch、订单读取结果和到期ID列表校验；历史额外字段保留，缺失lease字段兼容；传入应用层的订单视图不含审批凭据。应用层不导入SQLite、Hono、React、模型SDK或整个TradingService。现有外层服务依然是迁移中的装配点，不冒充全应用已完成分层。

### 4.2 架构检查成为日常门槛

[架构检查器](../scripts/check-architecture.mjs)解析实际语法树，扫描新分层目录，覆盖导入、再导出、类型引用和动态加载，拒绝反向依赖、循环、未知模块/别名、无法解析的本地路径及越界。扫描未跟踪的新文件，避免git尚未add就漏检。

当前静态检查不支持路径别名或继承配置，发现相关tsconfig的paths/baseUrl/extends会明确拒绝；后续采用workspace配置时，须先加入真实模块解析并测试，不能关闭守卫绕过。

旧JS针对`new Class(this)`登记明确预算；OrderMonitor移出后还剩4处，清单在[旧耦合基线](../scripts/architecture-baseline.json)。增加第五处或换成未登记构造器会失败。它不是对所有动态JS依赖的形式化证明，剩余巨型dispatch、其他模块的窄端口与真正10任务仍须继续实现。

该设计参考两个项目的可执行边界思路，检查器独立编写；不直接复制正则或allowlist。类型检查使用固定TypeScript 5.9.3及zod 4.6.7；选择稳定Compiler API用于AST扫描与兼容包编译，没有为追随参考项目强行使用改变API的编译器版本。

### 4.3 保留安装包兼容

源码直接导入兄弟TS目录可以在本仓库运行，但安装到node_modules后目录不存在，Node也不会默认剥离依赖包内TS。打包必须从同一源码生成包内JS并声明zod，保持原兼容入口，隔离tarball解压后无需TS加载器即可导入。这个问题不能靠源码测试通过来掩盖。

### 4.4 验证与当前限制

实际运行记录见[本轮验证](validation/reference-refactor.md)。测试区分纯端口、旧监控/对账、全仓回归、类型/依赖和隔离包导入；没有运行真实模型或券商交易。

本轮没有将72个模型操作替换为10个任务，没有完成Hono主入口、React三块界面、统一SSE/outbox或全部BOBBY新能力。相关要求只记局部实现进度，不标整体完成；[验收矩阵](agent-requirements.json)和`npm run check:complete`继续保留未完成状态。

## 5. S112新增：验证与游标先于界面调度

[turn-projection.ts](../apps/web/src/features/chat/turn-projection.ts)先同步执行当前会话事件校验和归并，成功后才能保存重连游标。旧实现将payload校验推迟到React updater，可能先跳过无效事件。文本只在呈现阶段合并；快照、任务结果和终态立即发布，SSE失败发布最后已接受状态，重连只有GET。

参考[OpenMausBot的app-store](https://github.com/milind-soni/OpenMausBot/blob/4da6c5a5c92a9ce4fe0e6b4b92317eb23f9fca6a/src/state/app-store.ts)的动画帧与计时后备机制，但本项目不维护逐事件UI队列、不使用全局store，也不在校验失败后继续消费后续事件。调度只持有一张待呈现票据；切换上下文取消旧票据，同授权重连使用已接受的完整投影。

[验证记录](validation/reference-stream-projection.md)明确区分本地行为测试、浏览器待验收和真实外部联调。架构依赖与状态机的参考来源仍为Rakazo固定源码；主运行时与独立交易权限没有改变。

待办：剩余TS/分层边界、事件裁剪后的快照协议、70个人功能完整交互、真实外部适配与多券商。S111语音/PWA为单独候选，不计入本次安装；所有缺项继续记录在[唯一验收矩阵](agent-requirements.json)。

S112另修复可携带验收缺口：根AGENTS纳入公开源码并通过内容扫描；所有矩阵证据必须在Git发布候选中，不能依赖本机未跟踪文件。嵌套规则与凭据文件仍禁止发布。
