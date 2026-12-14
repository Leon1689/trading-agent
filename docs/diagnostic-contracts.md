# 请求诊断、模块所有者与信任边界

S167 · 2026-12-11。本文描述当前应用契约，配合[主架构图](current-architecture.mmd)、[诊断总图](diagnostic-boundaries.mmd)及[逐句验收](validation/diagnostic-contract-review.md)阅读。历史批次的局部缺口和测试数量不代表当前状态。诊断字段不授予任何数据、工具或交易权限。

## 所有者与数据流

“所有者”指负责该边界的代码模块，不虚构人员分工。共享契约由 `packages/contracts/src` 定义；纯计算与状态由 `packages/domain/src` 所有。下表中的下游均经具名端口调用；组装文件才可获取完整宿主。

| 模块所有者 | 主文件／目录 | 输入与下游 | 诊断及持久化责任 |
|---|---|---|---|
| 浏览器 | `apps/web/src/features`、`shared` | 用户输入、严格HTTP结果、事件游标 | 私人诊断显式展开；撤权/退出/账户变化卸载；重连只读，不重跑 |
| Hono安全边界 | `apps/api/src/security.ts`、`http.ts` | Host/Origin、会话、CSRF、字节上限 | 服务端生成traceId和requestTaskId；失败响应保留标识，不输出原始异常/请求头 |
| 请求审计 | `apps/api/src/request-diagnostics.ts`、`packages/infrastructure/src/http-request-audit.ts` | 认证后的具名API、会话账户选择 | 注册路由模板；STARTED后才执行；RESPONSE_READY只是响应准备，不是后台完成 |
| API组装 | `apps/api/src/composition-root.ts`、`ports.ts`、`routes` | 27个路由模块及bootstrap/search/session | 将请求上下文绑定到窄端口；人工订单端口单独提供 |
| 运行资源 | `apps/api/src/standalone-runtime.ts`、`packages/application/src/runtime-resources.ts` | 配置、隔离home、具名工厂 | store、ledger、runner及投影的取得/关闭；不把启动、静态资源或离线维护伪装成交易任务 |
| 会话与持久队列 | `packages/application/src/chat-turn.ts`、`chat-jobs.ts` | 请求、原scope、SDK runner | 原请求关联持久化；turn/job/task ID角色不同；恢复读取沿用原ID，不重复模型调用 |
| 官方Pi运行时 | `packages/agent-runtime/src/native-session-runtime.ts`、`native-event-relay.ts` | AgentSession/SessionManager、原生事件、工具绑定 | 原请求trace穿过轮次/事件；原生消息保持SDK结构；模型输入/结果按凭据与scope边界投影 |
| 交易任务 | `packages/infrastructure/src/task-host-composition.ts`、`task-runtime.ts`；`packages/application/src/tasks` | 唯一十任务registry、显式scope、供应商/领域/仓储窄端口 | 执行前生成独立taskId；开始/结束审计、结果与provider context关联；输入hash代替原始参数 |
| 账户与市场读取 | `packages/infrastructure/src/read-providers.ts`、`read-transport.ts`、`broker-read-connection-adapter.ts` | 校验的只读查询与独立连接策略 | 账户及环境由请求/匹配快照证据区分；外部URL、凭据、原始错误不进入公共错误或诊断envelope |
| 提醒与助手任务 | `packages/application/src/alerts.ts`、`assistant-jobs.ts` | 人工执行或到期调度、独立run | 固定run metadata；成功结果/通知/结束审计按各服务事务提交；取消和旧版本结果丢弃 |
| 策略、资金与订单监控 | `packages/application/src/strategy-controls.ts`、`strategy-allocation.ts`、`order-monitor.ts` | 固定策略/计划/订单版本、run和只读provider | 策略claim、订单watch有持久租约；资金同步事务；订单receipt与watch结果是两次事务 |
| 旧研究简报 | `packages/infrastructure/src/workspace-features-adapters.ts`、`packages/application/src/workspace-features.ts` | 人工/调度run、研究窄端口 | STARTED单独写；文件/结果/通知/OK同库提交；并发guard仍为进程内，不宣称跨进程租约 |
| 订单与人工执行 | `packages/application/src/orders.ts`、`packages/infrastructure/src/order-adapters.ts` | 草稿/预览、独立人工会话challenge、版本/TTL | 状态事件以任务/操作/请求优先关联，保留父请求；clientOrderId继续作为业务引用；模型无确认/提交端口 |
| 个人账本 | `packages/application/src/options-ledger.ts`、`packages/infrastructure/src/options-ledger-sqlite.ts` | 校验的人工更正/交割/导入；模型只能提议 | 状态/history/outbox与宿主origin同事务；不修改历史金额/摘要；独立库没有上下文时不伪造 |
| 账本投影 | `packages/infrastructure/src/ledger-event-origin.ts`、`ledger-event-projector.ts` | 已提交sourceId/revision/eventId和可选origin | 保留原始task/trace；目标事件+去重标记同事务；源提交后投影失败可补发，非跨库原子提交 |
| 业务事件与审计 | `packages/infrastructure/src/trading-store.ts`、`event-repository.ts` | 校验后的业务记录和scope | request/operation异步作用域按store隔离、复制并在结束失效；业务SSE按全部requiredScopes读取 |
| 私人功能 | `packages/infrastructure/src/research-services-composition.ts`、`workspace-services-composition.ts`、`conversation-services-composition.ts` | 文件、记忆、分享、回测、Arena、偏好、通知、对账 | 复用认证请求审计和各用例版本/事务；公共分享只读快照，不能读取私人日志或取得交易权限 |
| 独立原生入口 | `packages/trading/pi-native-launcher.js`、`packages/agent-runtime/src/native-launch.ts`、`native-tool-dispatcher.ts` | 官方TUI/JSON/RPC、校验IPC、同一十任务 | 每次启动的宿主trace传到任务绑定；每次任务独立taskId；启动失败不捏造已执行任务 |
| 文件/进程/网络权限 | `packages/permissions/src` | 独立文件读/写、Shell、资源、网络授权 | 原生进程与应用数据库/审批凭据隔离；外部MCP服务自身权限另行核对，T06仍未完整 |
| 可选旧交易宿主 | `packages/application/src/compatibility-boundary.ts`、`packages/infrastructure/src/compatibility-http.ts` | 122个明确兼容操作、宿主认证、严格输入/身份/scope | HTTP父请求与每次独立操作task分开；不作为新UI或通用模型工具；验证异常固定消息，伪装错误类名不被信任 |

## 标识与账户契约

- `traceId`：逻辑请求或调度/原生启动的关联标识；HTTP不采信客户端同名头。关联不是身份认证。
- `requestTaskId`：一次HTTP请求的宿主ID；返回头为 `x-trading-request-id`。请求scope在响应准备后失效。
- `taskId`：交易任务、兼容操作或后台run的独立ID；同一trace下可以有多个task。显式子trace不借用无关父taskId。
- job/turn ID、订单clientOrderId、账本source event ID：分别保留其持久身份。不得用诊断ID替代幂等键、订单引用或账本修订。
- `TaskDiagnostics`／`RunDiagnostics`：使用 `task-diagnostics.ts`、`run-diagnostics.ts`；账户列表为空表示没有已授权账户引用，`null`表示被隐藏/旧记录未知。已请求账户标为 `UNKNOWN/REQUEST_ONLY`；只在匹配快照证据存在时标为 `SYNTHETIC`、`LOCAL_SIM`、`PAPER`或`LIVE`及 `SNAPSHOT_METADATA`。
- `HttpRequestDiagnostics`：使用 `http-diagnostics.ts`；账户语义仅 `SESSION_SELECTION`，不是操作目标或券商认证。无选择为 `NONE`。不保存原URL、参数、body、cookie、CSRF、密钥或堆栈。
- `LedgerEventOrigin`：使用 `ledger-event-origin.ts`；原操作关联、父请求、明确账户上下文随源事务保存。含账户的投影事件需要 `ledger`及`broker`权限；原交割scope保持。

## 可信边界与错误

浏览器、模型文本、网页、附件、MCP输出、供应商响应和IPC都不能指定人工身份或审批能力。Hono解析输入后调用具名服务；十任务只取得研究、计算、拟单和查询能力。人工确认经独立会话、账户选择版本、固定草稿、TTL和一次性挑战，仍须服务端重核；LIVE没有授权。

诊断envelope只含校验的标识、枚举、明确账户证据和状态，不含原参数或原异常文本。Hono公共错误通过固定错误投影；兼容与会话公共错误只信任本地构造的 `TradingError`、`ProviderError`、`QuantError`、`PiRunError`及合法code/status。外部异常仅修改 `name`不会获准携带message。取消显示固定安全文案；已知错误的开发者显式安全文案/详情保留。模型边界仍使用 `credential-redaction.ts` 的字段与配置密钥脱敏，工具schema结构与普通数据分开处理；这不承诺识别任意文本中未知的秘密。

认证前的拒绝、登录、公共分享和静态资源仍有边界响应ID，但不写入私人管理审计。独立账本库、旧记录和启动前失败没有不存在的任务来源；标记缺失比补造关联更准确。内部provider context是本应用追踪元数据，不承诺供应商接受跨服务追踪头。

## 事务与失败的确切含义

请求STARTED写入失败：操作不开始。RESPONSE_READY写入失败：保留已提交业务响应，标记audit incomplete；不能因此自动重试业务。流式响应、模型任务、订单提交分别有自己的生命周期。

策略/提醒/助手/简报/资金/订单watch各有明确事务范围，见[后台图](worker-diagnostics.mmd)。订单receipt已提交后，watch汇总失败不会撤销券商观测。资金事务失败后尝试另写FAILED，存储整体不可用时不能保证终态审计。进程终止可能留下STARTED而无终态，必须按持久状态核对，不能当作成功或重发授权。

账本源事务与业务事件目标事务分开，见[账本图](ledger-origin-diagnostics.mmd)。补发读取原origin，重复flush不重复事实。历史没有来源则明确缺失；诊断修复不改变原财务数据。


## S168 · 策略记录导入

`apps/api/src/routes/strategy-arena.ts`的import具名人类路由→`packages/application/src/strategy-arena.ts`身份/scope/用例→`packages/domain/src/strategy-records.ts`精确分值与序列核对→`packages/infrastructure/src/strategy-arena-adapters.ts`不可变身份/指纹/SQLite。复用管理请求trace/task；无后台run。记录与业务审计同事务，已保存来源声明不等于券商独立验证；实际记录包含broker范围。详情同一固定记录切片，指标缺失不伪造历史。


## S170 · PAPER替代订单

人类订单路由→OrderApplication.human→OrderReplacements→纯数量/身份检查与OrderRepository。两个管理路由复用请求trace/task，原单计划、新草案和来源链接/业务事件同SQLite事务；券商撤单与新提交分别经过既有独立人工确认，不在数据库事务内伪造原子外部成交。未知原单不可重发；后续来源回执改变使旧依据失效。详见[替代契约](order-replacement.md)。


## 预测价格窗口所有者（S171）

contracts/prediction-price-window.ts负责外部/持久化边界，domain/prediction-price-window.ts负责pp纯计算，infrastructure/prediction-price-history.ts负责最多10身份/30GET/30秒和取消，原research_prediction任务及scope不变。React单列请求/观察/读取时点；错误只用安全缺项原因。详见[prediction-price-windows.md](prediction-price-windows.md)。


## 持仓收益材料所有者（S172）

contracts/holdings-contribution.ts负责边界，domain/holdings-contribution.ts负责精确分币种合计，application/holdings-contribution.ts负责人工来源绑定，infrastructure/account-adapters.ts负责规范化内容hash、新报告/索引/审计同事务与读取重校验。保留原研究run，导入事件关联当前HTTP请求；无模型写入口/券商/账本修改。详见[holdings-contributions.md](holdings-contributions.md)。


## 滚动双腿观测所有者（S173）

WheelRollService协调关联和核对，domain/wheel-roll负责独立数量证据/精确情景，wheel-roll-adapter负责SQLite同事务关联及close/open两条wheel.roll.leg.observed；posted=false，继承当前HTTP请求审计，不冒充成交现金流。前后端使用contracts/wheel-roll契约，无模型写入口。


## 期权候选筛选所有者（S174）

research_market保留原任务诊断；application/option-candidate-screen负责权限/分页/来源身份和时间，domain/option-candidate-screen负责精确价差及排序，contracts负责入出边界。来源失败只投影固定缺项，不转发任意异常；无账户或执行端口。


## 组合敞口所有者（S175）

contracts/portfolio-exposure校验材料与报告守恒，domain/portfolio-exposure计算精确映射/FX/净额与绝对额，application校验当前参考时点。research_market沿原诊断；来源声明不作为认证，无供应商/订单端口。


## 多券商读取所有者（S176）

contracts/moomoo-read校验外部响应；infrastructure/moomoo-read-adapter保留原始整数身份与未知金额，multi-broker-read只按部署白名单路由。broker-read-connection沿用持久门控，失败来源单列；application/broker-connections仅投影支持声明，不执行认证。账户任务沿既有诊断，环境未知不按MOOMOO前缀推断；无新增模型工具或执行权限。


## Webull读取与签名所有者（S177）

contracts/webull-read验证来源；infrastructure/webull-signature纯签名，webull-read-adapter固定三个GET并保留未知身份/估值/单位。read-transport在队列结束后生成签名头，公共协议头不进入秘密替换；multi-broker-read固定路由三个券商。应用层能力目录只作声明，配置前缀不证明环境。computer-tools/pi-native-launcher仅增加所导入契约文件的literal读取，不泄露密钥或扩大原生网络权限。


## 更正撤销的事实来源（S178）

contracts/ledger-correction-reversal定义独立DTO，domain/ledger-correction只恢复已允许字段，application/options-ledger核对源事件与全状态，在原事务追加reverseCorrection。HTTP三条具名人类路由只授予窄ledger端口；事件携带reversedEventId和原宿主HTTP关联，跨库projector验证correctionReversal并保持ledger范围。原事件/history不删除，投影失败不重复撤销。
