# 交易接口和数据边界

2026-12-13 · S226 · 本地工程验收 E03、E06。对应版本的复核命令与完整批次结果见 [验收记录](validation/input-and-response-contracts.md)。下表的短文件名通常指 `packages/contracts/src/`，外部系统的授权与连通性单独验收。

## 入口、数据和反例

| 入口 | 校验与失败处理 | 行为测试入口 |
|---|---|---|
| HTTP 请求 | `http-parameters.ts` 拒绝未声明查询、重复键、非法转义和路径分隔符。`apps/api/src/http.ts` 限制体积并校验类型。会话与授权来自服务端，写请求另验来源及 CSRF。 | `apps/api/test/api.test.js`、`request-diagnostics.test.js` |
| 任务及模型 | `task-tool.ts`、`trading-tasks.ts` 按任务解析参数与返回值。`native-model-protocol.ts` 识别原生消息和事件，工具调用重新检查名称、结构、权限和上下文。文本不能给出本人确认或模型提交权限。 | `packages/trading/test/task-registry.test.js`、`native-model-projection.test.js`、`native-tool-dispatcher.test.js`、`task-freshness.test.js` |
| 配置 | `application-config.ts` 与 `deployment-config.ts` 在合并及使用时校验允许字段、范围及来源配置。文件读取先验证原始字节，错误的文件不能靠后续覆盖值修复。 | `application-config-loader.test.js`、`deployment-config.test.js`、`native-config-boundary.test.js` |
| 文件与图像 | `files.ts`、`image-input.ts`、`image-bytes.ts` 与文件适配器分别检查声明、格式、大小和字节。文件内容作为资料，不能授予工具权限。 | `files-boundary.test.js`、`apps/api/test/chat-images.test.js` |
| 只读供应商 | `provider-request.ts` 覆盖 15 个操作。实际适配器先解析来源行和单位，`provider-response.ts` 再核对投影、标识、来源、只读属性及时间。可选资料不可用时保留缺失。仅显式样例模式走配置样例，带合成标记。 | `providers.test.js`、`market-adapters-boundary.test.js`、`broker-prediction-adapters.test.js`、`webull-read.test.js`、`moomoo-read.test.js` |
| 持久化与导入 | SQLite 记录列和正文中重复出现的标识、版本、时间必须相等。事件还检查序号、归属和作用域。各业务仓储校验领域记录。新账本命令按动作允许字段，历史草案在批准时重验。持仓股数精确至六位小数，表单金额用美元，v2 归档金额用整数分，混用就拒绝。 | `event-repository.test.js`、`storage-boundary.test.js`、`fixed-reconciliation.test.js`、`data-archive.test.js`、`packages/ledger/test/ledger.test.js` |
| 兼容入口 | 旧宿主单独校验输入和来源。旧账本模型工具仅可读和提草案，外层参数与内层 JSON 均校验。旧宿主连接用的令牌不转发给业务处理器。 | `compatibility-boundary.test.js`、`ledger-origin.test.js`、`apps/trading-agent/test/ui-dom.test.js` |
| 成功与错误响应 | [服务端契约表](../apps/api/src/response-contracts.ts) 按请求方法和路由模板定位类型。会话、一次性确认和事件流走专用处理。普通响应移除私有字段，检查 JSON、资源归属和 DTO。错误带错误码和追踪号，字段错误不得回显原始服务数据。 | `apps/api/test/api.test.js`、`apps/api/test/chat-stream.test.js`、`apps/web/test/client.test.js` |
| 分页、时间、取消 | 普通列表检查范围、总数与剩余页，聊天历史按时间和编号复合游标取页。日历日和带时区的时间点分开解析。缺少有效时点保留未知。浏览器读请求 30 秒，事件流按有效帧刷新等待，写请求 120 秒。写超时或断线提示结果待核对，禁止自动重发。 | `apps/web/test/client.test.js`、`stream.test.js`、`turn-projection.test.js`、`packages/trading/test/chat-jobs-boundary.test.js` |
| 断线恢复 | `chat-stream.ts` 与 `apps/api/src/routes/chat-jobs.ts` 绑定会话、任务和权限，单页至多 100 条，校验严格递增与末端游标。全局序列允许跨任务间隔。读取已持久化事件使用 GET，恢复读取不再次启动发送操作。 | `apps/api/test/chat-stream.test.js`、`apps/web/test/stream.test.js` 及 S226 浏览器和重启证据 |

## 扩展数据与边界

`wire-json.ts` 在解析前识别同名键和转义后的同名键，拒绝有歧义的对象成员及过深结构。字节入口使用严格 UTF-8，解析后的数字必须有限。供应商的精确整数和金额继续保留原始数字字面值。

业务命令拒绝未知字段。原生 SDK 扩展、外部原始资料列和已保存的历史账本元数据可保留额外 JSON，避免损坏原件。扩展字段无法设定账户权限、金额单位、提交或确认状态。任务外壳中的动态参数还需通过所选任务的具体契约。文件、模型文字和样例只提供内容，不能据此认定真实交易发生。

## 路由覆盖复核

可选端口全部装配时，测试从 Hono 的路由表枚举 172 个私有接口，逐项与响应契约表比对。每个接口检验未知查询，60 个动态路径检验编码分隔符，130 个写入口检验未声明字段，合计 362 次拒绝，业务调用计数为零。另对全部响应契约传入四组无效根值。测试覆盖这些边界条件，外部数据质量、实际订阅和真实交易结果均未据此认定。
