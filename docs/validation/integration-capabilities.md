# Integration capabilities and background task ports

2026-12-09 · S139 · design v101

本批完成A06「外部适配与后台任务端口」的本地架构验收。现有行情/只读账户/预测/事件端口与独立PAPER网关均已typed；补齐统一、严格的能力说明并复核各后台任务族的生命周期。当前59 VERIFIED /48 IN_PROGRESS /3 IMPLEMENTED /4 TODO，55项未完整。原114验收条件、29条追溯与70项BOBBY均保留。A06通过不等于真实外部源连接验收，后者仍由F13/F26/F32/G05等跟踪。

- 新增：严格IntegrationCapabilities契约与纯应用投影，分别报告FMP、Alpaca、IBKR只读、Kalshi、Polymarket、IBKR PAPER六个适配范围。配置、来源模式、已接入操作、未接入操作、访问约束和连接未验证分列；不返回密钥引用、地址、文件路径或账户ID，不发起网络探测。重复适配器、跨读写范围或同一操作同时可用/不可用被拒绝。
- 新增：设置页沿现有personal能力接口展示可展开说明，不增加主导航或模型工具。外部行情不等于实盘交易；只读与执行各自的配置明确分开。合成模式只列已提供夹具的操作，不把示例当真实连接。
- 修改：PAPER声明仅覆盖现有模拟会话/合约核对/what-if预览/查单，以及人类确认提交、撤单和券商警告；挂单修改、换汇、资金划转、券商OCO和多腿标为本应用未接入。修改草案不等于修改券商挂单；LOCAL_PAPER不等于IBKR PAPER。能力报告仅解释现行边界，不授予执行权。
- 复用并验收：后台持仓简报/条件规则、策略监控、订单只读跟踪、价格/新闻/预测提醒分别持有窄端口；持久租约和观察键去重、失败退避与自动暂停、人工暂停/恢复、AbortSignal取消与迟到结果丢弃、重启租约恢复和同事务通知均已有行为实现。本批重新执行这些正反用例，无需为已有实现再写镜像测试。
- 复用：Pi全部原生能力与配置、read/bash/edit/write、10交易任务与独立文件/Shell/网络权限保持。后台只能读、研究、提醒或拟草案，没有订单确认端口；真实券商每次写入仍须独立Human in the loop，LIVE继续拒绝。

验收映射：行情/新闻/财报日历为read-providers、market-data-adapters与TaskReadPorts；只读账户为broker-read-adapter、TaskAccountReader；两预测平台为prediction-read-adapter和独立平台引用；执行为OrderGateway、IbkrPaperGateway/Transport及仅human暴露的应用确认口。背景任务分别见AssistantJobPorts/AssistantJobService、OrderMonitor、strategy/alert应用端口和窄仓储适配；未把兼容JS入口当主业务实现。

验证：7新增测试（能力投影/契约4、真实Hono2、React1），74专项与1461全量通过，包含原后台任务行为：并发租约、过期租约接管、迟到结果/暂停/取消、五次失败退避暂停、事件去重跨重启、来源回退/冲突、通知提交失败回滚、未知订单只查不重发、实盘/无配置拒绝。完整类型/分层/格式/构建/发布候选检查及实际安装复验另存。检查器验证声明完整性，不代替这些行为用例。

浏览器使用实际本地Hono/React与隔离配置。默认READ_ONLY时只读账户有配置而PAPER未配置；换成专用合成DU/PAPER配置并重启后，仅PAPER配置显示存在，连接仍未验收。能力页刷新不执行操作，六条记录各自保留；键盘Enter展开、390px无页面横溢，界面没有交易按钮。提供者是明确注入的本地只读夹具，不会连接券商；订单记录为0。

未完成：T06完整跨原生能力防绕过、F34/F35复杂执行、真实账户/订阅/模型验收、完整现金和成交对账、其他个人功能仍继续。A06是能力端口及生命周期本地实现验收，不升级凭据验证、市场数据质量或实时执行结论。

Reproduce: capability contract/API/React tests plus assistant-jobs-boundary, order-monitor-boundary, strategy-schedule, market-alerts, prediction-alert and providers tests; full suite with concurrency 4 and 120000ms timeout; `npm run check`; `npm run build:web`.
