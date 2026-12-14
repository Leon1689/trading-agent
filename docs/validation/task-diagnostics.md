# Task diagnostics and account environment evidence

2026-12-09 · S142 · design v104

本批补齐A07中十任务的请求/任务/账户环境诊断链路；A07仍IN_PROGRESS。当前61 VERIFIED /46 IN_PROGRESS /3 IMPLEMENTED /4 TODO，53项未完整。114项原验收、29条追溯与70项BOBBY保持，不将局部诊断覆盖写成全应用追踪完成。

- 新增：严格TaskDiagnostics契约，traceId与taskId只能由可信HTTP/宿主上下文产生，不能放进模型任务参数。Hono任务路由传入服务器traceId，并拒绝返回不同traceId的结果；外来HTTP头不能选择服务器关联ID。旧任务记录可继续读取，明确显示未保存诊断，不能补造历史关联。
- 修改：任务ID在调用领域服务前生成，同一任务的输入hash审计、任务结果和结束审计共用ID；独立并发任务不修改调用方上下文。行情/预测适配端口接收内部诊断上下文，不把诊断字段塞进供应商请求参数、认证头或业务输入。取消后记录同一关联的FAILED状态；原始错误、问题正文和报告内容不进入任务审计。
- 新增：仅在严格输入及必需scope检查通过后记录获准账户引用；尚未读取快照为REQUEST_ONLY/UNKNOWN。匹配账户/快照身份并读取有效快照后，标记SNAPSHOT_METADATA。合成模式优先标SYNTHETIC；仅明确元数据可标PAPER/LIVE/LOCAL_SIM，mode=live或DU前缀都不作为环境证据。元数据不是认证、执行许可或已成交证据。
- 新增：React任务卡提供可展开诊断，展示ID和上述证据边界。隐藏结果不渲染私人诊断；撤权/上下文改变沿用现有取消与结果清理。JSON/CSV/Markdown导出保持完整诊断值；模型展示预算不足时保留traceId，将accounts标null并在omittedPaths明确列出，完整任务详情不被裁剪修改。
- 复用：10个交易任务之外继续保留Pi完整原生read/bash/edit/write、资源发现/压缩等能力；独立文件/Shell/网络权限不变。券商READ_ONLY默认，PAPER/DU逐笔界面Human in the loop，LIVE未授权。没有新建交易动作、审批工具或环境自动升级。

验证：8新增行为测试，20专项、1492全量通过；类型/格式/lint/依赖/运行边界和构建通过。覆盖并发ID、真实SQLite审计、预执行端口上下文、未知/明确/合成环境、禁止伪造参数、拒绝跨账户快照、取消和脱敏、2048字节模型摘要、Hono入站伪造/出站错配、UI隐藏/旧记录/省略语义。初次测试夹具遗漏compute权限且误用证券研究字段，修正为已定义契约；保留初次日志，不修改产品权限或放松输入校验。

浏览器：真实Hono/React、隔离合成账户，核对无效快照UNKNOWN及有效合成快照SYNTHETIC、任务详情与导出JSON及SQLite审计关联、390px布局及撤权清理。缺少账本授权仍显示缺项，未编造Wheel结论。无真实模型/券商、无订单，未申请麦克风权限。

未完成：A07还需覆盖异步聊天启动/后台工作与原生入口跨层统一追踪及完整模块数据流契约，不能以直接任务路由验收替代。账户适配深层网络仍主要携带signal，任务审计关联不代表外部供应商追踪已接通；纯数据/管理HTTP也未全部有账户与任务关联。其余53项按当前矩阵继续，包括原生跨权限防绕过、完整资金/事件/lot、复杂执行、其他个人能力与真实外部联调。

Reproduce: `node --test packages/trading/test/task-diagnostics.test.js apps/api/test/api.test.js apps/web/test/task-diagnostics.test.js`; full suite concurrency4 timeout120000; `npm run check`; `npm run build:web`. No external provider acceptance.
