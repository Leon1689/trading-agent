# Declared cash-flow reconciliation

2026-12-08 · S132 · design v94

在既有固定版本对账报告加入可选现金流核对。React一次明确选择一个币种，填写期初余额、含时区时点与来源，选择独立已入账净现金流CSV；完整性默认不声明。CSV限制UTF-8、2 MiB、2000行及7列，支持引号/换行，拒绝不合法金额、无时区/超毫秒日期及未知字段。不替用户推算成交结算现金，不重复估算佣金，不做FX换算。

现金金额以1e-8定点整数计算。只有唯一币种余额、明确券商现金口径和时点才能计算；区间为(期初,期末]。事件ID完全一致才去重计一次；同ID内容冲突、账户/币种不符、越界或缺失口径列为未决，保留全部原观测，不丢弃冲突行。未知不当零，核对失败不显示看似完整的合计。未声明完整时显示UNVERIFIED；MATCH_DECLARED/DIFFERENCE_DECLARED仅指本人声明范围的算术结果，始终标明USER_DECLARED_EVIDENCE，不证明券商历史完整。

沿用现有具名Hono端口→对账应用服务→纯领域计算→固定报告仓储。严格zod输入/输出，摘要不携带现金逐笔；报告详情与JSON导出保留原记录，旧报告兼容。React编辑或读取文件使用最新输入，切换账户/快照清除现金数据，关闭授权工作区卸载私有内容；迟到文件不得恢复旧输入。没有新增模型工具，不修改N/P/Q、业务现金、订单或持仓，不调用交易端口。

14新增、37专项、1401全量及类型/分层/格式/构建/出版检查通过。独立合成浏览器实测4条输入、3个唯一事件（重复存款100只计一次、交易-70、独立手续费-0.01），净额29.99，期初1000与快照1030差额0.01；修改期初1000.01后声明范围计算一致。验证文件读取期间编辑、快照切换/隐私撤回、JSON导出精确回读、重启读取及390px布局。没有连接真实账户、读取密钥或提交订单。

W07新增声明现金流计算和可追溯报告，但真实完整现金源、跨报告稳定事件过账、成交/交割/公司行为、纠错与撤销闭环仍未全部完成，保持IN_PROGRESS。整体53 VERIFIED /54 IN_PROGRESS /3 IMPLEMENTED /4 TODO，61项未完整验收；114验收、29追溯及70项BOBBY不减。Pi原生、10任务、READ_ONLY与独立PAPER逐笔界面确认保持，严格整体检查仍退出1。

Reproduce: `node --test packages/trading/test/cash-reconciliation.test.js packages/trading/test/reconciliation.test.js apps/api/test/reconciliation-workspace.test.js apps/web/test/cash-reconciliation.test.js`, `npm test`, `npm run check`, `npm run build:web`.
