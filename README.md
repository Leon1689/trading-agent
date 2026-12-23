# trading agent

[English](README.en.md) · [使用指南](docs/workbench-usage.md) · [架构](docs/architecture.md) · [接口目录](docs/api-catalog.md) · [开发交接](docs/cloud-handoff.md)

由 Leon1689 设计并维护的个人交易助手，将期权计算、Wheel策略账本、市场研究与IBKR模拟订单放在对话、持仓简报、收件箱三块界面中。React/Vite → Hono → TypeScript应用服务与领域模块；10个交易任务工具与原生基础能力分别管理，券商动作逐笔由人在界面确认。

## 在 Mac 上使用 IBKR 模拟账户

**2026-12-23 · v247**　[安装与操作](docs/validation/ibkr-desktop.md) · [原单复查](docs/validation/ibkr-paper-local.md) · [策略核对](docs/strategy-records.md)

未决股票单可在收件箱选择「用历史报表核对原单」。单日报表在浏览器本地核对。参考号相符也需取得原单终态。策略页会标出净出入金差异。

打开 `trading agent IBKR.app` 后先选「只读工作台」。由本人在本机 Client Portal Gateway 登录 Paper。无需手机或模型。核实旧订单可选「复查原单」。只有另行打开「模拟订单」并核对本次权限，才能进入执行流程。可用一句话填写美元股票限价条件。每笔操作仍须本人在收件箱确认。实盘关闭。

## 从自己的电脑开始

安装 Node.js 26，在项目目录运行 `npm ci --ignore-scripts`、`npm run hub -- --check` 和 `npm run hub`。无需密钥就能管理本地账本。选择研究、PAPER 只读或其他工作台，见[本机 Hub](docs/local-hub.md)。使用者各自保管账本和凭据。

[公开手机版](https://leon1689.github.io/trading-agent/) 提供输入、朗读、提醒配对及本机通知历史。点「示例对话」可查看固定的期权成本试算。点击输入框旁的麦克风，说完自动填字。连接自己电脑上的 DeepSeek、研究工具和持股成本，请另用[私人手机入口](docs/private-mobile.md)。手机不能确认交易。

**2026-12-19 · 设计 v245**。点电脑顶部「扫码绑定手机」，在 iPhone 主屏幕应用打开「铃铛 → 配对设置 → 扫码」。手机出码后，电脑输入 12 位或扫手机回执，核对后本人绑定。只想安装时点「打开新版手机页」。[查看配对步骤](docs/validation/iphone-pairing.md)。

**2026-12-19 · 设计 v244**。点右上角铃铛，在「通知中心」回看本机最近 50 条通用提醒，按未读筛选或标记已读。点「配对设置」可以扫码。新版开始记录，旧横幅和其他设备的记录不会导入。电脑收件箱保留详情和审批。见[手机操作与限制](docs/validation/iphone-pairing.md)。

**2026-12-19 · 设计 v243**。手机扫码后，等「复制 12 位回执码」出现。可以直接在电脑输入屏幕上的 12 位，或点复制再粘贴。复制只包含数字。手输准备失败时可点「重试手输」或用电脑扫码。见[配对步骤](docs/validation/iphone-pairing.md)。

**2026-12-19 · 设计 v242**。收件箱的活动未读通知在「查看投递记录」上方保留「核对 iPhone 提醒」。未配对时点击可进入配对栏，已配对时点击可查看待本人确认的文案。见[各状态的操作](docs/validation/iphone-pairing.md)。

**2026-12-19 · 设计 v241**。在 [iPhone 提醒配对](docs/validation/iphone-pairing.md)中，手机出码后直接在电脑输入 12 位或扫码。手输通过一次性加密回执服务，生成前可勾选「仅用扫码，不经加密中转」。电脑核对通过后，请本人勾选并绑定。发送提醒还要逐条确认。

**2026-12-19 · 设计 v240**。电脑生成[提醒二维码](docs/validation/iphone-pairing.md)后，用 iPhone 相机扫码并点链接即可打开 trading agent 的配对页。已安装主屏幕应用时，点铃铛 → 配对设置 → 扫码可直接填好 12 位数字。通知权限和电脑端确认由本人完成。[私人 Hub](docs/local-hub.md) 可选用本机 Tailscale 身份，默认关闭。

**2026-12-18 · 设计 v239**。[手机提醒配对](docs/validation/iphone-pairing.md)的电脑码和手机回执码各 12 位。私人版可直接输入，公开版扫码或复制配对数据。收件箱的「在 iPhone 上打开」可找回安装入口。

**2026-12-18 · 设计 v238**。[原单历史核对](docs/validation/ibkr-history.md)区分服务错误、缺少明细和空记录。失败时显示下次可手动复查的时间。

**2026-12-18 · 设计 v237**。在[条件与多腿演练](docs/validation/conditional-capability-and-leg-review.md)中分开核对触发参考和交易合约，显示互斥和整体成交的具体限制。

**2026-12-18 · 设计 v236**。IBKR PAPER 股票原单查不到时，可在电脑收件箱点[只读核对近 7 天活动](docs/validation/ibkr-history.md)。同向交易仅作核对线索，不会解锁改撤。

**2026-12-18 · 设计 v235**。切换账户时，其他标签页会立即收起旧数据和确认卡。已保存的演练可以[逐腿查合约规则](docs/validation/remaining-verification.md)，导入的仿真记录可以[对照本地 PAPER 成交快照](docs/strategy-records.md)。[手机端](docs/private-mobile.md)改进了断线保护、听写和失败后重新提问。验收情况见[剩余 15 项](docs/validation/remaining-verification.md)。

**2026-12-18 · 设计 v234**。桌面和手机使用[白底深蓝的对话界面](docs/ui-design.md)。展开一行工具记录即可查看调用状态，单只股票下方自动显示已获授权的个人账本成本。详见[界面复验](docs/validation/mobile-design.md)。

**2026-12-17 · 设计 v233**。原有清单新增 G09、U07、U08，共 117 项。见[当前矩阵](docs/agent-requirements.json)和[本次验收](docs/validation/mobile-hub.md)。以下日期对应当时进度。

## 先聊一个问题

打开 **trading agent**，看到 **DeepSeek Flash** 后，可直接问“帮我看苹果最近年报，盈利和经营现金流怎样？给我原文。”接着问“那它最近有哪些公告？”系统按当前权限选择工具，在对话内给出结果、来源和缺项。问题卡只会填入问题框。发送问题会将本轮内容和获准上下文交给模型，按服务商计费。

- 在 Mac 的钥匙串配置好密钥后用 `npm run deepseek -- --keychain --open`。也可以从安装好的 `trading agent.app` 打开。独立研究版没有券商连接。原有 `trading agent PAPER.app` 使用本机唯一的 IBKR 模拟会话，未开放改价与换汇。新 `trading agent IBKR.app` 的改价、换汇分别选择，逐笔审批。实盘关闭。
- 在 **持仓简报 → 管理持股和期权收支** 核对账户、剩余股数、股票总成本和历史期权净额。个股旁自动显示名义成本、期权摊薄和个人实际成本。可直接问“苹果现在的实际成本呢？”本机成本卡不会把个人账本传给模型。
- [安装、权限、回单与样例](docs/deepseek-workbench.md) · [本轮验证](docs/validation/conversational-research.md) · [完整清单](docs/agent-requirements.json)

**2026-12-16 · 设计 v232**。100/114 项已验收，12 项已实现待验，G05 和 G08 仍受阻。PAPER 原单没有可核验终态，真实改单和撤单仍缺券商回执。保留全部 70 项 BOBBY 能力要求。

## 历史记录

2026-12-15，设计 v231。**98/114 项通过，16 项未完整验收**。[IBKR 模拟订单工作台](docs/validation/ibkr-paper-orders.md)支持独立启动、人工复核、查单、原单改价及撤单核实。未激活时可继续查单，界面会标出有效期差异，暂停改撤和同合约重复委托。浏览器回归在合成网关分别验证空白拟单、已有草案及未激活原单。重连后如查不到原单，会保留历史回执并暂停操作。[只读复查](docs/validation/ibkr-paper-local.md)可比对原单和近期成交。每次交易操作均须本人确认。

历史记录 · 2026-12-15，设计 v227。**98/114 项已验收，16 项待验收**。本阶段专注 [IBKR 模拟账户](docs/validation/ibkr-paper-local.md)，新增 `npm run ibkr:check`、`npm run ibkr:workbench` 和 DUT 账户兼容。已验证本机只读工作台和一次获准的股票 What-If，未提交订单。

历史记录 · 2026-12-14，设计 v226。**98/114 项已验收，16 项待验收**。本批修复跨页期权指标、账户归属、订单复核、策略资金时效、通知隐私和移动端访问问题。构建后可运行 `npm run check:browser`。真实订阅、设备和券商环境仍待验收。[矩阵](docs/agent-requirements.json) · [本批验证](docs/validation/cloud-acceptance-v226.md)

历史记录，设计 v225。**98/114 项完整验收，16 项未完整验收**。S264 补验 G05、F32 和 F57。真实本地模型在合成账户下完成拟单与查单。单笔查询按回执显示成交单位，查无匹配时区分历史与未知。新增 43 项，专项 1,923 项和全量 2,812 项通过。仍待真实券商联调。 [矩阵](docs/agent-requirements.json) · [本批证据](docs/validation/local-model-order-review.md)

S221：从固定历史核对v2导入的三类实际来源，undo/删除/换编号不能复用；同记录重导仍幂等。116专项/2009全量、同输入复现及合成界面/重启/390px通过。68/114完整、46未完整。 [Evidence](docs/validation/ledger-import-source-history.md).

S220：交割补齐开仓/买回来源互斥、跨账户及undo后不可变历史去重；53专项/2000全量、修复前后同输入和合成界面/重启/三语/390px通过。完整闭环继续，68/114完整、46未完整。 [Evidence](docs/validation/ledger-delivery-source.md).

S219：新增实际开仓、明确期初覆盖和独立来源/滚仓关联，旧腿状态与N/Q保持；63专项/1994全量及合成界面/重启/三语/390px通过。真实闭环继续，68/114完整、46未完整。 [Evidence](docs/validation/ledger-option-open.md).

S218：新增期权全部/部分实际买回、明确旧金额分配和新支出、原子拆分与稳定去重；59专项/1982全量及合成界面/重启/三语/390px通过。滚仓与真实结算闭环仍待，68/114完整、46未完整。 [Evidence](docs/validation/ledger-option-close.md).

S217：拒绝回执编号错配与累计成交回退，保留原单、固定占用和审批；116专项/1969全量、合成界面/重启/幂等及三语/390px通过。真实更正与结算仍待，68/114完整、46未完整。 [Evidence](docs/validation/order-receipt-continuity.md).

S216：统一订单终态精确数量，异常回执保留原单、历史显示未知；108专项/1961全量、实际合成轮询退避/重启/暂停恢复及三语/390px通过。终态不等于结算或账本闭环，68/114完整、46未完整。 [Evidence](docs/validation/order-observation-quantities.md).

S215：共享执行额度修复终态数量缺失/矛盾释放及旧订单占用漏计；45专项/1954全量、合成阻断/有效释放、三语/重启和390px通过。F70组合风险、动态止损与真实券商联调继续，68/114完整、46未完整。 [Evidence](docs/validation/execution-budget-receipts.md).

S214：策略固定记录新增明确区间末外部现金流、精确分值和分段连乘收益/回撤；33专项/1949全量及合成导入拒绝、22笔分页、三语/期间/重启和390px通过。F61自动可信记录、归属与完整对账继续，68/114完整、46未完整。 [Evidence](docs/validation/strategy-flow-adjustment.md).

S213：滚仓现金接入同账户同源已登记成交与现行人工裁决，冲突/错版/失效/遗漏/多范围阻断合计，不替换原行；39专项/1942全量及合成三语、重启和390px通过。W08/W07完整费用来源、结算/义务与账本闭环仍待，68/114完整、46未完整。 [Evidence](docs/validation/wheel-roll-history.md).

S212：旧历史财务对比补齐三语、原始精确值与缺项翻译、键盘表格语义；3586字典，10专项/1936全量和实际合成历史回读/币种切换/相同字节导出/390px通过。扫描128个TSX，直接中文JSX遗漏5→0，另34数组词条已核对翻译；不代表动态来源或真实模型已验收。68/114完整、46未完整，状态均保持。 [Evidence](docs/validation/legacy-financial-languages.md).

S211：Polymarket固定24h筛选taker成交窗口、精确份数及同窗历史pp，46专项/1935全量、19次真实公开GET和三语/导出/390px通过；真实56笔65459.563001份、同窗1.25pp，1页与3页复算一致。F64按原条件升VERIFIED，68/114完整、46未完整；每笔至少0.01份、来源延迟与身份冲突明确保留。 [Evidence](docs/validation/polymarket-trade-window.md).

S210：Kalshi固定24h成交窗口、28位精确数量及端点成交pp，58专项/1927全量、29次真实公开GET及合成正负排序/完整导出/三语/390px通过；实际2466笔83415.26份。F64尚缺Polymarket完整成交窗口，67/114完整、47未完整。 [Evidence](docs/validation/prediction-statistics-window.md).

S209：预测盘口精确数量/金额汇总与请求档位范围，75专项/1919全量、两平台47次真实公开GET、Yes/No切换/分页/完整导出及390px通过；F28按原验收升VERIFIED，67/114完整、47未完整。 [Evidence](docs/validation/prediction-liquidity.md).

S208：本地模拟三语、严格整数/金额输入和迟到预览隔离；3559字典，58专项/1913全量及实际合成部分成交、精确现金、取消余量、隐藏/重启与390px通过；66/114完整、48未完整。 [Evidence](docs/validation/local-paper-languages.md).

S207：Wheel与敞口五文件三语，3509字典；严格材料输入、固定身份与原值保持，39专项/1908全量及合成Wheel成本/10倍乘数、22组FX敞口分页与390px修正通过；66/114完整、48未完整。 [Evidence](docs/validation/wheel-exposure-languages.md).

S206：持仓简报与收益材料六文件三语，3386字典；严格本地JSON/快照错误与缺项语义，37专项/1903全量及固定快照、导入去重/重启回读、原始报告保留和390px通过。仅合成数据；66/114完整、48未完整。 [Evidence](docs/validation/holdings-brief-languages.md).

S205：订单候选与组合调整六文件三语，3267字典；严格本地错误与候选卸载取消，70专项/1897全量及实际精确挂单/资金报告、再平衡、合约预览/迟到隔离和390px通过。仅合成回环，未提交订单；66/114完整、48未完整。 [Evidence](docs/validation/allocation-orders-languages.md).

S204：策略跟踪/监控/规则回测/榜单三语，3077字典；严格UTF-8与更换文件清旧快照，112专项/1892全量及实际监控生命周期、精确比例报告、分享原字节、榜单分页筛选和390px通过。3浏览器任务，模型/供应商/订单均0；66/114完整、48未完整。 [Evidence](docs/validation/strategy-controls-languages.md).

S203：资料库/会话策略/修订/13模板/记录导入三语，2853字典；129专项/1887全量及实际版本不变性、跨语言预览、原文件字节下载、记录去重和390px通过。5任务、2未运行版本、1文件/1仿真记录，模型/供应商/订单均0；66/114完整、48未完整。 [Evidence](docs/validation/strategy-library-languages.md).

S202：研究转策略草案/出处/预算卡三语，2627字典；98专项/1882全量及实际三语草稿与预览保持、改稿失效、原始出处回读和精确分值/390px通过。6任务6合成GET，仅保存1个未运行版本，无外部模型/订单/监控；66/114完整、48未完整。 [Evidence](docs/validation/research-strategy-languages.md).

S201：去除研究/回测/旧个股历史请求写死5000与默认100冲突，历史响应遵守显式小限额及配置上限，截断仍阻断回测。76专项/1878全量和实际默认配置3点历史、提供方回测、完整导出/390px通过；2任务5合成GET，无外部模型/订单。66/114完整、48未完整。 [Evidence](docs/validation/history-provider-limits.md).

S200：市场总览/事件线索/证券图表三语，2562字典；104专项/1872全量及实际精确原值/11条利率分页/提示草稿/财务区间保持/390px通过。3任务9合成GET，无外部模型/订单；发现历史limit5000与默认max100冲突待修复，66/114完整、48未完整。 [Evidence](docs/validation/market-overview-languages.md).

S199：回测报告与复利计算三语，2422字典；107专项/1867全量及实际输入/结果/36交易完整导出/跨语言分页/390px横向滚动通过。主运行3任务、移动复验1任务，无外部模型行情/订单；F43其余缺项继续，66/114完整、48未完整。 [Evidence](docs/validation/backtest-compounding-languages.md).

S198：期权查询/供应商指标/候选筛选/CSP覆盖及共享研究说明三语；2302字典、97专项/1863全量、精确大OI/价格、跨语言报告一致/390px通过。最终一次任务两次合成GET，撤权清理结果；F43/F15其余缺项继续，66/114完整、48未完整。 [Evidence](docs/validation/option-research-languages.md).

S197：共享任务结果/诊断/图表/历史三语及反馈键；2107字典、64专项/1859全量与实际持久历史、区间/草稿保持、跨语言报告一致、390px通过。合成runner仅1轮6确定性任务，未重跑/下单；F43/E06其余缺项继续，66/114完整、48未完整。 [Evidence](docs/validation/shared-results-languages.md).

S196：撤单替代三语、明确整数目标输入和本地错误；1868字典、71专项/1855全量及三语草稿、滚轮不改值、一次计划/未批准替代草案/390px通过。原单及账本保持、网关调用0；F35/F43其他缺项继续，66/114完整、48未完整。 [Evidence](docs/validation/replacement-languages.md).

S195：账户对账/现金/跨快照成交/人工裁决7组件三语，248新文案、1857总字典；结构化CSV错误与准确行号，原值/授权保持。79专项/1852全量及三语草稿、等值导出、精确现金、预览/复核/撤权/390px通过。F43与W07其余缺项继续，66/114完整、48未完整。 [Evidence](docs/validation/reconciliation-languages.md).

S194：共享GET响应头/正文30秒期限、显式取消、迟到授权隔离及本地三语错误；74专项/1848全量和实际应用超时/手动恢复/390px通过。E06其余契约、F31真实OS/远端及F43完整覆盖继续；66/114完整、48未完整。 [Evidence](docs/validation/shared-read-deadline.md).

S193：桌面提醒基线/轮询30秒期限、超时停止、不自动重试和迟到隔离；38专项/1840全量及真实浏览器计时30004ms、3条合成通知生命周期通过。F31真实OS/远端及E06其他契约继续；66/114完整、48未完整。 [Evidence](docs/validation/notification-read-timeout.md).

S192：10类主任务表单及本地错误三语，字典1606；原始参数/精度/时区/权限不变。55专项/1836全量及三语30表单、6组草稿和2次确定性任务浏览器检查通过。F43其他结果/详情和真实模型继续；66/114完整、48未完整。 [Evidence](docs/validation/language-task-forms.md).

S191：条件/OCO预演、预测价格提醒与监控设置三语，字典1437；原始值/授权保持，修复number框滚动改变预测阈值，严格十进制输入。57专项/1833全量及合成浏览器通过，F43其余界面/真实模型继续；66/114完整、48未完整。 [Evidence](docs/validation/language-condition-alert.md).

S190：本地单分支/OCO预演、明确人工报价及4个HTTP入口；事务内响应校验、无确认令牌，38专项/1830全量和合成浏览器/重启通过。F34券商条件/OCO/多腿继续，66/114完整、48未完整。 [Evidence](docs/validation/conditional-workspace.md).

S189：7个财报日历/预测盘口/异动/追问/收藏组件三语，字典1264条；原始精确值/日期/来源与本地错误边界保持。49专项/1824全量及合成语言切换/导出/390px通过，F43仍未完整；66/114完整、48未完整。 [Evidence](docs/validation/language-research.md).

S188：财报日历独立日期/标的/展示时区与来源页、刷新、同日修订保留和四类空态；69专项/1821全量及合成FMP协议浏览器通过。F10真实订阅/事件时区/完整覆盖继续，66/114完整、48未完整。 [Evidence](docs/validation/earnings-calendar.md).

S187：预测盘口28位定点数值、可选历史JSON边界及Kalshi Yes/No方向修正；58专项/1814全量、双平台真实公开GET与界面通过。F26按原条件升VERIFIED；F27/F28/F64继续，66/114完整、48未完整。 [Evidence](docs/validation/prediction-depth-precision.md).

S186：跨策略人工股票限价挂单的现金/股数占用、同标的暂缓及明确现金口径；37专项/1805全量、重启与手机界面通过，只转交1条未批准草稿。F66/F68继续；65/114完整、49未完整。 [Evidence](docs/validation/allocation-order-reservations.md).

S185：多账户快照逐行校验身份/金额/币种和明确时区；无效行拒绝整份，未知现金即使空持仓也不产生合计。41专项/1798全量及合成浏览器通过，E03/F58仍IN_PROGRESS；65/114完整、49未完整。 [Evidence](docs/validation/portfolio-snapshot-boundary.md).

S184：滚动双腿和固定成交现金三语1114条，已知错误解释保留原文/trace；33专项/1793全量及语言切换浏览器通过，移动通知筛选换行复验。完整F43继续，65/114完整、49未完整。 [Evidence](docs/validation/language-rolls.md).

S183：固定成交双腿现金、显式单位/费用、稳定ID去重和观测量匹配；33专项/1790全量及合成UI通过。跨快照、最终现金/义务/账本闭环继续，65/114完整、49未完整。 [Evidence](docs/validation/wheel-roll-execution-cash.md).

S182：20项多证券财务/估值/风险指标的明确期间币种、修订冲突与源证据，三语1016条及单行金额；74专项/1783全量和合成FMP浏览器通过。真实源/完整研究继续，65/114完整、49未完整。 [Evidence](docs/validation/financial-comparison.md).

S181：账本归属查询键/正文/id与严格共享DTO校验，刷新清旧表单并丢弃迟到响应；52专项/1774全量及合成浏览器通过，原账本/事件保持。E03/E06继续，65/114完整、49未完整。 [Evidence](docs/validation/ledger-binding-boundary.md).

S180：账本归属/期初范围/实际交割三语静态文案和本地错误，965条字典；43专项/1768全量及合成浏览器通过，原值/许可/确认不变。F43仍进行中，65/114完整、49未完整。 [Evidence](docs/validation/language-ledger-workflows.md).

S179：券商能力与账本更正/撤销的三语静态文案和本地错误，866条字典；35专项/1766全量及合成浏览器通过，原值/许可/确认不变。F43仍进行中，65/114完整、49未完整。 [Evidence](docs/validation/language-ledger.md).

S178：最新人工账本更正的专用撤销预览/确认，原事件与完整状态/版本核对、事务及不可变投影；90专项/1763全量和合成UI通过。W07真实事件/完整资金闭环继续，65/114完整、49未完整。 [Evidence](docs/validation/ledger-correction-reversal.md).

S177：Webull固定签名GET只读、精确金额与生产/沙箱身份、三券商路由/共同门控/能力说明；76专项/1755全量及合成HTTP浏览器通过。F56仍进行中，RockFlow和真实地区/权限/连接未验收；65/114完整、49未完整。 [Evidence](docs/validation/webull-read.md).

S176：moomoo固定REST只读/精确账户身份、跨券商白名单路由与共同断开门控、四券商能力说明；68专项/1742全量及合成HTTP浏览器通过。F56由TODO进入IN_PROGRESS；真实连接/地区权限、RockFlow/Webull适配仍待，65/114完整、49未完整。 [Evidence](docs/validation/moomoo-read.md).

S175：明确输入的底层身份/ETF一层权重与时点FX、精确重复敞口和缺项；46专项/1729全量及合成浏览器通过。自动可信来源、完整风险与账户绑定再平衡继续，F12保持IN_PROGRESS。 [Evidence](docs/validation/portfolio-exposure.md).

S174：期权有界分页、明确期限/数量/流动性门槛、身份/有效时点与精确排序；56专项/1718全量及合成浏览器通过。完整来源覆盖/真实订阅和外部验收继续，F14保持IN_PROGRESS。 [Evidence](docs/validation/option-candidate-screening.md).

S173：人工PAPER双腿关联、独立数量观测、预计费用、源hash/版本与重新核对；51专项/1709全量和合成UI/重启通过。实际成交费用/现金/义务/账本闭环与外部联调继续，W08保持IN_PROGRESS。 [Evidence](docs/validation/wheel-roll-tracking.md).

S172：固定持仓简报可本人导入明确净损益材料，独立版本/指纹/源绑定/精确分币种差额/未知及同事务审计，29专项/1702全量与合成界面重启回读通过；自动可信券商日PnL和真实外部验收仍缺，F11保持IN_PROGRESS。 [验证](docs/validation/holdings-contributions.md)。

S171：Polymarket核对结果token后读取两个as_of价格，固定24h请求窗口并展示实际观察时点/精度，50专项/1694全量与公开GET及隔离回放通过；Gamma成交单位/成交窗口和Kalshi精确窗口仍缺，F64保持IN_PROGRESS。 [证据](docs/validation/prediction-price-windows.md)。

S170：PAPER撤单后替代按最终已成交量生成新草案，来源链/版本/数量锁定与独立人工审批，74专项/1684全量及合成界面通过；F35进入IN_PROGRESS，原地改单/FX/资金/真实联调未验收。 [验证](docs/validation/paper-order-replacement.md)。

S169：原单1张却观测2张已成交/1张剩余的复现已修复；精确数量/期权整张/终态完整性冲突阻断，46专项/1674全量及合成只读资源UI通过。完整券商资源生命周期未验收，原状态保持。 [验证](docs/validation/wheel-observation-quantities.md)。

S168：16专项/1668全量与一次合成UI导入及分类/期间/权限/现金流缺项/390px通过；F61新增本人导入仿真与实际固定记录，自动来源、归属、现金流调整和完整对账仍缺。所有原状态保持。 [格式与边界](docs/strategy-records.md) · [验证](docs/validation/strategy-records.md)。

S167：诊断契约/20组所有者/账户环境/错误脱敏逐句核对；修复伪装错误名与校验异常原文投影，68专项/1660全量和合成失败/只读恢复界面通过。A07 VERIFIED，其他条目状态保持。 [逐句证据](docs/validation/diagnostic-contract-review.md)。

历史S166（当时状态）：账本origin随源事务持久化，跨库原始关联/幂等补发和账户scope通过95专项/1655全量及合成UI；A07完整图/所有者/诊断契约收尾核对继续。 [验证](docs/validation/ledger-origin-diagnostics.md)。

历史S165（当时状态）：兼容入口与订单业务事件关联，57专项/1648全量和合成界面通过；账本outbox及完整图契约验收继续。[验证](docs/validation/compatibility-order-diagnostics.md)。

历史S164（当时状态）：管理请求与审计关联，162专项/1642全量和合成界面通过；旧兼容入口及完整图契约验收继续。[验证](docs/validation/management-request-diagnostics.md)。

历史S163（当时状态）：研究/资金计划运行关联，46专项/1632全量及合成界面通过；A07管理链路继续。见[验证](docs/validation/research-allocation-diagnostics.md)。

历史S162（当时状态）：策略/订单监控运行诊断，65专项/1623全量及合成界面通过；A07剩余链路继续。见[验证](docs/validation/monitor-diagnostics.md)。

历史S161（当时状态）：提醒/简报/独立原生运行可追踪，84专项/1614全量与合成界面通过；A07其余链路继续。见[验证](docs/validation/worker-diagnostics.md)。

历史S160（当时状态）：远程MCP本地协议与权限反例通过；T06仍未完整，见[验证范围](docs/validation/remote-mcp-isolation.md)。

保留Pi原生会话、自动发现/压缩/重试、read/bash/edit/write、扩展及独立原生入口；依赖和许可证见[第三方说明](THIRD_PARTY_NOTICES.md)。金额和Greeks由程序计算，模型不持有订单确认/提交工具。

[数据备份与恢复](docs/data-maintenance.md) · [当前技术设计](docs/technical-design.md) · [BOBBY功能与缺口](docs/bobby-coverage.md)

## 功能

- **期权与策略**：Black–Scholes / CRR 定价、IV、Greeks、情景分析、CC / CSP 覆盖检查。
- **策略账本**：按标的保存持仓和期权净现金流，处理部分行权，使用整数分记录金额。
- **预测价格提醒**：明确事件、结果、成交价/买价/卖价、阈值、时区与检查间隔；只投递本地收件箱，支持暂停和重启恢复，不能下注或下单。
- **事件转策略**：携带新闻或预测事件的来源与条件，澄清预算、时间和风险；预览与保存分开，草案不会运行或下单。
- **复利核对**：显式本金、年利率、追加时点与币种；逐年现金流、前次结果差异、JSON与CSV导出。
- **研究组合预算**：在对话或“策略与组合设计”中明确预算、风险、权重上限和排除标的，展示精确分配及合计；缺参先澄清，保存仅创建未运行版本。
- **多资产回测**：明确区间、资金、费用和再平衡频率；可粘贴自有复权序列，查看数据声明、计算假设及每笔模拟交易，下载完整CSV。
- **研究工作台**：财务、新闻、技术指标、组合回测、预测市场比较、报告与本地提醒。
- **对话交易**：提取需求、追问缺参、查询合约、取得 what-if 预览，由用户确认后向 IBKR 模拟账户提交。
- **成交与持仓对账**：保存股票持仓和成交差异报告，人工确认账户与合约映射，保留缺失与冲突，不自动修改账本。
- **订单跟踪**：逐笔启用后台只读查单，状态变化通知、失败退避和终态停止。
- **Agent 能力**：保留 `read`、`bash`、`edit`、`write`、资源发现、自动压缩、重试、会话树；TUI、扩展、MCP 和 RPC 使用独立原生入口。

模型统一使用10个交易任务工具。原生工具另计；启用四个基础工具时为14个，其他扩展按实际清单显示。122项旧业务操作由13组TypeScript兼容适配器保留，目录与旧输入校验也已迁入TypeScript/zod；任务宿主桥接由315行缩为29行，策略版本/资料/账本/数据与拟单接线迁入typed端口；部署与PAPER网关配置也经严格TypeScript/zod校验，原生配置与资源加载已拆入TypeScript，设置仍用官方完整schema，自动发现/压缩/重试和全部基础工具保留；TradingService.dispatch已移除，主流程直接调用具名服务。任务应用入口从1894行拆为87行装配与独立领域用例模块。 预测研究支持来源外链与盘口阶梯分页；持仓查询在账户/快照/权限变更后清除旧视图；金额隐藏和明细展开偏好可保存，隐藏结果不留下敏感DOM。供应商配置、FMP/Alpaca行情、IBKR只读及Kalshi/Polymarket预测适配已迁TypeScript/zod；未知配置字段会明确拒绝。行情与券商只读传输使用固定主机GET、请求期限和响应限额。首页提供选股、比较、热点、Wheel/CC/CSP与策略问题入口，选择后可编辑再发送。对话工具结果以持久研究卡展示，支持刷新回读、历史轮次分页浏览和JSON导出；撤销数据范围会隐藏对应结果，重新授权旧结果不会重跑模型或替换当前轮次。

使用步骤与配置见[对账与订单跟踪](docs/reconciliation-and-monitoring.md)。无需券商的演示：`node examples/reconciliation.mjs`。

## 个人投资助手增量（3.5）

新增多轮投资计划与人工确认、持仓个性化简报、同到期多腿期权损益和组合 Greeks、公开预测盘口与榜单、持久条件监控及浏览器桌面通知。

[功能与使用说明](docs/personal-assistant.md) · [BOBBY覆盖及剩余缺口](docs/bobby-coverage.md)。离线运行：`node examples/personal-assistant.mjs`。

## 工程实现

| 模块 | 本项目实现的职责 | 代码入口 |
|---|---|---|
| 交易流程 | 结构化需求、缺参追问、冻结预览、人工确认、警告处理与未知结果核对 | [trade-flow.js](packages/trading/trade-flow.js) |
| 权限与接口 | Hono具名接口、七组typed能力绑定、10任务工具、独立权限与审计 | [API组装](apps/api/src/composition-root.ts) · [接口与服务边界](docs/technical-design.md) |
| 期权计算 | 定价、IV、Greeks、情景分析和 Wheel 约束 | [typed quant](packages/application/src/portfolio-analysis.ts) |
| 策略账本 | 整数分记账、版本冲突、修改提案、行权和撤销 | [options-ledger.ts](packages/application/src/options-ledger.ts) |
| 券商适配 | 只读查询与模拟执行分离、账户检查、回执状态处理 | [ibkr-execution.js](packages/trading/ibkr-execution.js) |
| 工作台 | 本地认证、研究界面、对话、账本表单与订单确认卡 | [应用目录](apps/trading-agent) |

模型循环、通用工具和终端能力由运行时依赖提供，本项目负责业务集成与权限管理。实现边界见[工程说明](docs/implementation.md)和[运行时集成](docs/runtime-integration.md)。

## 快速开始

完整功能和测试环境为 **macOS + Node.js 26**。文件、Shell 和原生 CLI 的隔离依赖 macOS `sandbox-exec`；其他平台的隔离后端尚未实现。

启用原生 `grep` / `find` 或运行完整测试前，先安装搜索工具：`brew install ripgrep fd`。隔离进程不能联网下载这些依赖。默认 `read` / `bash` / `edit` / `write` 不需要这两个工具。

```sh
git clone https://github.com/Leon1689/trading-agent.git
cd trading-agent
npm ci --ignore-scripts

node apps/trading-agent/cli.js init --home "$HOME/.local/share/trading-agent"
npm start -- --home "$HOME/.local/share/trading-agent" --port 3100
```

打开终端输出的本机认证链接。默认不启用模型和外部数据源，本地计算、账本和文件功能可直接使用。

配置文件位于所选数据目录的 `config.json`。密钥通过环境变量读取，不写入仓库；环境变量示例见 [.env.example](.env.example)，应用不会自动加载 `.env`。

## 选择运行模式

| 模式 | 用途 | 订单行为 |
|---|---|---|
| `READ_ONLY` | 研究、计算、账本和券商查询 | 不向券商提交订单 |
| `LOCAL_PAPER` | 本地模拟订单簿 | 人工记录模拟成交，不连接券商撮合 |
| `IBKR_PAPER` | IBKR 券商模拟账户 | 仅允许指定 DU 账户，每次提交与警告回复都需人工确认 |

真实资金执行、托管跟单和原生多腿执行尚未开放。模拟换汇须单独授权并逐笔确认。已验证一个 IBKR 模拟账户的只读连接和一次预览。成交、换汇、订阅及其余外部行为仍待逐项验收。配置方法见[数据源](docs/provider-setup.md)和[对话交易](docs/conversational-trading.md)。

## 使用交易助手

```sh
# 检查配置与能力，不自动连接账户
npm run doctor -- --home "$HOME/.local/share/trading-agent"

# 配置模型后，使用交易 CLI
npm run agent -- --home "$HOME/.local/share/trading-agent" "计算这份期权的 Delta"

# 终端入口；权限由本次启动显式指定
npm run native -- --home "$HOME/.local/share/trading-agent" --scopes compute,resources --
```

终端入口提供 TUI、print、JSON、RPC、扩展与 MCP。Web 和原生入口使用独立的会话/资源目录；完整配置见 [运行时能力说明](docs/runtime-capabilities.md)。

## 目录

```text
apps/trading-agent/       独立 Web / CLI 应用
packages/trading/    业务服务、运行时适配、研究与执行模块
packages/ledger/     策略账本与兼容适配
packages/preset/     历史 Harness preset，保留迁移兼容
.pi/extensions/     可选扩展入口
docs/                架构、配置、接口和验证说明
examples/            无凭据的计算与配置示例
scripts/             检查、打包和兼容安装脚本
.github/             CI、问题模板和贡献入口
```

应用入口、交易业务和策略账本分别维护。运行时集成见[技术设计](docs/technical-design.md)，历史适配与数据迁移见[迁移说明](docs/upgrade-3.0.md)。

## 开发

```sh
npm run check
npm run check:publication
npm test
node examples/option-pricing.mjs
```

测试覆盖计算、账本、权限、实际运行时工具循环、会话持久化以及受控券商协议。测试边界见[验证说明](docs/verification.md)。提交改动前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 文档

- [技术设计](docs/technical-design.md)：模块、数据结构、权限与状态。
- [工程说明](docs/implementation.md)：核心流程、设计取舍和代码验证入口。
- [功能覆盖](docs/bobby-coverage.md)：研究、交易与产品功能的支持范围。
- [安全说明](SECURITY.md)：数据目录、权限和问题报告。
- [路线图](docs/roadmap.md)：外部联调、对账与平台支持。

## 许可

本项目采用 [MIT License](LICENSE)。第三方组件及其版权、许可证见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

本地模拟可从“持仓简报 → 打开本地模拟交易”进入。需在本机配置 `execution.mode: "LOCAL_PAPER"`；创建的账户和成交都是个人模拟数据，不连接券商。预览后点击 Human in the loop 才接受订单，成交价格和费用需手工填写。默认只读配置保持不变。

研究任务可在对话中的“研究与交易任务”展开：选择报告周期、利润表/资产负债表/现金流量表及历史日期。图表可以切换指标并点击“应用区间”；数据表与CSV下载使用同一范围。行情源未配置时显示缺项，不生成样本作为真实数据。新版前端构建后重启服务加载对应资源。

预测事件卡支持“收藏此事件”。对话页“打开研究收藏”可刷新、移除或重新研究；引用持久保存在本机，移除保留历史版本。收藏不会下单、签钱包或自动启动策略。

原生模型流继续保留 SDK 的思考增量、压缩与重试；模型流与工具执行的预算、取消和结果校验由独立 TypeScript 模块管理。停止研究只结束当前请求，不表示券商订单已经撤销。

原生会话查看、JSONL 原文导出与编辑分支由独立 TypeScript 模块管理；分支保留原历史，不会自动发送编辑稿。

历史准备与事件回传已拆为 TypeScript 模块；中断工具仅记录结果未知，不自动重试。旧消息整批校验后导入，已有原生记录始终优先。

收件箱支持未读/已读筛选、内容隐藏和本次页面显式桌面提醒；远端推送未配置，关闭页面后不会继续推送。本地保留规则、预览归档和恢复已接入；真实系统投递仍待验收。

通知保留默认长期，可按已读通知最后变更时间设置7/30/90/365天规则；先预览再手动分批归档，可恢复，保存规则不会自动删除任何数据。

新用户无需先创建会话即可打开策略研究榜单（Arena），私人研究权限仍需单独选择。当前[架构](docs/architecture.md)与[技术设计](docs/technical-design.md)已按实际模块重整；114项中34项完成验收、80项仍未完成。

原生轮次输入、工具注册和scope筛选已迁入TypeScript；官方基础工具及全部原生设置保留。[本地验收](docs/validation/native-turn-input.md)覆盖944测试与真实SDK离线浏览器流程，整体仍有80项未完成。

原生轮次的取消、超时和资源清理已迁入TypeScript，修复取消后SDK迟到会话未释放的问题。[验收记录](docs/validation/native-turn-lifecycle.md)包含955测试与界面停止/明确再提问流程；不会自动重发问题或工具。

官方SDK会话编排已迁入严格TypeScript，JS入口仅58行装配；脱敏后消息/事件经zod验证，原生能力与人工确认保留。[964项测试及浏览器验收](docs/validation/native-session-runtime.md)通过，仍有80项整体验收未完成。

流式研究开始后，状态标签会依据服务端持久事件及时显示“研究中”；显示投影不改变任务版本、租约或审批。[968项测试及浏览器验收](docs/validation/turn-status-display.md)通过。

API能力绑定已迁strict TypeScript，旧390行JS缩为39行宿主选择；人工审批端口单独绑定。[974项测试及浏览器验收](docs/validation/api-composition.md)通过，整体80项仍待完整验收。

HTTP启动、静态资源和后台维护已迁TypeScript；并发关闭共同等待清理，定时工作不重叠。[988项测试与服务器验收](docs/validation/server-lifecycle.md)通过，剩余宿主迁移及完整个人功能继续。

旧客户端兼容能力组装也已迁入TypeScript，TradingService从616行缩为466行；122项操作保留，主模型仍只使用十任务。[991项测试与兼容接线验收](docs/validation/compatibility-composition.md)通过，剩余主路径继续迁移。

独立运行时已将资源归属迁入TypeScript，修复首次账本投影失败后的资源清理，并发关闭共用一次等待。[1001项测试与资源验收](docs/validation/runtime-resources.md)通过；工厂内部初始化及剩余组装继续迁移。

业务服务接线已分为账户/研究、工作区/监控、会话/任务三组TypeScript模块，TradingService缩至362行；构造异常清理与参数/权限传递通过[1007项测试](docs/validation/service-composition.md)，剩余宿主继续迁移。

交易宿主的权限守卫、能力报告和生命周期已迁入TypeScript，原service.js保留17行兼容接线。[1011项测试与宿主验收](docs/validation/trading-host.md)通过；剩余工厂/配置边界继续迁移。

任务工厂已迁入TypeScript，并共享工具/结果契约；旧task-composition入口缩至7行。[1011全量与71专项验收](docs/validation/task-host-composition.md)保持通过，仍使用唯一十任务注册表。

订单/本地模拟宿主已迁入TypeScript，旧类导入及独立调用方法保持，主兼容入口缩至11行。[1013全量与63执行专项](docs/validation/execution-host.md)通过，人工审批边界未放宽。

应用配置装载已迁入TypeScript，文件和覆盖值先校验后合并，拒绝静默丢弃错误结构/未知字段。[1020全量与22配置专项](docs/validation/application-config-loader.md)通过，原生设置和执行授权不变。

原生入口的启动计划与进程生命周期已拆入严格 TypeScript：保留官方CLI/RPC/MCP与资源配置，按独立权限启动并清理进程和代理。验证范围见[原生入口验收](docs/validation/native-launch-lifecycle.md)。

资料库现支持 PDF 原件导入、按页文字提取和原文件下载（macOS，最多2 MiB/200页）。需单独允许“导入资料”才进入研究上下文；扫描件OCR与真实视觉效果未包含在本地验证中。见[PDF输入验收](docs/validation/pdf-research-import.md)。

独立应用启动现由严格 TypeScript 负责目录、配置与资源组装，旧入口仅保留16行适配。启动时会统一解析源码/数据目录真实路径；原账本、配置、会话和原生工具保持。见[启动与数据保真验证](docs/validation/standalone-composition.md)。

命令行现由严格 TypeScript 验证命令/端口/scope并管理退出，旧入口保留40行终端适配。原有命令、原生参数与工具保持，真实CLI启动/退出已验证。见[CLI参数与生命周期验证](docs/validation/cli-host.md)。

原生子进程桥现由严格 TypeScript 校验消息、管理取消与断线，旧入口仅保留30行Node适配。原生工具、MCP与扩展保留；真实CLI/RPC和编译包已验证。见[原生子进程桥验证](docs/validation/native-child-bridge.md)。

预测研究支持当前页成交热度/24小时异动切换，标明pp、来源单位和未知时间；Polymarket变化归属未核实时不编造排名。见[验证及未完成项](docs/validation/prediction-activity.md)。

旧模型兼容入口已迁到严格 TypeScript，保留原导入、工具预算和取消语义；主应用继续用官方 AgentSession。1141项本地测试通过，整体仍38/114已验收，详见[兼容运行器验证](docs/validation/compatibility-runner.md)。

已修复工具schema中的authorization/apiKey定义被误脱敏的问题；普通数据和凭据保护保留，1151项本地回归通过。见[schema脱敏验证](docs/validation/model-schema-redaction.md)。

可选旧宿主接入已迁TypeScript；有界请求读取、取消、串行调度与关闭等待通过1160项回归。主应用仍使用Hono和官方原生会话，见[适配层验证](docs/validation/optional-host-adapters.md)。

Development instructions: the root `AGENTS.md` and every file referenced by the acceptance matrix are part of the release source. `npm run check:publication` rejects untracked evidence; prepare and review a complete Git candidate before running it.

机会卡已接入对话首页，显示来源与未知延迟；可续接问题草稿或未运行策略，真实新闻源尚未联调。

对话事件缺失时可从已保存快照恢复显示；不重跑任务，旧记录与超限内容明确标记不完整。

移动端/PWA及语音复核、选定消息朗读已接入；均需本人显式启用。真实麦克风/系统语音与手机安装尚未验收。

市场总览已接入原研究任务，显示时段、指数和利率原值并区分来源时点与延迟；真实FMP订阅、延迟及利率单位尚未验收。

Wheel持仓简报已加入账户归属、个人成本与券商成本对照、覆盖/现金义务和到期明细；CC/CSP入口固定快照、独立计算与行情授权，缺数据保持未知。

收件箱支持固定快照对账、差异详情与人工复核；复核不自动过账，源版本变化会阻止旧报告复核。
