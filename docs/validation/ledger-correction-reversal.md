# S178 validation: reviewed ledger correction reversal

## 账本更正专用撤销与版本核对（S178，2026-12-11）

v139推进W07本地更正闭环：在原更正工作区加入专用撤销上下文、差异预览和本人确认。当前仅限最新账本变更是该标的applyCorrection；后续任何变更（包括其他标的）均拒绝直接撤销，须另行核对当前值。此限制明确显示，不以整库undo代替有来源的更正撤销，也不声称任意历史选择性撤销已实现。旧undo路径保留原语义。

源事件ID/源库ID/版本/事件类型与实体、完整当前及原状态hash、原更正预览摘要一起核对。仅从旧持仓或原期权交易提取允许更正的字段；身份、状态、合约数量、交割、期初覆盖、其他标的及未知元数据均不得借撤销变化。重建后完整状态必须与原状态相符（仅版本递增），恢复金额仍走确定性费用/覆盖/交割约束。撤销依据和原更正事件写进新审计，原事件、历史和未知字段保留；不提交订单或改变券商成本。

保存进入原账本同步事务，重新核对当前版本、原事件和预览摘要，状态/history/outbox同时提交。重复、过期、跨库、取消、伪造scope/来源/摘要和其他变化均拒绝；追加的revision按本次成功提交返回。跨库投影沿原始HTTP诊断与ledger范围传播，失败可重放而不重做账本。三条独立human路由沿cookie/Origin/CSRF和ledger权限；模型提议schema不接受reverseCorrection，无新增模型工具。

90专项/1763全量（8新增）通过：持仓/期权现金流精确恢复、未知元数据与其他记录保留、原事件不变、重开回读、跨连接竞争、后来变更、重放、跨库身份、原因/来源/摘要变化、完整状态/历史/原审计篡改、三处写入故障原子回滚、取消、事件投影与真实Hono诊断/权限、React初始只读显示。构建在全量测试之前，原10任务、Pi原生和其他验收条件保持。

独立Hono/React合成账本浏览器：基线含TEST名义成本5000.01、P100/Q100及已保存的一分钱更正；预览明确5000.01→5000.00USD。修改原因清预览，撤销scope清原原因/资料；重开再核对后仅一次人工保存，账本rev2→3、N5000/P100/Q100，重读显示没有可直接撤销候选。隐藏金额与退出移除私人控件；390px无页面溢出，差异表312px/输入254px，桌面与手机截图已看。原2事件逐项不变，新增1撤销事件及投影含原sourceEventId和HTTP关联；0真实券商/模型/订单，服务停止。未将合成账本当真实成交/现金对账。

W07仍进行中：真实成交/交割/公司行为、完整资金与来源冲突闭环继续；任意历史撤销需另做依赖核对，本批不绕过后续变更。新控件当前中文，F43完整三语继续。114原验收/29追溯/70BOBBY不变，65 VERIFIED /46 IN_PROGRESS /3 IMPLEMENTED /0 TODO，49未完整。


Executed: all ledger tests, ledger-origin, Hono correction and Wheel-cost, React correction tests (90); full repository Node test list at concurrency 4 (1763). No failures/skips/cancellations. Synthetic database only; real broker events were not read. Evidence and screenshots are archived in the knowledge base.
