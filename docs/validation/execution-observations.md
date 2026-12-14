# Cross-snapshot observations and conflict evidence

2026-12-09 · S135 · design v97

新增可选、明确人工声明的跨快照成交观测登记。稳定键绑定provider/environment/namespace、账户、原始成交ID及固定快照的source/mode/inputAuthority；不从DU前缀、行情mode或价格推断环境。来源声明始终USER_DECLARED，券商选项不是已连接能力。缺原始ID、账户不符、缺来源或合成与真实环境不符列为未决，不补造事件键。

每个稳定键保存全部不同原字段版本及固定快照ID/版本/行号/首次报告引用。重复读取同一快照不增登记版本或重复通知；不同快照追加出处，任何原字段变化（包括格式与后来补充费用）保守视为冲突，不自行选定正确版本。未知费用保持null，不推算现金。固定旧报告保持原证据；登记版本改变使旧报告过期、禁止旧复核。新报告中有跨快照冲突的成交不计入订单窗口汇总。

纯领域合并与窄应用服务，经严格zod及仓储端口落到既有业务records。应用层一个同步事务包含观测、固定报告、最小化broker+ledger范围通知，任一写入失败全部回滚；网络不在事务中，不修改账本或订单。持久身份/事实摘要与引用重复性复核；单批1000行、单键100版本/1000引用、报告2000引用/2 MiB，超限明确拒绝并回滚，不静默截断。没有新SQL表或数据删除。

收件箱对账工作区新增默认关闭的来源声明控件、分页成交证据和展开全部版本/出处，固定报告JSON保留证据。切换快照清除来源确认；客户端改变不继承私人读取许可，撤权卸载并拒绝迟到结果。冲突通知只提醒核对，人工意见不删除或裁决原观测。既有账本更正入口独立使用固定差异预览；本功能不自动过账、关联为成交税务事实或发出订单。

15新增、56专项覆盖跨报告/重启去重、来源与账户隔离、缺身份、冲突保留/汇总排除、旧报告失效、事务失败回滚、持久篡改与限额、Hono身份/CSRF/scope、模型通知隔离和React默认隐私。首次1429测试全过；追加汇总冲突反例后的全量出现1项既有兼容HTTP取消测试超时，单独9项重跑通过，保留失败证据、未确定根因。最终以4并发顺序执行全量1430项通过（最终结果以日志为准），不提高超时或放宽断言。类型/架构/运行闭包/格式/lint/Web构建及出版检查另外执行。

Ego在独立合成数据目录实测首次/重复登记、切换快照清空确认、第二快照冲突、重启读取、最终版本生成冲突不计汇总报告、JSON下载精确回读、撤权后迟到结果清除及390px无页面溢出。原观测数量1与2.00000001、费用null与0.01同时保留；1个稳定键/2版本/4固定报告/1通知；账本保持版本1、订单0。未访问真实券商、模型或行情，不请求麦克风。

W07增加跨快照稳定观测与冲突入口，但真实券商身份/事件联调、交割/公司行为、完整现金覆盖、人工裁决/专用撤销及全闭环仍待完成，保持IN_PROGRESS。整体54 VERIFIED /53 IN_PROGRESS /3 IMPLEMENTED /4 TODO，60项未完整验收；114原验收、29原文追溯与70项BOBBY完整保留。10任务、Pi原生read/bash/edit/write/发现/压缩/重试及独立入口、READ_ONLY默认和独立PAPER逐笔Human in the loop不变。严格complete应继续退出1。

Reproduce: `node --test packages/trading/test/execution-observations.test.js packages/trading/test/reconciliation-boundary.test.js packages/trading/test/reconciliation-monitor.test.js apps/api/test/reconciliation-workspace.test.js apps/web/test/reconciliation-workspace.test.js apps/web/test/execution-observations.test.js packages/trading/test/cash-reconciliation.test.js`; `npm run check`; `npm run build:web`; complete package test list with `--test-concurrency=4 --test-timeout=120000`.
