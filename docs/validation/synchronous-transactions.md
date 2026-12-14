# Synchronous repositories and ledger/event consistency

2026-12-09 · S141 · design v103

本批完成A05「仓储和事务边界」的本地工程验收。当前61 VERIFIED /46 IN_PROGRESS /3 IMPLEMENTED /4 TODO，53项未完整。原114项验收、29条原文追溯与70项BOBBY保留，未把数据库一致性当作真实券商或完整对账验收。

- 新增：共享同步事务保护，三类SQLite仓储在执行前拒绝async、绑定async及生成器回调；返回Promise、跨realm Promise和thenable时回滚本地写入，不调用then。修复账本仓储原先直接提交异步返回、业务事件仓储仅靠instanceof Promise且异步函数可能已经运行的问题。记录仓储保留原有错误码，业务事件继续使用SAVEPOINT与外层业务事务组合，账本/记录仓储继续拒绝嵌套BEGIN。
- 修改：账本commit必须处于应用调用方事务内，校验当前版本+1、完整before/after状态、事件sourceId/eventId、版本、action和SHA-256。不一致在首次UPDATE之前拒绝；提交仍把当前账本、不可变history与ledger_events一起写入。历史未知元数据不剥离，失败不改原JSON字节，不自动修复或迁移金额。
- 复用并验收：SQL与乐观版本在infrastructure仓储；应用层经窄端口划定业务事务。订单审批消费/资金占用/状态和outbox同事务，提交前另一连接可观察持久事实；网络发生在事务外。账本源数据库内当前状态/历史/outbox原子，跨业务库通过sourceId+revision+eventId幂等投影，目标事件和投影游标同事务；目标失败后重放，不声称两库全局原子。
- 复核：58处应用事务回调没有await；基于当前TypeScript类型读取直接调用返回值，未发现Promise/thenable调用。进一步查看local-paper/conditional的preview为同步本地计算，research-follow和strategy生成的是未提交草案，通知是同库记录，账本/资金/监控使用具名仓储端口。该检查说明当前源码，不是对任意JavaScript回调的I/O沙箱；未声称SQLite事务覆盖所有文件系统或原生JSONL操作。网络/原生防绕过仍由T06等单独验收。
- 复用：股票/期权账本规则、审批过期重核、10模型任务、Pi完整原生read/bash/edit/write与资源/压缩能力保持；券商READ_ONLY默认和独立PAPER/DU、人类逐笔界面确认不变。本批无业务数据迁移、真实账户读取或券商写入。

验证：10新增行为测试（8项三仓储同步边界/嵌套回滚、2项账本版本/身份/摘要/原始字节/触发器故障）；143专项与1484全量通过。既有订单测试增加网关preview/session/positionEffect/submit时当前连接不在事务的断言，并用第二连接核对审批已消耗及状态/outbox已提交。已有账本/订单/监控/策略/偏好/通知/对账/任务测试覆盖乐观冲突、审计失败回滚、幂等、取消及恢复；全量包含发布打包与真实Pi SDK的本地能力验证。

浏览器：实际Hono/React、隔离合成AAA账本，无券商连接。人工预览将N从10000.01更正为10002.03 USD，测试服务仅在自身测试数据库注入outbox失败触发器。人工点击保存返回脱敏错误/traceId；持仓原字节值、history、events均与失败前一致，revision=1。移除故障后重新预览并人工确认，revision=2、history=2、events=2；Q=200、期初P=-0.01保持，刷新回读金额一致，390px无横溢，订单0。失败注入控制不进入产品HTTP、配置或工具接口，未申请设备权限。

未完成：53项继续包括T06完整跨原生权限、完整事件/现金/lot与复杂执行、其他个人功能、真实模型/行情/券商联调。A05只说明仓储/事务/一致性边界及当前本地行为，不能因此提升W07全部事件真实性或G05外部验收。

Reproduce: shared-transaction-boundary and ledger repository-transaction tests; existing ledger/storage/event/order/budget/worker/strategy/memory/notification/reconciliation suites. Full suite concurrency 4, timeout 120000ms; `npm run check`; `npm run build:web`. Typed call inventory covers 58 current application callbacks; not arbitrary JavaScript side-effect proof.
