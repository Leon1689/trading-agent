# Human ledger corrections and immutable audit

2026-12-09 · S134 · design v96

本批补齐W07的人工账本更正流程：持仓N/Q/期初净额与已有期权交易现金流可在持仓简报的账本核对区读取、预览差异并人工保存。整笔USD金额经十进制字符串转换为整数分，累计P只计算一次。更正不创建成交，不推算交割、券商余额或税务成本，不修改合约身份、策略、张数、状态、交割事实或旧未知元数据；原入口与功能保留。

新增严格输入/输出契约、纯更正领域计算、窄应用端口与3条具名人类Hono接口。按标的分页读取已有记录，默认50/最多100笔；需要独立ledger权限、会话、Origin和CSRF。模型与后台不持有此端口，propose不能调用新增更正动作，10任务及Pi原生能力不变。

预览绑定账本sourceId、revision、完整原状态、全部输入及原因/来源，预览只读；保存于原账本事务内重算摘要，拒绝旧版本、篡改、跨库重用、期初范围重叠及无差异。当前状态、不可变history与ledger_events同事务提交；事件新增可选correction字段记录原因/来源/摘要，旧事件仍可读，跨数据库投影保留原scope并可重复恢复。原undo恢复整态但不删除更正事件，尚未新增更正专用撤销界面。

React先明确本次私人账本许可，再手动读取原值；改变金额/对象使预览失效，确认表单只有有效预览后出现。隐藏金额、撤权、标的/版本变化卸载私人输入并取消在途请求；许可绑定当前客户端，不能沿用到更换后的会话客户端。迟到预览不能恢复已撤权界面，保存不是交易授权。

14项新增测试、22项专项与1415项全量通过，包含精确分值、未知元数据、历史/事件原子回滚、旧undo、分页、交割/期初约束、跨库/旧预览、权限/CSRF/错误脱敏及输入/默认私密渲染。类型、lint、format、依赖和主运行闭包、Web构建通过。开发检查曾发现领域字段类型过宽及contracts反向类型依赖，已修正为明确字段联合和独立域类型，未放宽依赖检查。

实际Ego本地合成验收：N从10000.01→10000.03，期初净额-0.01→-0.02，P从79.97→79.96；另一次人工期权费用1.01→1.02后P为79.95，Q保持200。输入变化删除旧预览，390px无页面溢出；实际挂起预览响应、撤权再释放后不恢复私人详情。重启后精确值及4条历史/事件保持，隐藏金额移除更正控件。2次人工更正、0订单；未读取真实账户/模型或申请麦克风。

设计v96仍为54 VERIFIED /53 IN_PROGRESS /3 IMPLEMENTED /4 TODO，60项未完整验收。W07稳定券商事件导入、全部现金/交割来源、冲突收件箱和完整更正撤销闭环继续；本人输入的来源文字不等于验证真实券商。114原验收、29原文追溯、70BOBBY不减项，check:complete保持1。同步修正现行技术/架构首页此前残留的53/61摘要；历史快照不追改。

Reproduce: `node --test packages/ledger/test/corrections.test.js apps/api/test/ledger-corrections.test.js apps/web/test/ledger-corrections.test.js packages/trading/test/ledger-events.test.js packages/ledger/test/opening-editor.test.js`, `npm run check`, `npm run build:web`, then `npm test`.
