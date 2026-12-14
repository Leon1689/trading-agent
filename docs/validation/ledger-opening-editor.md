# Human opening-coverage editor

2026-12-08 · S131 · design v93

补齐Wheel账本期初现金流范围的专用React编辑流程。用户明确截止日（含当日）和已核对来源，先预览旧/新声明、固定账本版本、保持的期初净权利金、N/Q及交易数量；本人再次确认后才保存。预览不写库，编辑表单清除旧预览；隐藏金额移除表单/确认内容，取消及迟到结果不得恢复旧内容。

新增严格输入/输出契约、两个具名人类Hono端口和窄应用服务；沿用既有OptionsLedger事务、history与outbox。保存重新校验账本版本和预览摘要，保留原始整分金额、N/P/Q、交易、草稿、备注及未知历史元数据。相同声明重复保存不增加版本；来源更正需重新预览。账本版本增加会使旧账户归属失效，仍须独立人工核对。人类账本声明不等于券商确认或交易批准，不增加模型工具、订单端口或文件/Shell授权。

同日或更早的已记录现金流重叠仍拒绝；不能通过新编辑入口或旧savePosition表单缩短已声明截止日，避免重新导入已包含的历史现金流。新入口不提供范围移除或净额修改；完整历史undo仍保留原有带审计的整态恢复语义。声明不证明券商历史完整，跨截止日买回、费用与全现金对账继续待逐事件核对。

10项新增测试、19项专项覆盖只读预览、精确负整分/大整数、未知元数据保留、重叠/日期/范围缩短、版本/摘要冲突、人工确认/CSRF、取消、事务失败回滚、重启与隐藏控制；1387全量、类型/分层/格式/构建及出版检查通过。浏览器独立合成账本N=10000.01 USD、Q=200、期初净额=-0.01 USD、单笔净流入79 USD，保存前后P=78.99不变。实际操作重叠拒绝、输入变更失效、人工保存、缩短拒绝、隐藏和延迟预览保护、进程重启及390px布局；没有读取真实账户或创建订单。

W07期初范围专用UI缺项补齐，但真实成交/交割稳定键、完整现金对账、冲突与人工更正等尚未全部验收，保持IN_PROGRESS。整体53 VERIFIED /54 IN_PROGRESS /3 IMPLEMENTED /4 TODO，61项未完整验收。原114验收、29追溯及70项BOBBY保持，严格整体检查仍退出1；Pi原生、10任务、READ_ONLY与独立PAPER逐笔界面确认保持。

Reproduce: `node --test packages/ledger/test/opening-editor.test.js packages/ledger/test/opening-coverage.test.js apps/api/test/ledger-opening.test.js apps/web/test/opening-editor.test.js`, `npm test`, `npm run check`, `npm run build:web`.
