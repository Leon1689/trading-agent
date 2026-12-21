# 任务工具与兼容操作目录

## 2026-12-21 · v246 · IBKR 电脑端

[本机操作](validation/ibkr-desktop.md)没有新增模型工具。单句填写仅更新表单。合约选择和 `draft_order` 只准备草案，订单审批、警告、换汇与资金跟踪仍通过各自的本人接口。

- `POST /api/strategy-research/detail` 可附 `paperCheck` 或 `paperClose`，两者互斥。都要绑定本人当前的 `accountId`、`selectionRevision`、固定记录和区间，并核实 `broker`、`portfolio`、`compute` 及该策略的其他许可。只允许有内部结算记录的本人导入美元仿真。未请求对照时不附加对照数据。
- 成交先查最新快照。可另传 `paperCheck.history` 的 `snapshotId` 和 `snapshotRevision` 锁定该快照，再核对同账户历史。多重归属和矛盾线索计入冲突。报表请求的 `paperClose` 要求 `dedicatedAccountConfirmed: true` 和日期严格递增的 `days`。每个日期含 `cashCents`、`valueCents`、`positions`。缺明细为 `null`。详见[核对契约](../packages/contracts/src/strategy-paper-close.ts)及[可接受报表](strategy-records.md)。个人策略的导入与详情请求在解析时核实数字原文，避免超精度值被静默改写。
- `POST /api/human/funding/status` 可在 `refresh: false` 时携带 `useProtection`，须完整提交本次提供的 `snapshotId`、`source`、`receivedAt`、`expiresAt`、`fingerprint`。服务端再次复核当前版本、会话和时间。该请求本身不会确认跟踪、转账或下单。
- 条件及组合仍使用 `/api/human/order-studies/` 下的原接口。创建、检查、取消和读取都核实原条款及固定版本。对照各腿规则与参考股票不能产生原生订单执行能力。

## 2026-12-19 · v241 · 提醒回执核对

工作台的 `POST /api/human/iphone-alerts/verify` 只接收加密的 `reply`，或接收 12 位 `code` 与通道 `via`。手输走 DIRECT 或 RELAY，扫码的完整回执仅在当前电脑验证。返回 MATCH、MISMATCH、EXPIRED、BUSY 或 UNAVAILABLE，不返回订阅、明文、密钥或授权。匹配时仍须由本人执行独立的 `enroll`。在公开版手输成功后，后者也可以接受本机核对过的 `code`。

公开的[短时服务](validation/iphone-pairing.md)只提供两种数据操作。手机通过 `POST /v1/drop` 放入定长密文和摘要，电脑通过 `POST /v1/take` 取回一次。不能列出记录或代理任意请求。两条路径均不属于模型工具。

## 2026-12-18 · v239 · [双向短码](validation/iphone-pairing.md)

启用私人手机服务时，`POST /phone/alerts/invite` 接收 12 位电脑码，返回本次邀请与到期时间，设置独立的临时 HttpOnly Cookie。`POST /phone/alerts/receipt` 仅接收同一临时连接的加密回执，经校验返回 12 位手机码与期限，随即清除临时 Cookie。它们不提供绑定、推送、账户或订单操作。浏览器的研究会话和通知交接使用不同 Cookie。

桌面 `POST /api/human/iphone-alerts/enroll` 要求本人核对。私网模式使用已暂存回执对应的 `code`，本地传输模式使用 `reply`。两个字段只能选一个，确认字段仍为必填。配对与单条发送的审核各自独立。

## 2026-12-18 · v235 · 研究与回执

- `POST /api/strategy-research/detail` 可附 `paperCheck`，仅含 `accountId` 和 `selectionRevision`。本人须已选择匹配的模拟账户并具有 broker、portfolio、compute 以及固定策略所需权限。响应的同名字段包含快照版本、接收时刻、五类计数及最多 20 个导入记录内的差异。未请求时双方均无此字段。只使用已保存的快照。
- 本机演练的逐腿查询复用 `POST /api/tasks/research_market` 的 `ibkrOptions` 和 `selection`，不增加模型工具、确认、下单或改单入口。
- `POST /phone/ask` 在上次状态明确为 FAILED 或 CANCELLED 时要求 `restartAfter` 精确指向该请求。新问题使用不同的请求编号，从空对话开始，消耗剩余配额。成功追问和内部结果查询沿用原协议。

## 2026-12-17 · v233 · 手机与提醒

桌面人机界面使用 `GET /api/human/mobile`，`POST /api/human/mobile/link` 和 `POST /api/human/mobile/revoke` 管理配对。另有 `GET /api/human/iphone-alerts` 和同一前缀的 `POST` 操作 `invite`、`enroll`、`disconnect`、`preview`、`send`。提醒邀请有效期至多 5 分钟，确认仅限单个通知。研究配对与提醒互不继承。

[私人手机服务](private-mobile.md)仅接受 `POST /phone/state`、`/phone/request`、`/phone/disconnect`、`/phone/ask`、`/phone/result`、`/phone/costs` 及静态资源。查询只读取当前设备、当前授权绑定的范围。研究使用既有任务工具，模型工具总数不增加。语音由浏览器转写，应用没有接收原始录音的接口。

`research_market` 继续使用十个已有任务入口。在 `ibkrOptions` 里按本人指定的方向加入 `rulesSide` 可读取股票或期权合约规则。股票用 `symbol`，期权另加 `month`、`right`、`strike` 和 `expiration`。股票须是现有美股期权研究入口可唯一识别的标的。仅接受当前 PAPER 账户的方向和合约，数据不进入审批。订单类型、有效期和账户授权三者分开。

## 2026-12-16 · v232 · 对话选工具

保留十个交易任务名。`research_market` 的 `companyBrief` 接收 `symbol`、可选 `cik` 及 `ANNUAL / QUARTERLY / LATEST / DISCLOSURES` 任一 `view`。`ibkrOptions` 另行调用，按月、方向和行权价定位合约。手动调用此查询时携带匹配的 `selection`。模型工具从宿主当前会话取得选择，不接受请求中的账户编号。`assess_position` 的 `showStockCost: true` 请求仅在本人页面显示股票成本。`costScenario` 做单独试算，互不混用。

本人界面使用 `POST /api/human/stock-costs/view`、`preview` 或 `save` 读取成本和核对首次持仓。`POST /api/human/long-options/context`、`preview` 和 `save` 管理多头回单。每笔记录校验账户、账本及绑定版本和预览摘要。`POST /api/human/ledger-bindings` 确认这一版归属。模型工具不能提交这些请求。详情见[使用说明](deepseek-workbench.md)。

## 既有任务与兼容入口

2026-12-06，design v18。当前所有模型入口统一使用以下 **10个交易任务工具**；原生read/bash/edit/write等按独立配置另计并披露实际总数。模型没有确认/提交工具，审批只通过界面Human in the loop。

`research_market`、`assess_position`、`suggest_cc_roll`、`suggest_csp`、`design_strategy`、`backtest_strategy`、`draft_order`、`reconcile_account`、`research_prediction`、`prepare_portfolio_brief`。

输入、输出与权限见[设计](agent-design.md)、[任务契约](../packages/contracts/src/trading-tasks.ts)和[统一注册](../packages/agent-runtime/src/task-tools.ts)。主React/Hono不调用通用/api/operations；具名接口见[技术设计](technical-design.md)。

## S275 重连后查不到原单

`POST /api/orders/:id/refresh` 和 `draft_order` 的 `refreshExisting` 只读券商。对于已获编号、此前未终结的接收记录，列表未匹配后显示 `state.kind=UNMATCHED` 和 `reconciliation=NOT_FOUND_NOT_PROOF_OF_FAILURE`。已发出的撤单仍保持撤单待核状态。收件箱以 `lookupGap.since` 记录首次缺口，模型的任务投影只返回待核标记和已知历史，不暴露该详情对象。收件箱详情只包含已筛选的 `kind` 及适用时的 `status`。原回执保留在 `receipt`。重复缺失不增加相同版本。首次缺失使旧人工卡失效，新快照核对通过后才清除缺口。任务层仍报告 `PARTIAL`。见[重连复核](validation/ibkr-paper-orders.md)。

## S264 真实本地模型拟单与已有订单状态核对

`POST /api/tasks/draft_order` 用 `accountId`、`draftId`、`refreshExisting: true` 查询已有订单。`activity` 为 `STATUS` 或 `DRAFT`，历史记录可缺省。`submitted: false` 仅描述本轮操作。选定账户和请求绑定前后均需核对。未查到时保留原单和 `NOT_FOUND_NOT_PROOF_OF_FAILURE`，不得据此判定失败。`GET /api/order-drafts` 和 `GET /api/inbox` 的订单受账户选择约束。`POST /api/orders/:id/refresh` 只查原单。详见[单笔查单与回放](conversational-trading.md)。

## S263 历史期权链与供应商六项指标核对

POST /api/tasks/research_market 接受独立的 alphaOptions。market 许可用于历史行情，期限天数或流动性筛选和按量排序还需 compute。只读操作 market.alphaOptions 仅走固定主机。公开演示限 IBM 且不指定交易日。返回的快照、合约统计与原始指标不授予交易权限。精确时刻、单位及乘数缺口保留 PARTIAL。配置见[来源说明](provider-setup.md)及[官方历史期权接口](https://www.alphavantage.co/documentation/#historical-options)。

## S262 四家券商分别核对与部分失败提示

GET /api/accounts 的 checks 可选，仅返回各家的 broker、configured、matched、outcome 和 reason。全部不可用时保留空账户数组及 BROKER_SOURCES_UNAVAILABLE。POST /api/human/broker-read 下的 connect 在原子事务内更新 lastCheck.checks，status、disconnect 保留历史标识。旧记录无分项，合成模式不能提供券商匹配证据。无原始报错、认证或地区推断。

## S261 RockFlow受限只读接入与能力核对

复用 GET /api/capabilities/personal、GET /api/accounts、POST /api/positions/activity 与 POST /api/human/broker-read 下的 status、connect、disconnect。brokerConnections 中四行 inputMode 必须一致，synthetic 时全部 BLOCKED。CONFIGURED_UNVERIFIED 不代表登录。选中账户以 ROCKFLOW-S- 加部署白名单标识区分，模型和前端均无法设置厂商工具、参数、授权、凭证或目标地址。TOOL_CONTRACT 表示目录需复核，ACCOUNT_IDENTITY 表示账户或环境无法确认，UPSTREAM_AUTH 表示授权不可用。授权失败后不自动重登。

## S260 模拟换汇与逐次审批

收件箱 POST /api/human/conversions/status、review、confirm、release、reconcile 绑定本人会话、accountId 和 selectionRevision。除 release 外均需显式允许 market、portfolio、trade、compute、broker。status 读本地记录，其余传入 revision。review 的 CONVERT 传 source 为 USD、target 和正数整分字符串 debitMinor。ACCEPT、DECLINE、CANCEL 分别传原 conversionId。confirm 仅附原 challengeId、humanConfirmed 和 acknowledgeMarket，两个声明均为 true。release 只传账户、选择版本、revision、challengeId。reconcile 传原 conversionId。接收、失联和撤单请求都需另行查回。浏览器无法设置实际网关地址、合约编号、报文方向、券商警告编号或成交结果。

## S259 模拟改单与逐次审批

POST /api/human/amendments/status、review、confirm、release、reconcile 绑定本人会话、accountId、selectionRevision、orderId 和 revision。status、review、reconcile 要求 humanReviewed 为 true。review 只接受 MODIFY 加 targetLimit 或无价格的 ACCEPT、DECLINE。confirm 交回本次 challengeId，humanConfirmed 与 acknowledgeWorkingOrder 都为 true。release 仅附 challengeId。核对最长 120 秒，受试算、原警告和确认期限限制。回执未知、接收或超时未决只能独立 reconcile。收到拒绝或未发送记录后，可重新核对。警告等待逐次人工处理。唯一可选配置为 execution.ibkr.amendmentAccountIds 字符串数组，必须是已启用的 IBKR_PAPER accountIds 子集，默认关闭。

## S258 跟踪资金调整与券商现金核对

收件箱的 POST /api/human/funding/status、review、confirm、release 均绑定本人会话、accountId 和 selectionRevision，不接受查询参数。除 release 外还需要 allowedScopes 包含 portfolio、trade、compute、broker 及计划和历史来源要求的范围。status 仅在 refresh 为 true 时请求新快照，读取未完成、失败或被取代时拒用旧记录。review 要求 planId、planRevision、trackingRevision。SET 另需当前 snapshotId 和正数整分字符串 capitalMinor。PAUSE 不接受新金额或快照。人工确认卡最长有效 120 秒，提前受计划和账户快照时限约束。confirm 仅接受同会话原权限、challengeId、humanConfirmed 与 acknowledgeNoTransfer 均为 true。release 只用本次绑定加 challengeId 作废。状态保留最近 30 条摘要。调额会暂停计划，清除当前快照、清单及下次运行指针，另行更新快照和恢复计划。跟踪审批不划款、不下单、不替代原有交易审批。

## S257 策略监控与模拟环境核验

POST /api/strategy-monitors/session 是本人发起的只读核验。只接受 id、expectedRevision、accountId、selectionRevision、humanReviewed=true 和 allowedScopes。需 portfolio、trade、broker 及监控和数据本身所需权限。要求已选中同一 DU 和相同选择版本，监控尚未结束，具有独立 PAPER 白名单和同一只读网关。仅通过固定 GET /iserver/accounts 查询，绝不切换账户。合成、未配置或不同网关只给本地状态。回包包含 observation、readRevision、mode=PAPER_DRAFT_ONLY、submissionAuthorized=false、requiresHumanConfirmation=true 和绑定字段。只读断开、切换账户及更改监控版本会使迟到结果失效。结果只表示读取时刻。

## S256 跨策略账户仓位与净值保护

使用原 GET、PUT /api/execution-budgets 管理白名单。可选 protection 须同时 acknowledgeProtection=true。pauseAtNavMinor、maxGrossMinor 为正整数美分字符串，minCashMinor 为非负整数美分字符串，maxDrawdownBps 为 1–10000 基点，maxAgeSeconds 为 1–3600 秒。重置 resetProtection 或移除 removeProtection 需要旧、新状态同时 PAUSED 且独立确认。移除时省去 protection。已有保护不能通过遗漏字段移除。

本人 POST /api/execution-budgets/check，仅允许 accountId、revision、selectionRevision、refresh 和 allowedScopes（broker、portfolio、trade 各一次）。refresh=false 只查本地。true 先作废旧复核，再通过独立只读端口保存快照。结果始终 executionAuthorized=false、orderSubmitted=false。本人确认卡只携带核对指纹、版本、来源类型和时效。服务端在实际消费前重新检查。缺少有效材料会阻断，撤单及拒绝警告保留。

## S255 美股期权合约身份与订阅行情边界

POST /api/tasks/research_market 的 行情条件放在 input.options，input.optionScreening 可选 requireReportedEquity。仅在显式启用时筛选同标的、单一股票、分配和数量明确且一致的主档。optionScreening.contractCoverage 按行情页列出主档页数、匹配数量和末页状态。supplierMetrics.reporting 独立保留两种时间、来源声明和合约条款。交易层不接收主档推断值。

## S254 公开期权合约筛选与供应商指标时点

POST /api/tasks/research_market 接受单独的 input.taifex。须允许市场数据，明确商品、方向、排序、每页条数和页码。末页前的分页须携带同一快照，支持按系列、日期、剩余日历天、成交量、未平仓量、最大价差和双边报价筛选。仅首读或刷新调用公开数据。供应商未提供的时点保持未知，完整性为 PARTIAL。

## S253 通知渠道配置与单次远端投递

GET /api/inbox/push 仅读本机配置状态。POST /api/human/notification-push/preview 只收 id 和 revision，在本机核对并返回记录或 60 秒会话凭据。POST /api/human/notification-push/send 需同一会话、原预览和单次明确同意。只有本人主动操作才联系 Pushover，先核对设备再发送固定通用提示。不提供自填地址、消息、标的、操作或接收人字段。服务受理只记 QUEUED，断连或损坏回执记 UNKNOWN。无自动重发。

## S252 请求体取消与宿主退出复验

旧版宿主兼容 POST 的请求体在 30 秒内收完，超时返回 408 REQUEST_TIMEOUT，取消返回 499 CANCELLED。主 Hono 请求仍受原始权限、会话和请求大小约束。退出时未发完整请求头的连接不再阻塞监听器，已进入服务的请求结算后再释放资源。取消不能撤回已持久化或已提交的动作。

## S251 公开股票事件与预测提醒联调

提醒沿用 POST /api/monitoring/alerts 与 /:id/evaluate，暂停或恢复须带当前版本 PATCH /api/monitoring/alerts/:id。只允许带本机会话、同源与 CSRF 的操作。publicTarget 三种类型为 TWSE_CLOSE、EVENTS 和 CLOB。来源参数由指定类型、标的和报价方向约束。没有下单、外部推送或调用任意地址的能力。

## S243 公开财报来源与同期间盈利风险研究

`POST /api/tasks/research_market` 的 `input.filingResearch` 与其他研究参数互斥，要求 `market` 与 `compute`。指定 `from`、`to`、`period`（FY、Q1、Q2 或 Q3）、`currency` 及 1 至 8 组不同的 `companies`。每组提供 `symbol`、十位 `cik` 和可选 `accession`、`valuation`（正十进制字符串 `marketCap`、`currency`、含偏移时刻 `asOf`）。读取近期 SEC 索引和 Companyfacts，仅向固定地址发送 CIK。`data.filingReport` 保留 14 项原值、状态、精确定位、六项比率与三项情景倍数。默认关闭，隔离实测使用 `providers.sec.enabled=true` 和 `providers.limits.maxBytes=8388608`，全局默认仍为 2 MiB。仅数据读取，不允许交易。

## S242 财报日历来源覆盖与修订刷新

沿用 `POST /api/tasks/research_market`。`calendar` 在来源日期范围中筛选最多八个标的，`timeZone` 决定显示时区。`after` 仅接收日历页内游标，服务端按来源页内容、日期与页号核对，部署上限较低时分段读取。`calendarFile: true` 限市场和导入资料权限下的一个 `fileIds`，明确标的，来源页为 0，无游标或其他研究写入参数。文件用现有 `POST /api/files` 导入，`GET /api/files` 选择 JSON 摘要。返回 `data.calendarView`，声明范围的无事件状态为 `NO_EVENTS_IN_DECLARED_RANGE`。无自动提交和自动访问外部来源链接。

## S241 个股详情与研究上下文续接

POST `/api/tasks/research_market` 的 `input.securityReview: true` 需要 market 与 compute 两个独立权限、一个明确标的、history 起止日期、financialStatements 的 annual 或 quarter 周期及 1 至 20 期、income、balance、cashflow 和 ratios 四类报表。额外文件、保存、期权和其他计算不可混用。返回 `data.securityReview`，附来源时点、获取时间、完整性、受限原因及 `executionAllowed: false`。原有十项工具目录不变。

## S240 对话拟单与冻结确认撤回

本人 `POST /api/human/order-drafts/:id/release` 只接收 `challengeId`、`revision`。按身份、会话、账户选择和订单核验。一次性编号与确认操作竞争消费，应用层以当前订单版本与令牌摘要核实。成功响应包含 `id`、新版本、`reviewReleased: true`、`orderSubmitted: false`。不修改原单有效期，不执行撤单，不回传令牌。不把断网或未收到回执当作成功。

## S239 条件与多腿规则的能力核验

本人 POST `/api/human/order-studies/query`、`/create`、`/check`、`/cancel`。每次带 `accountId` 与 `allowedScopes`，读取需 `portfolio`、`trade`、`compute`，写入再需 `researchWrite`。创建带 `spec` 和稳定 `requestId`，核对带 `observation` 和稳定 `eventId`，均须 `acknowledgedStudyOnly`。核对或终止传 `id` 与 `revision`。只支持 DU、USD、常规时段声明。输出 `effectiveState` 和 `capability`，阻断原因按账户配置和规则重算，不能签发确认、提交或拆单。普通 `POST /api/human/order-drafts/:id/challenge` 返回 `triggerScope`，当前只允许单腿限价操作，不授权后续订单。

## S238 策略资金核对与执行复核

本人 POST `/api/strategy-allocations/funding`。传计划及其版本、账户及选择版本、报告、标的和 `broker`、`trade`、`compute`、`portfolio` 及所需策略权限。只读本机最新保存的固定快照，指定 `snapshotId` 必须与最新一致。无 `record` 仅返回差异。完成预览后可携同一快照及 `record` 内的 `draftId`、`digest` 和 `acknowledgeCoverage: true` 记录复核。状态 BLOCKED、REVIEW_REQUIRED、RECORDED 均不批准订单。模型、后台及非当前账户无此能力。

## S237 跨策略资金占用与周期调仓

原 `/api/strategy-allocations` 配置可对目标注明 `assetClass`。`schedule` 增加 WEEKLY 的 `weekday`（1 至 7）及 MONTHLY 的 `monthDay`（1 至 31），保留明确 IANA 时区和当地时间。`/snapshot` 的混合分支以 `completeLongOnlyStocks: false`、`noOpenOrdersOrOtherObligations: false`、注明类别的 `positions` 和独立 `mixed` 提交完整期权、限价挂单及声明。`/run` 返回 `mixedReservations`，金额以整数分记录，`/draft` 重算当前条目并限制重复转交。

## S236 策略固定记录的期间切换与逐笔核对

本人 POST `/api/strategy-research/history` 按类型、策略和可见范围固定快照分页。详情带 `availableRange`、`creationRange` 与逐笔核对信息。本人导入记录可附 `settlement`。POST `/api/strategy-research/local/preview` 重建专用本地模拟账户历史，`/api/strategy-research/local/save` 另需 `researchWrite`、`confirmedDedicatedAccount: true` 和相同 `digest`。本地模拟账户与策略版本绑定，接口不提交订单。

## S235 个人数据范围导出与清除保护

新增本人 POST `/api/human/personal-records/query`、`/preview`、`/export`、`/remove`，后 3 个路径均沿用 `/api/human/personal-records` 前缀。`kind` 限 CHAT、FILE 和 WATCHLIST，导入资料单独选择 `files`，其余要求 `portfolio`。查询带 `offset`，最多十条。预览带 `id`、`revision`、`action`。被引用、非回收站、活动或原生会话不签发删除凭据。确认重发原输入及 `ticket` 和 `humanReviewed: true`，使用同一登录和当前记录。仅导出白名单字段，删除、单次收据和审计同事务。旧 `/api/human/personal-data/*` 预览也绑定登录，应用退出后须重新预览。

## S234 逐账户环境权限与只读资金明细

`POST /api/positions/activity` 仅本人界面使用。在 `POST /api/session/account-selection` 取得非空选择后，发送 `accountId`、正整数 `selectionRevision` 和仅包含 `broker`、`portfolio` 的 `allowedScopes`。省略 `snapshotId` 时新采集固定快照，指定时仅回读该账户的对应版本。返回 `AccountActivitySchema`，包含来源、时点、绑定账户、快照修订、历史会话证据、独立执行配置、资金、持仓、委托与成交。`REPORTED_COMPLETE` 只说明来源声明覆盖，`LIMITED`、`UNAVAILABLE` 不能作为没有活动的证据。`tradingAuthority` 和 `liveWritesAllowed` 均固定为 false。IBKR 只读数据新增 GET `/iserver/accounts`，不保留其他账户清单、会话 ID 和别名。应用不自动切换券商选中账户，未选中时环境未知。

## S233 每日简报收益贡献与来源核对

`HOLDINGS_BRIEF` 在 `POST /api/monitoring/jobs` 使用 `dailySchedule`，明确 `kind=DAILY`、`timeZone`、`localTime`。可按 `POST /api/monitoring/jobs/{id}/run` 人工运行。`POST /api/positions/reports/{id}/read` 每次校验账户与 `broker`、`portfolio`、`market`。固定快照 `data.dailyPnl` 与 `HoldingsContributionInputSchema` 同形，省去由本地分配的 `snapshotId`，使用 `dailyDetails.scope=FULL_ACCOUNT_CALENDAR_DAY`，提供 `priceSource`、`activitySource`、`positions`、`cash`。持仓明细为标识、类别、乘数、期初数量、两端单价、`fills[{id,at,quantity,price}]`、`incomeCents`、`feesCents`。现金明细按币种给 `openingCashCents`、`externalFlowCents` 和 `otherNetPnlCents`，单位为整数分字符串。原报 `dailyContribution` 区分 `RECONCILED` 和 `UNAVAILABLE`。`POST /api/positions/reports/{id}/contributions` 保留旧版材料路径，额外要求 `files`，本人提供的 `evidence` 须含快照 ID，可附上述明细。按固定来源回读 `importedDailyContribution`，核算不一致返回 409 `CONTRIBUTION_DAILY`。本人声明保持 `HUMAN_IMPORTED_UNVERIFIED`。

## S232 账户重复敞口与再平衡研究

`prepare_portfolio_brief` 的 `comparison.risk` 和对账单 `material.settings.risk` 共用 `AccountRiskInputSchema`。仅分析本期，指定 `maxGrossWeight`、`shockFraction`、`funds[]`、`options[]`，比例为最多 8 位小数字符串。`funds` 使用 `LONG_ONLY_EQUITY_NAV_WEIGHTS`、基金资产 ID、同刻来源和成分 `underlyingId/label/weight`。`options` 提供资产 ID、底层 ID、标的代码、币种、标的价、来源时点和 `unit=PER_UNDERLYING_UNIT`，省略 `unitDelta` 时只读取已验证的当前合约快照观测。提供的数值归入情景。可选 `targets[]` 明确全部底层资产和目标占比。`risk.totals` 与 `risk.groups` 分别给出总体和底层贡献，`proposal` 为 `NOT_REQUESTED`、`WITHHELD` 或 `RESEARCH_ONLY`。资产合计与风险覆盖分别由 comparison.complete 和 risk.complete 指示。研究无下单、换汇或保存头寸的权限。

## S231 跨账户资产与汇率日变化

`POST /api/tasks/prepare_portfolio_brief` 可在 broker、portfolio、compute 范围内加 `input.comparison`，当前账户须逐一指定 `snapshots`。`baseCurrency` 为三位大写币种，`timeZone` 指定日变化时区，`identities[]` 以 accountId、instrumentId、assetId 和 source 说明映射，`fx[]` 指定 from、to、rate、asOf、source。汇率为每单位原币兑换的基准币数量，每个非基准币种与每个快照时点各一条。`previousSnapshots` 可指定相同账户的另一组较早快照。已知快照身份 `securityIdentity` 包含 instrumentId、assetId、source、asOf。现金取 cash 而非 available，覆盖必须明确 positionsComplete、cashComplete、accountAtomic。`data.comparison` 单独返回 current、previous、change 及缺项，原字段 crossCurrencyTotal 保留 null。

`POST /api/positions/statement-comparison` 限本地人类会话，提交 `allowedScopes` 仅 portfolio、compute 及 `completeAtStatedTimes=true`。`material.settings` 取上述输入并省略 previousSnapshots，`material.current` 和可选 `material.previous` 各列 2 至 20 个账户，每份提供 id、accountId、custodyAccountId、source、environment、asOf、receivedAt、cash 和 positions。输入约定见 `packages/contracts/src/statement-comparison.ts` 及持仓页面的可展开示例。结果固定为 `HUMAN_STATEMENTS_UNVERIFIED`、`tradingAuthority=false`，不读取或写入券商账户。

## S230 Wheel个人成本与持仓净Delta

`prepare_portfolio_brief` 开启 `includeWheel` 后，持仓行可含 `delta`。`assess_position`、`suggest_cc_roll`、`suggest_csp` 读取固定账户后通过 `data.accountWheel` 返回相同口径的选定标的。供给端 `positions[].deltaObservation` 需给出 `instrumentId`、`unit=PER_UNDERLYING_UNIT`、带符号的十进制字符串 `value`、`source`、与快照同一时点的 `asOf`。已有供应商的原始 Greeks 不自动转为核实值。`assess_position` 可在指定 `accountId`、`snapshotId`、`symbol` 时另送 `deltaScenario`，含 `currency` 和 `legs[]` 的 `instrumentId`、`unitDelta`。必须完整列出该币种全部期权，每份数值最多八位小数。输出 `deltaScenario` 的 `basis=SCENARIO`。两个口径均为等效股数，不能授权订单。缺项返回空合计并列出原因。继续使用原有独立权限和 10 个交易任务。

## S229 干净安装与关键流程验收

`POST /api/search` 读取本机历史。清除私人历史、修改关键词、换页或关闭对话框后，客户端取消旧请求并拒收迟到结果。返回页码和条数须匹配请求。检索许可不改变对话的工具权限。`npm run check:startup` 在构建后用临时目录验证启动、受保护接口、注销及迁移后的新会话。

## S228 三块工作区功能查找与无障碍到达

`GET /api/session` 已返回到期时间。工作台在当前会话到期、请求返回 401 或收到对应会话的退出通知后清空私人视图。`POST /api/logout` 失败时仍隐藏本页，提示服务端结果未知。跨页面通知只带结束类型和到期时间，不能授予权限，未新增接口。

## S227 70项界面服务接口与证据追溯

[逐项入口与服务](feature-paths.md) 将 70 项个人能力对应至 103 条方法和路径组合。任务目录、工作区动作与本人确认流程分开标识。其余接口仍受完整响应契约与 API 路由测试约束。

## S226 输入校验与响应契约全路径复核

[输入、输出与边界说明](boundary-contracts.md) 记录 172 条私有接口的类型入口、15 种只读操作以及保留扩展的范围。未声明查询、重复参数、无效路径、未知写字段或歧义 JSON 返回 400。服务返回格式错误按 INVALID_RESPONSE 脱敏，已开始的事件流在失效时按中断恢复。客户端读期限为 30 秒，写期限为 120 秒，写入超时不重发。

## S225 固定快照对账与差异复核

POST /api/human/reconciliations 可提交多币种 cashEvidence。选填 statementLinks 时须 confirmed=true，items 每项带 ledgerEventId、cashEventId、executionId 及 instrumentId。仅无独立成交的股票交割可用 null 成交编号完成关联。跨快照现金登记需 observeCash=true、已确认的 executionNamespace 及有效流水。报告 fixed 保存订单窗口、期初覆盖、账本事件、现金余额与登记版本。原始报告只读，变化会使旧报告失效。POST /api/human/execution-resolutions/preview 和 apply 复用既有本人会话、CSRF、broker 与 ledger 权限及一次性摘要。选择和撤销仅影响后续报告，不修改账本和订单。

## S224 原生运行时权限隔离与审批边界

任务请求的 allowedScopes 增加 researchWrite，默认关闭。research_market.saveReport 还需 files，design_strategy 的 previewOnly=false 还需 portfolio，backtest_strategy 的 saveRun=true 还需 compute 和 portfolio。数据依赖原授权保持，缺项在读取或写入前返回 BLOCKED 与 SCOPE_DENIED。只读回放不要求 researchWrite，撤销数据权限后仍拒绝访问受限历史。没有新增确认、交易或调度权限。

## S223 Wheel 固定快照与股份现金预留

人工 `POST /api/human/order-drafts/:id/resources` 继续按选中账户校验身份。可选 `collateral` 只含所需占用摘要或待复核原因。`challenge` 接收 `wheelEvidence.snapshotBinding` 和逐笔 `resourceLinks`，返回 `order.accountResourceReview.snapshot` 和 `order.wheelCoverage`。换版、撤权、交割或资金口径冲突阻止生成或消费旧卡。`assess_position` 和 `prepare_portfolio_brief` 仅增加核对结果，十个交易任务不变。

## Wheel age evidence

Existing Wheel task inputs accept optional `dataQuality.asOf` (ISO timestamp with timezone) and `maxAgeMs` (positive safe integer). Tasks do not accept `checkedAt`; the application supplies its clock and replaces caller source time with the bound account snapshot when applicable. Human order evidence is also re-evaluated against the server clock at review and approval consumption. Result `freshness` includes source/evaluation instants, age, policy and status; `scenario` retains exact candidates, obligations and reservations. No new trading tool or confirmation endpoint is added.

## Integration capabilities

Existing authenticated `GET /api/capabilities/personal` adds a strict six-row `integrations` report. Each row declares its adapter ID, source mode, configured flag, unverified connection state, access boundary, implemented/unavailable operations and constraints. No account IDs, endpoint URLs or credential references are returned. Reading or refreshing performs no provider probe or authorization mutation.

## Selected prediction result

Existing `POST /api/tasks/research_prediction` retains ten-task routing. Each `eventIds` item may include `outcomeLabel` only with an explicit `outcomeIndex`. Detail identity and selected label are checked before reading depth; returned depth is rechecked. Response event records include the requested index/label (null for old requests). A mismatch produces a visible missing-data result with no selected depth. This grants no execution capability. UI filtering is limited to fetched records; conversational followup uses the existing chat-turn API.

## Draft edits

`POST /api/order-drafts/:id/edit-preview` accepts the versioned patch and returns `{id, revision, before, after}` without storage changes, broker calls or approval invalidation. Web consumes this strict contract; it does not import domain code. Existing `PATCH /api/order-drafts/:id` keeps `{revision, fields, clear}`. It does not accept `lastEdit`. On successful edit, the server returns a new revision and `lastEdit: {fromRevision, at, before, after}`; prior preview, approval and receipt are reset. Changing security identity does not inherit a stale contract ID/multiplier. Differences survive reload and new previews; a later edit replaces the latest difference. Stored differences require a lower base revision and exact `after`/current-field equality. No new model tool or confirmation route is introduced.

## Optional execution provenance in reconciliation

`POST /api/human/reconciliations` accepts optional `executionNamespace: {provider, environment, namespace, confirmed: true}` under the existing broker + ledger scope and human session/Origin/CSRF checks. There is no new model tool. The server reads original events exclusively from the selected fixed snapshot; callers cannot inject execution facts through this input. Environment is a source declaration, never an execution grant.

Report details may include `executionObservations` (USER_DECLARED namespace, unique keys, full fact variants, snapshot-row references, unresolved rows, counts, posted:false). List summaries omit the private variants and expose only conflict counts. Reads detect later registry revisions and mark the fixed report stale. Conflict notices require broker + ledger scope and contain no amounts or raw broker payloads.

## Human ledger corrections

| Method | Route | Purpose |
|---|---|---|
| POST | `/api/human/ledger-corrections/context` | Explicit symbol, bounded existing-record page, current revision; separate ledger scope. |
| POST | `/api/human/ledger-corrections/preview` | Exact allowed correction, reason and source; read-only fixed diff/digest. |
| POST | `/api/human/ledger-corrections/save` | Same input/digest and human acknowledgment; transaction rechecks complete state. |

These are authenticated human interface routes, absent from the ten model tasks. All use `{input, allowedScopes}`; unknown fields, missing CSRF, missing ledger scope and stale state are refused. Correction acknowledgment does not grant broker order permission.

## 市场总览研究（2026-12-08，S124）

research_market接受可选overview对象：exchange为NASDAQ或NYSE，indices为1至4个不重复的^GSPC/^DJI/^IXIC/^VIX，treasury可选明确from/to（最多90个日期）。输出overview包含来源封套与时段/指数/利率/缺项。需要market范围，不授予执行。内部market.overview只供窄供应商端口组合，不新增模型工具或历史CRUD接口。

## Wheel持仓简报（2026-12-08，S125）

prepare_portfolio_brief可选includeWheel（默认false），启用时额外需要ledger scope，授权检查先于任何读取；输出可选wheel数组包含分户N/P/Q/C、券商成本、覆盖/预留、短Put义务、到期日期及缺项。复用10任务之一，不新增模型工具。个人账本版本与持仓时点分开，缺失交割或预留不当零。

## 收件箱对账（2026-12-08，S126）

POST /api/reconciliations/:id/query只读详情；POST /api/human/reconciliations创建报告；POST /api/human/reconciliations/:id/review保存人工复核意见。三者均要求broker+ledger授权、会话与CSRF。创建明确accountId/snapshotId/ledgerRevision/bindings/accountScopeConfirmed，复核明确revision/note/reviewed=true。不新增模型工具，不修改账本或提交订单；报告源版本变动拒绝复核，返回stale明确呈现。

## 122项旧客户端兼容操作

下表保留旧接口及权限标记，**不是模型实际可见工具表**。旧72个model=true与50个人工标记只描述兼容权限，不重新注册72个CRUD工具。requiredScopes必须同时授予；持久记录还有自身范围。目录已迁[typed catalog](../packages/contracts/src/legacy-catalog/catalog.ts)，输入由zod校验，122项迁移归属见[操作迁移表](operation-migration.md)。

| 操作 | 名称 | 类型 | 范围 | 历史兼容model标记 |
|---|---|---|---|---|
| market.quote | 股票报价 | read | market | 是 |
| market.profile | 公司资料与估值字段 | read | market | 是 |
| market.financials | 财务报表 | read | market | 是 |
| market.analysts | 分析师共识 | read | market | 是 |
| market.news | 新闻与热点 | read | market | 是 |
| market.history | 历史复权价格 | read | market | 是 |
| market.screen | 市场榜单 | read | market | 是 |
| market.earnings | 财报日历 | read | market | 是 |
| research.compare | 股票对比与研究资料 | read | market | 是 |
| research.brief | 观察列表每日简报 | read | market | 是 |
| broker.accounts | 可读取账户 | read | broker | 是 |
| broker.snapshot | 券商只读账户快照 | read | broker | 是 |
| snapshot.list | 保存的券商快照 | read | broker | 是 |
| snapshot.get | 读取固定快照 | read | broker | 是 |
| market.options | 期权链与原生Greeks | read | market | 是 |
| quant.price | 期权定价与Greeks | compute | compute | 是 |
| quant.iv | 求隐含波动率 | compute | compute | 是 |
| quant.scenario | 价格、波动率与时间情景 | compute | compute | 是 |
| wheel.analyze | Wheel硬约束检查 | compute | compute | 是 |
| options.rank | 期权候选筛选 | compute | compute | 是 |
| ledger.read | 读取原有期权账本 | read | ledger | 是 |
| ledger.propose | 提交原账本修改草稿 | write | ledger | 是 |
| portfolio.risk | 组合敞口与风险 | compute | compute | 是 |
| portfolio.save | 保存研究组合 | write | portfolio | 是 |
| portfolio.list | 研究组合列表 | read | portfolio | 是 |
| portfolio.get | 读取研究组合 | read | portfolio | 是 |
| portfolio.backtest | 回测上传的总回报序列 | compute | compute | 是 |
| portfolio.backtestLive | 获取历史数据并回测 | compute | market | 是 |
| predict.markets | 预测市场发现 | read | predict | 是 |
| predict.detail | 预测市场详情与结果 | read | predict | 是 |
| watchlist.add | 收藏市场或证券 | write | portfolio | 是 |
| watchlist.list | 收藏列表 | read | portfolio | 是 |
| watchlist.remove | 移除收藏 | human | portfolio | 否 |
| order.preview | 本地模拟订单预览 | write | compute | 是 |
| order.confirm | 确认本地模拟订单 | human | compute | 否 |
| order.cancel | 撤销本地模拟订单 | human | compute | 否 |
| order.list | 本地模拟订单簿 | read | portfolio | 是 |
| paper.create | 创建本地模拟账户 | human | portfolio | 否 |
| paper.list | 本地模拟账户 | read | portfolio | 是 |
| paper.get | 模拟现金与持仓 | read | portfolio | 是 |
| paper.fill | 记录明确的模拟成交 | human | compute | 否 |
| alerts.create | 创建本地价格提醒 | human | market | 否 |
| alerts.list | 提醒状态 | read | portfolio | 是 |
| alerts.evaluate | 立即检查提醒 | human | market | 否 |
| alerts.update | 暂停或恢复提醒 | human | portfolio | 否 |
| notifications.list | 通知中心 | read | portfolio | 是 |
| notifications.read | 标记通知已读 | human | portfolio | 否 |
| file.import | 导入附件 | human | files | 否 |
| file.list | 已保存文件 | read | files | 是 |
| file.get | 读取文件 | read | files | 是 |
| file.export | 导出文件 | read | files | 否 |
| file.inspectEvents | 事件去重与现金流复核 | compute | files | 是 |
| report.save | 保存Markdown报告 | write | files | 是 |
| chat.create | 新建研究会话 | human | portfolio | 否 |
| chat.list | 搜索会话 | read | portfolio | 否 |
| chat.get | 读取会话 | read | portfolio | 否 |
| chat.update | 改名、置顶或归档 | human | portfolio | 否 |
| chat.send | 向交易助手提问 | human | market | 否 |
| chat.export | 导出会话Markdown | human | files | 否 |
| chat.recover | 恢复超时中断的会话 | human | portfolio | 否 |
| chat.feedback | 记录回答反馈 | human | portfolio | 否 |
| settings.get | 个人显示设置 | read | portfolio | 否 |
| settings.update | 更新显示设置 | human | portfolio | 否 |
| audit.list | 本地操作审计 | human | portfolio | 否 |
| research.technicals | 技术指标 SMA/EMA/RSI/MACD | compute | compute | 是 |
| research.events | 宏观、行业与公司事件卡 | compute | compute | 是 |
| research.stock | 个股研究总览 | read | market | 是 |
| portfolio.rebalancePlan | 生成组合再平衡计划 | compute | compute | 是 |
| predict.compare | 预测市场价阶与概率差比较 | compute | predict | 是 |
| conditions.create | 创建本地止损/止盈/OCO规则 | human | portfolio | 否 |
| conditions.list | 本地条件规则 | read | portfolio | 是 |
| conditions.get | 读取条件规则 | read | portfolio | 是 |
| conditions.evaluate | 用明确行情检查条件 | human | portfolio | 否 |
| conditions.cancel | 取消条件规则 | human | portfolio | 否 |
| conditions.previewTriggered | 重新预览已触发草稿 | human | portfolio | 否 |
| order.replaceDraft | 修改并替换未确认草稿 | human | portfolio | 否 |
| chat.search | 全文搜索Pi会话 | human | portfolio | 否 |
| chat.trash | 移入会话回收站 | human | portfolio | 否 |
| chat.restore | 从会话回收站恢复 | human | portfolio | 否 |
| chat.fork | 编辑问题并建立Pi分支 | human | portfolio | 否 |
| chat.native | 查看Pi原生会话信息 | human | portfolio | 否 |
| chat.exportNative | 导出Pi原生JSONL记录 | human | files | 否 |
| share.create | 创建本机只读分享快照 | human | portfolio | 否 |
| share.list | 本机分享记录 | human | portfolio | 否 |
| share.revoke | 撤销分享链接 | human | portfolio | 否 |
| briefs.create | 设置周期性研究简报 | human | market | 否 |
| briefs.list | 研究简报任务 | read | portfolio | 是 |
| briefs.update | 启停研究简报 | human | portfolio | 否 |
| briefs.run | 立即生成简报与本地通知 | human | market | 否 |
| profile.get | 本地个人资料 | human | portfolio | 否 |
| profile.update | 修改本地个人资料 | human | portfolio | 否 |
| trade.intent | 提取或补充对话交易需求（不下单） | write | trade | 是 |
| trade.list | 交易需求与券商订单列表 | read | trade | 是 |
| trade.get | 读取交易需求和缺失参数 | read | trade | 是 |
| trade.search | IBKR股票与期权标的搜索 | read | trade | 是 |
| trade.optionContracts | IBKR期权行权价或精确合约查询 | read | trade | 是 |
| trade.prepare | 校验需求并取得IBKR模拟订单预览（不提交） | write | trade | 是 |
| trade.refresh | 从IBKR查询订单回执与成交状态 | read | trade | 是 |
| trade.review | 人工核对订单或券商警告，签发短期确认凭证 | human | trade | 否 |
| trade.confirm | 人工提交已核对的IBKR模拟订单动作 | human | trade | 否 |
| trade.discard | 放弃未提交的交易需求 | human | trade | 否 |
| reconcile.create | 生成持仓与成交对账报告（不修改账本） | human | broker + ledger + trade | 否 |
| reconcile.list | 已保存的对账报告 | read | broker + ledger + trade | 是 |
| reconcile.get | 读取对账报告及过期状态 | read | broker + ledger + trade | 是 |
| reconcile.review | 人工记录对账复核意见（不入账） | human | broker + ledger + trade | 否 |
| trade.watch | 启停此订单的后台只读跟踪 | human | trade | 否 |
| trade.monitorStatus | 读取订单跟踪状态 | read | trade | 是 |
| options.strategy | 多腿期权损益与组合Greeks | compute | compute | 是 |
| plan.draft | 创建或补充投资计划 | write | portfolio | 是 |
| plan.list | 投资计划列表 | read | portfolio | 是 |
| plan.get | 查看投资计划与待补问题 | read | portfolio | 是 |
| plan.accept | 人工确认研究组合 | human | portfolio | 否 |
| holdings.analyze | 持仓集中度与分币种资产 | read | broker + portfolio | 是 |
| holdings.brief | 持仓个性化研究简报 | read | broker + portfolio + market | 是 |
| holdings.reports | 已保存持仓简报 | read | broker + portfolio + market | 是 |
| holdings.report | 读取持仓简报 | read | broker + portfolio + market | 是 |
| research.opportunities | 市场机会与研究入口 | read | market | 是 |
| predict.board | 预测市场成交量、低价与涨跌榜 | read | predict | 是 |
| predict.orderbook | 预测市场公开实时价阶 | read | predict | 是 |
| jobs.configure | 设置持仓简报或条件监控任务 | human | portfolio | 否 |
| jobs.list | 查看持续监控任务 | read | broker + portfolio + market | 是 |
| jobs.run | 立即运行监控任务 | human | portfolio | 否 |


## S115: conversation strategy query (design v77)

`POST /api/chats/:id/strategies/query` is a read-only human API with normal browser-session and CSRF authentication. Body: `{allowedScopes, limit?, offset?}`; portfolio and all private record scopes must be explicitly supplied. The strict response includes authorized current/linked immutable versions and monitor observations, filtered before counts/paging. It provides no execution capability. `design_strategy` remains one of the same ten task tools; saved provenance comes from invocation context, not model answers. No 123rd compatibility operation was added.


## S116: daily briefing and report read (design v78)

`POST /api/monitoring/jobs` and its versioned PATCH accept optional `dailySchedule: {kind: "DAILY", timeZone, localTime}` for HOLDINGS_BRIEF only; explicit null selects interval mode. The existing interval contract remains. `POST /api/positions/reports/:id/read` accepts `{accountId, allowedScopes}` with ordinary browser-session/CSRF validation. It reads immutable source evidence only and rejects revoked/unknown/conflicting account ownership. The model retains ten task tools, with no confirmation/submission tool. Daily PnL attribution remains unavailable.


## S117: human account allocation (design v79)

`GET /api/execution-budgets` lists allowed PAPER accounts and optional policies. `PUT /api/execution-budgets` requires ordinary human session/Origin/CSRF and strict `{accountId,currency:"USD",status:"ACTIVE"|"PAUSED",cashLimitMinor,shareLimits:[{symbol,shares}],feeReserveMinor,maxOrdersPerWindow,windowMs,revision,acknowledgedAllocationBasis:true}`. Monetary amounts/share counts are nonnegative decimal integer strings; fees and all limits are explicit. No order is submitted. Revision conflicts return 409. Model registry remains ten task tools, and no confirmation/submit/configuration tool is added.

Order public records may include budgetAssessment/commitment/budgetSubmittedAt; policy revision is captured server-side in the approval. The final transaction rechecks policy/usage before consuming the challenge. F70 live valuation/stop-loss and full reconciliation remain incomplete. The archive CLI is local-only and has no HTTP/model interface.


## S118: no new model/HTTP authority

The offline archive inventory includes an existing default native CLI sibling (`home-pi`) and deduplicates explicit covering roots. No new HTTP route or model tool is introduced. The CLI/MCP isolation test uses empty network grants; broader permissions are not declared fully verified.


## S119: human allocation workflow

All routes require the local browser session; writes also require Origin/CSRF. Body schemas are strict; an `actor` or `authority` field cannot grant identity. `allowedScopes` and record revisions remain explicit.

| Route | Purpose |
|---|---|
| GET /api/strategy-allocations?allowedScopes=portfolio,compute | Current visible plans and latest reports; scheduling availability |
| POST /api/strategy-allocations | Save explicit configuration; always pause and invalidate inputs |
| POST /api/strategy-allocations/snapshot | Save a complete, current, explicitly user-confirmed account snapshot |
| POST /api/strategy-allocations/pause or /resume | Versioned human lifecycle; resume revalidates source/funding/account |
| POST /api/strategy-allocations/run | Manual research report; preserve scheduled time |
| POST /api/strategy-allocations/draft | One reviewed line to an unapproved deduplicated draft; never submit |

No new model tool. Ten trading tools and the independent native tools remain unchanged. Data contracts and limits are in `packages/contracts/src/strategy-allocation.ts`; pure exact-cent arithmetic and repository interfaces are in `packages/domain/src/strategy-allocation.ts`.


## S121: event replay checkpoints

The existing authenticated GET chat-turn events route may emit `chat.turn.checkpoint` after detecting lost events. Its sequence is the saved through-sequence; payload includes reason, bounded semantic events and completeness. Clients atomically replace their display after validating the nested identity and scopes. Reconnecting does not POST or replay any work. Legacy records remain partial; unavailable records return `TURN_HISTORY_UNAVAILABLE`. No new HTTP write route, model tool or automatic pruning is introduced.


## Private research sharing and proportional follow (S128)

All routes use the human session and CSRF; they do not expose a public share or model submission capability. Payloads are strict contracts in `packages/contracts/src/research-follow.ts`.

| POST route | Input / output | Permissions and effect |
|---|---|---|
| `/api/research-share/preview` | source kind/id/version → whitelisted non-executable document/hash | portfolio and source scopes; no publish |
| `/api/research-follow/preview` | source, capital/proportion/fees/reserve, complete explicit snapshot → fixed private report | portfolio + compute + source scopes; no orders |
| `/api/research-follow/query` | report ID → original fixed report | saved source scopes; no recalculation |
| `/api/research-follow/draft` | report ID/revision, symbol, DU account and acknowledgment → draft ID/reused flag | portfolio + compute + trade + source scopes; fresh source/snapshot and configured PAPER allowlist; incomplete draft only |


## S168 · 固定策略记录

`POST /api/strategy-research/import`：人类会话、CSRF、严格StrategyRecordImportSchema；portfolio+固定版本范围，ACTUAL另需broker。返回strategyId/runId/kind/deduplicated；同一来源版本不同内容409。list新增kind（默认BACKTEST），SIMULATION/ACTUAL独立过滤；detail仍固定runId，切换范围只读。契约与来源限制见[strategy-records](strategy-records.md)。


## PAPER replacement planning

Human-only `POST /api/human/orders/:id/replacement/plan` and `/draft` use strict revisioned bodies and current selected-account binding. They never submit or cancel automatically; existing separate human routes own both writes. See [contract](order-replacement.md). Ten model tools remain unchanged.


## Prediction history windows (S171)

Existing research_prediction / predict.markets only: public Polymarket list enrichment uses fixed CLOB token identity and Data API v2 as_of reads under predict scope. No new route/tool or execution authority. Optional per-change window metadata is validated on storage and display; unknown volume units remain unknown. [Contract](prediction-price-windows.md).


## Holdings contribution import (S172)

POST /api/positions/reports/:id/contributions accepts accountId/revision/allowedScopes/evidence; HUMAN_UI composition only, current account selection and explicit files/broker/portfolio/market required. Creates a separate immutable research version, never overwrites source or ledger. Existing report read exposes linked version metadata and revalidates private scopes. [Format and boundary](holdings-contributions.md).


## Wheel roll observations (S173)

GET/POST /api/human/wheel-rolls and POST /api/human/wheel-rolls/:id/recheck: authenticated human/current account; mutations require CSRF. No draft/approval/broker/ledger write. [Contract](wheel-roll-tracking.md).


## Option candidate screening (S174)

Existing POST /api/tasks/research_market accepts optionScreening only with options, requiring market+compute scopes. No new route or order capability. [Contract](option-candidate-screening.md).


## Portfolio exposure (S175)

Existing POST /api/tasks/research_market accepts calculation.portfolioExposure with compute+portfolio scopes. No provider/account/order port. [Contract](portfolio-exposure.md).


## Broker read support (S176)

Existing broker.accounts/broker.snapshot route explicit MOOMOO-prefixed identities to fixed GET REST paths. /api/capabilities/personal adds optional brokerConnections for four-provider support disclosure; /api/accounts retains sourceWarnings. Existing human broker-read controls gate all configured broker reads. No new model tools or order endpoints. [Contract](moomoo-read.md).


## Webull fixed signed reads (S177)

Existing broker.accounts/broker.snapshot accept explicitly allowlisted WEBULL-P-/WEBULL-S- identities. Three fixed GET endpoints, HMAC-SHA256 prepared after queue wait, no secret transmission or token lifecycle. The common broker gate and support catalog include Webull. No model tools or order routes added. [Contract](webull-read.md).


## Latest ledger correction reversal (S178)

POST /api/human/ledger-corrections/reversal/context, /preview, /save: strict scoped human DTOs, ledger permission, cookie/Origin/CSRF; source event/revision/full state and digest rechecked before append-only transaction. No new model task or broker action. [Contract](ledger-correction-reversal.md).

## Human-only activity lookup

`POST /api/human/orders/:id/history` accepts a frozen order revision, current account selection and the explicit read action `READ_SEVEN_DAY_ACTIVITY_FOR_THIS_STOCK`. The [request and response](../packages/contracts/src/ibkr-history.ts) exclude caller-supplied contract IDs, order fields, credentials and history ranges. The result binds the local order ID and both revisions to a limited observation. Only an unresolved stock order under matching single-account IBKR PAPER permissions is eligible. [Activity semantics and pacing](validation/ibkr-history.md).
