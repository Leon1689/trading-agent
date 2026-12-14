# Task diagnostics and account environment evidence

2026-12-09 · S143 · design v105

本批续接A07，将聊天请求、持久排队任务、Pi模型工具、流式事件和审计关联起来；A07仍IN_PROGRESS。当前61 VERIFIED /46 IN_PROGRESS /3 IMPLEMENTED /4 TODO，53项未完整。114项原验收、29条追溯和70项BOBBY保留，诊断扩展不提升交易或原生权限。

- 修改：Hono同步聊天把服务器traceId经可信observer传到ChatTurn；排队聊天从已保存job.correlationId取原请求关联，经过ChatTurn→宿主工具binding→十任务runtime。每个领域任务仍有独立taskId，聊天执行有独立runId；pi.event审计带同一traceId。CLI/兼容直调无HTTP请求时使用本轮新runId作为关联，不由模型toolCallId决定。用户消息、模型参数和HTTP body不能声明traceId/runId来冒充宿主。
- 修改：排队请求幂等重试保持最初traceId；恢复读取、查询状态和事件重放不覆盖原关联、不重新执行模型或任务。失败/取消沿用原生命周期与脱敏错误，既有JSONL/会话恢复、分支和压缩能力不变。
- 新增：当前轮次与历史元数据可以返回原请求traceId，但仅限原浏览器身份且本轮明确scope覆盖原任务；缺权限、跨浏览器未重新授权或旧导出缺字段时不补造或暴露原关联。history/current查询增加严格校验的allowedScopes，未知/重复query字段和非法scope拒绝。此声明只影响当前授权读取，不授予执行。
- 新增：React当前轮次和历史详情可展开“本轮请求与任务关联”，显示原请求及轮次ID；各任务卡继续有独立taskId及同一traceId。作用域改变立即隐藏旧轮次诊断并中止旧查询，重新加载按当前scope读取；历史详情在无法读取时不显示旧trace。重授权只恢复已有结果，不能作为新模型运行或下单许可。
- 复用：Pi官方AgentSession/SessionManager与10任务保持；read/bash/edit/write、资源、文件、Shell及网络分别受控。券商仍READ_ONLY默认，PAPER/DU必须逐笔界面Human in the loop，LIVE尚未授权。诊断没有审批凭证、会话cookie、原始凭据或订单提交接口。

验证：7新增测试，73专项、1499全量；类型、格式、lint、架构/运行边界和构建通过。专项覆盖Hono同步/排队完整链、实际Pi AgentSession调用assess_position并落盘事件、scope与浏览器身份控制、重授权保持原trace且不重跑、伪造参数与invalid trace拒绝、失败fallback、事件重放与并发独立taskId。初次回归发现历史列表泄露新增trace，保留原隐私断言并修复为权限/身份受控，未删除失败测试或弱化要求。

浏览器：真实本地Hono/React和官方Pi SDK，仅将模型传输替换为明确固定合成回复；无实际模型API或账户。发送AAA研究，实际触发assess_position，任务诊断、当前轮次及历史恢复的trace一致；重载/继续读取/历史查看不增加模型调用，移动390px布局与撤销compute后诊断清理通过。合成回复明确缺参，未制造行情或交易，订单0；未申请设备权限。

未完成：A07仍需覆盖所有后台策略/提醒/原生独立入口以及其余管理请求的完整关联和数据流契约；本批不是外部模型或全部原生MCP追踪验收。其余53项继续包括完整原生权限防绕过、真实资金/事件/lot与复杂执行、个人功能和外部真实来源联调。

Reproduce: `node --test packages/trading/test/chat-jobs-boundary.test.js packages/trading/test/chat-turn-boundary.test.js packages/trading/test/pi-session-runtime.test.js apps/api/test/chat-stream.test.js apps/web/test/turn-diagnostics.test.js`; full suite concurrency4 timeout120000; `npm run check`; `npm run build:web`. No external provider acceptance.
