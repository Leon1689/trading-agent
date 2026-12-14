# Explicit task views and security charts

2026-12-09 · S136 · design v98

本批完成显式任务组件与证券交互图表验收，U03、F06推进VERIFIED。114项原验收正文、29条原话追溯、70项BOBBY均保留。当前56 VERIFIED /51 IN_PROGRESS /3 IMPLEMENTED /4 TODO，58项未完整验收；真实模型、行情和IBKR PAPER仍未联调，不把本地界面验收升级为交易闭环完成。

- 新增/修改：证券卡在实际返回的价格、财务、新闻/分析师间明确切换，独立报价时点不随历史筛选改变。原Source/News/Table和金融图表拆成单一职责React组件，供任务结果和持仓简报复用；只有一个资料类别时不增加多余导航。
- 修改：共享SeriesChart支持指标选择、明确应用日期、错误区间保持上次有效结果、重置、原生模态放大、Esc/按钮关闭和焦点恢复。图、分页表、CSV同一过滤结果，放大沿用同一状态。单点可见、缺值断线、不补零；移动表格横向滚动，窗口不撑宽页面。
- 新增：财务图按报告币种/周期分组，重复期末值不任意选取或连线；全部原记录可核对，图表数据与CSV保留披露时间/重复状态。每股与总额单位分开。源日期不合法不进曲线，但原记录保留。回测权益/现金指标直接使用原结果，不从权益推定缺失现金、不猜测币种。
- 复用：显式研究引用、策略条件澄清、确定性Greeks、Wheel N/P/Q/C、回测明细、未提交订单草案与收件箱OrderCard。研究任务内部固定编排，不读取操作目录循环生成主流程。主导航仍为对话/持仓简报/收件箱；10交易任务工具与Pi原生工具分别计数。
- 权限：放大仅显示本轮已授权资料；scope撤销会卸载卡片和模态，恢复页面滚动，旧金额不残留。默认READ_ONLY，测试仅保存未提交草案；模型未增加确认/提交工具。Pi原生入口、发现/压缩/重试、read/bash/edit/write和独立文件/Shell/网络权限未改动。

验证：5个新增行为测试；53项相关测试通过。完整套件1435通过，0失败/取消/跳过；类型、lint、构建和架构/边界/设计检查见证据。第一次全量1434通过/1失败，是旧纯新闻简报出现多余图表导航按钮；修复单类别导航后保留原禁按钮断言并重跑通过。SVG title多子节点空白由新增测试发现，改为单文本标题；日期受控输入未应用由浏览器发现，改为提交FormData与原生输入同步后重验。保留失败日志，不把修复前结果写成通过。

本地Hono/React合成浏览器证据：45条价格筛到11条，成交量/放大/表/CSV一致；反向日期拒绝而11条保留，Esc回焦点、重置回45条；财务USD/EUR分组，重复2024-12-31两版不进曲线，CSV保留两披露时间；回测现金11条下载；未授权策略返回SCOPE_DENIED，授权后缺预算/风险等明确澄清；Greeks显示Black–Scholes结果和日/百分点单位；Wheel情景C=99且缺政策时BLOCK；READ_ONLY订单草案保持未提交并返回EXECUTION_DISABLED。撤销私人研究scope后所有卡/模态卸载，滚动恢复。390px检查及CSV文件实际回读见附件。以上均为明确合成来源，不代表模型理解质量、真实行情、券商what-if或真实下单测试。

U03验收按六类任务组件本身判定，不宣称全部投资功能完整；F06按已返回数据的证券卡/价格/财务/回测交互判定，不宣称外部历史数据已完整。剩余58项包含未完成本地功能、全量TS迁移、完整对账、模型/行情/券商联调等，保留各自缺项，不缩小验收条件。

## Acceptance mapping

| Requirement | Implemented view | Validation scope |
|---|---|---|
| U03 research citations | ResearchResult / Source / News / TaskCard.sources | safe URLs, metadata, scope removal; synthetic research browser |
| U03 strategy clarification | ResearchAllocationCard / StrategyRuleSummary / questions | explicit missing budget/risk/weights; no assumed values |
| U03 Greeks | Valuation | deterministic BS/CRR display, day and percentage-point units |
| U03 Wheel | WheelSummary / CspCashCoverage | N/P/Q/C and blocking/review reasons; incomplete scenario remains BLOCK |
| U03 backtest | EquityCurve / PortfolioBacktestDetails / RuleBacktestDetails | explicit inputs, observed equity/cash and trades; simulated results |
| U03 order preview | draft_order TaskCard / OrderCandidates / OrderCard | unsubmitted draft; readonly execution rejection; existing preview/approval regression |
| F06 charts | SecurityCard / SecurityCharts / SeriesChart | same metric/range/unit/table/export; native modal and 390px browser |

Reproduce: `node --test apps/web/test/security-charts.test.js apps/web/test/chart-data.test.js apps/web/test/render.test.js apps/web/test/holdings-report.test.js apps/web/test/strategy-workflow-render.test.js apps/web/test/backtest-workflow.test.js apps/web/test/research-origin.test.js apps/web/test/strategy-allocation.test.js apps/web/test/wheel-brief.test.js`; full package test list with `--test-concurrency=4 --test-timeout=120000`; `npm run check`; `npm run build:web`.

The browser used the real local Hono/React app with synthetic providers and explicit pasted data, not a model or actual broker. A synthetic draft was stored; no execution confirmation or broker request occurred. No credentials or authenticated startup URLs were archived.
