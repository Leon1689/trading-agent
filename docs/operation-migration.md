# 122项旧操作迁移对照

版本：2026-12-06。数据源为当前`packages/contracts/src/legacy-catalog/catalog.ts`（旧catalog.js仅兼容导出），严格保留122项唯一操作，不删旧功能。

此表登记的是可调用能力及迁移方向，不证明114项验收全部完成。旧catalog的72个model标志仍用于兼容权限校验；模型实际注册应以新的10任务registry为准，不从本表逐项生成模型工具。

新Hono与任务应用服务应直接接收显式方法。`TradingService.dispatch`已移除；`TradingService.execute`仅调用独立TS兼容边界；不得把该入口或一个新handler map注入新应用服务。TS已接入仅指本行逻辑有真实strict TS实现和输入/存储适配，并不表示对应React页面或真实供应商已联调。

本轮已将InvestmentAssistant、AssistantJobs、Reconciliation、WorkspaceFeatures四个整service注入消除，并将四个模块迁为domain/contracts/application/infrastructure的strict TS实现。旧JS文件仅作为兼容导出；应用层不持有SQLite或TradingService，工厂只暴露具名冻结方法。Reconciliation依旧只比较/保存报告，不修改账本。S046已移除旧主dispatch；S051迁移只读provider，S053拆分任务层，S055迁移兼容目录与zod输入。S056迁移任务装配和策略版本仓储；S057迁移部署与PAPER配置；会话/原生资源宿主、执行网关传输和账本等其他JS仍未全仓迁完。

首批实际验证：67项旧服务/个人助手/工作区/对账回归，6项研究边界测试，5项工作区边界、6项会话turn边界、4项提醒边界测试通过（独立本地数据，未调用真实模型或券商）。后续完成投资助手5项、工作区4项、调度任务5项新边界测试，并重跑对应旧回归；最新工作区/调度/研究组合42项全部通过。表中其他测试路径是行为回归位置，不等于本轮所有测试均已执行。

| # | 旧操作 | 功能 | 当前/目标拥有者 | 任务或产品入口 | 权限与隔离 | 当前迁移状态 | 旧客户端TS适配 | 回归证据文件 |
|---|---|---|---|---|---|---|---|---|
| 1 | `market.quote` | 股票报价 | 只读MarketProvider | research_market / suggest_cc_roll / suggest_csp | 内部能力；不单独注册模型工具；market | 兼容JS待迁移 |`compatibility/market.ts`| `packages/trading/test/providers.test.js` |
| 2 | `market.profile` | 公司资料与估值字段 | 只读MarketProvider | research_market / suggest_cc_roll / suggest_csp | 内部能力；不单独注册模型工具；market | 兼容JS待迁移 |`compatibility/market.ts`| `packages/trading/test/providers.test.js` |
| 3 | `market.financials` | 财务报表 | 只读MarketProvider | research_market / suggest_cc_roll / suggest_csp | 内部能力；不单独注册模型工具；market | 兼容JS待迁移 |`compatibility/market.ts`| `packages/trading/test/providers.test.js` |
| 4 | `market.analysts` | 分析师共识 | 只读MarketProvider | research_market / suggest_cc_roll / suggest_csp | 内部能力；不单独注册模型工具；market | 兼容JS待迁移 |`compatibility/market.ts`| `packages/trading/test/providers.test.js` |
| 5 | `market.news` | 新闻与热点 | 只读MarketProvider | research_market / suggest_cc_roll / suggest_csp | 内部能力；不单独注册模型工具；market | 兼容JS待迁移 |`compatibility/market.ts`| `packages/trading/test/providers.test.js` |
| 6 | `market.history` | 历史复权价格 | 只读MarketProvider | research_market / suggest_cc_roll / suggest_csp | 内部能力；不单独注册模型工具；market | 兼容JS待迁移 |`compatibility/market.ts`| `packages/trading/test/providers.test.js` |
| 7 | `market.screen` | 市场榜单 | 只读MarketProvider | research_market / suggest_cc_roll / suggest_csp | 内部能力；不单独注册模型工具；market | 兼容JS待迁移 |`compatibility/market.ts`| `packages/trading/test/providers.test.js` |
| 8 | `market.earnings` | 财报日历 | 只读MarketProvider | research_market / suggest_cc_roll / suggest_csp | 内部能力；不单独注册模型工具；market | 兼容JS待迁移 |`compatibility/market.ts`| `packages/trading/test/providers.test.js` |
| 9 | `research.compare` | 股票对比与研究资料 | ResearchService.compare | research_market / 对话证券卡 | 内部能力；不单独注册模型工具；market | TS已接入 |`compatibility/research.ts`| `packages/trading/test/research-boundary.test.js` |
| 10 | `research.brief` | 观察列表每日简报 | ResearchService.brief | research_market / 对话证券卡 | 内部能力；不单独注册模型工具；market | TS已接入 |`compatibility/research.ts`| `packages/trading/test/research-boundary.test.js` |
| 11 | `broker.accounts` | 可读取账户 | AccountReadService / HoldingsReportRepository | assess_position / reconcile_account / prepare_portfolio_brief | 内部能力；不单独注册模型工具；broker | TS已接入；只读来源严格校验 |`compatibility/accounts.ts`| `packages/trading/test/accounts-boundary.test.js` |
| 12 | `broker.snapshot` | 券商只读账户快照 | AccountReadService / HoldingsReportRepository | assess_position / reconcile_account / prepare_portfolio_brief | 内部能力；不单独注册模型工具；broker | TS已接入；只读来源严格校验 |`compatibility/accounts.ts`| `packages/trading/test/accounts-boundary.test.js` |
| 13 | `snapshot.list` | 保存的券商快照 | AccountReadService / HoldingsReportRepository | 持仓简报 / 固定快照详情 | 内部能力；不单独注册模型工具；broker | TS已接入；只读来源严格校验 |`compatibility/accounts.ts`| `packages/trading/test/accounts-boundary.test.js` |
| 14 | `snapshot.get` | 读取固定快照 | AccountReadService / HoldingsReportRepository | 持仓简报 / 固定快照详情 | 内部能力；不单独注册模型工具；broker | TS已接入；只读来源严格校验 |`compatibility/accounts.ts`| `packages/trading/test/accounts-boundary.test.js` |
| 15 | `market.options` | 期权链与原生Greeks | 只读MarketProvider | research_market / suggest_cc_roll / suggest_csp | 内部能力；不单独注册模型工具；market | 兼容JS待迁移 |`compatibility/market.ts`| `packages/trading/test/providers.test.js` |
| 16 | `quant.price` | 期权定价与Greeks | OptionPricing应用服务 / 纯TS定价domain | assess_position / suggest_cc_roll / suggest_csp | 内部能力；不单独注册模型工具；compute | TS已接入；数值基准与旧入口回归 |`compatibility/calculations.ts`| `packages/trading/test/quant.test.js` |
| 17 | `quant.iv` | 求隐含波动率 | OptionPricing应用服务 / 纯TS定价domain | assess_position / suggest_cc_roll / suggest_csp | 内部能力；不单独注册模型工具；compute | TS已接入；数值基准与旧入口回归 |`compatibility/calculations.ts`| `packages/trading/test/quant.test.js` |
| 18 | `quant.scenario` | 价格、波动率与时间情景 | OptionPricing应用服务 / 纯TS定价domain | assess_position / suggest_cc_roll / suggest_csp | 内部能力；不单独注册模型工具；compute | TS已接入；数值基准与旧入口回归 |`compatibility/calculations.ts`| `packages/trading/test/quant.test.js` |
| 19 | `wheel.analyze` | Wheel硬约束检查 | 确定性Wheel规则 | assess_position / suggest_cc_roll / suggest_csp | 内部能力；不单独注册模型工具；compute | TS已接入；纯域/具名用例与边界校验 |`compatibility/calculations.ts`| `packages/trading/test/quant.test.js` |
| 20 | `options.rank` | 期权候选筛选 | 确定性期权策略/筛选 | assess_position / suggest_cc_roll / suggest_csp | 内部能力；不单独注册模型工具；compute | TS已接入；纯域/具名用例与边界校验 |`compatibility/calculations.ts`| `packages/trading/test/personal-assistant.test.js` |
| 21 | `ledger.read` | 读取原有期权账本 | 账本只读/提案适配器 | assess_position / 人工账本差异预览 | 内部能力；不单独注册模型工具；ledger | 兼容JS待迁移 |`compatibility/ledger.ts`| `packages/trading/test/service.test.js` |
| 22 | `ledger.propose` | 提交原账本修改草稿 | 账本只读/提案适配器 | assess_position / 人工账本差异预览 | 内部能力；不单独注册模型工具；ledger | 兼容JS待迁移 |`compatibility/ledger.ts`| `packages/trading/test/service.test.js` |
| 23 | `portfolio.risk` | 组合敞口与风险 | 研究组合/回测/风险服务 | design_strategy / backtest_strategy / 对话组合卡 | 内部能力；不单独注册模型工具；compute | TS已接入；纯域/具名用例与边界校验 |`compatibility/calculations.ts`| `packages/trading/test/service.test.js` |
| 24 | `portfolio.save` | 保存研究组合 | PortfolioService.save | design_strategy / backtest_strategy / 对话组合卡 | 内部能力；不单独注册模型工具；portfolio | TS已接入 |`compatibility/research.ts`| `packages/trading/test/portfolio-boundary.test.js` |
| 25 | `portfolio.list` | 研究组合列表 | PortfolioService.list | design_strategy / backtest_strategy / 对话组合卡 | 内部能力；不单独注册模型工具；portfolio | TS已接入 |`compatibility/research.ts`| `packages/trading/test/personal-assistant.test.js` |
| 26 | `portfolio.get` | 读取研究组合 | PortfolioService.get | design_strategy / backtest_strategy / 对话组合卡 | 内部能力；不单独注册模型工具；portfolio | TS已接入 |`compatibility/research.ts`| `packages/trading/test/personal-assistant.test.js` |
| 27 | `portfolio.backtest` | 回测上传的总回报序列 | 研究组合/回测/风险服务 | design_strategy / backtest_strategy / 对话组合卡 | 内部能力；不单独注册模型工具；compute | TS已接入；纯域/具名用例与边界校验 |`compatibility/calculations.ts`| `packages/trading/test/service.test.js` |
| 28 | `portfolio.backtestLive` | 获取历史数据并回测 | PortfolioService.backtestLive | design_strategy / backtest_strategy / 对话组合卡 | 内部能力；不单独注册模型工具；market | TS已接入 |`compatibility/research.ts`| `packages/trading/test/portfolio-boundary.test.js` |
| 29 | `predict.markets` | 预测市场发现 | 预测只读数据/研究 | research_prediction / 对话预测卡 | 内部能力；不单独注册模型工具；predict | 兼容JS待迁移 |`compatibility/market.ts`| `packages/trading/test/personal-assistant.test.js` |
| 30 | `predict.detail` | 预测市场详情与结果 | 预测只读数据/研究 | research_prediction / 对话预测卡 | 内部能力；不单独注册模型工具；predict | 兼容JS待迁移 |`compatibility/market.ts`| `packages/trading/test/personal-assistant.test.js` |
| 31 | `watchlist.add` | 收藏市场或证券 | WatchlistRepository | 对话研究卡：收藏 | 内部能力；不单独注册模型工具；portfolio | TS具名WatchlistService/仓储已接入 |`compatibility/research.ts`| `packages/trading/test/service.test.js` |
| 32 | `watchlist.list` | 收藏列表 | WatchlistRepository | 对话研究卡：收藏 | 内部能力；不单独注册模型工具；portfolio | TS具名WatchlistService/仓储已接入 |`compatibility/research.ts`| `packages/trading/test/service.test.js` |
| 33 | `watchlist.remove` | 移除收藏 | WatchlistRepository | 对话研究卡：收藏 | 仅人类UI；portfolio | TS具名WatchlistService/仓储已接入 |`compatibility/research.ts`| `packages/trading/test/service.test.js` |
| 34 | `order.preview` | 本地模拟订单预览 | PaperExecution | draft_order / 收件箱；确认和撤单仅人 | 内部能力；不单独注册模型工具；compute | TS已接入；纯域/具名用例与边界校验 |`compatibility/execution.ts`| `packages/trading/test/paper.test.js` |
| 35 | `order.confirm` | 确认本地模拟订单 | PaperExecution | draft_order / 收件箱；确认和撤单仅人 | 仅人类UI；compute | TS已接入；纯域/具名用例与边界校验 |`compatibility/execution.ts`| `packages/trading/test/paper.test.js` |
| 36 | `order.cancel` | 撤销本地模拟订单 | PaperExecution | draft_order / 收件箱；确认和撤单仅人 | 仅人类UI；compute | TS已接入；纯域/具名用例与边界校验 |`compatibility/execution.ts`| `packages/trading/test/paper.test.js` |
| 37 | `order.list` | 本地模拟订单簿 | PaperExecution | draft_order / 收件箱；确认和撤单仅人 | 内部能力；不单独注册模型工具；portfolio | TS已接入；纯域/具名用例与边界校验 |`compatibility/execution.ts`| `packages/trading/test/paper.test.js` |
| 38 | `paper.create` | 创建本地模拟账户 | PaperExecution | 模拟账户详情；明确LOCAL_SIM | 仅人类UI；portfolio | TS已接入；纯域/具名用例与边界校验 |`compatibility/execution.ts`| `packages/trading/test/paper.test.js` |
| 39 | `paper.list` | 本地模拟账户 | PaperExecution | 模拟账户详情；明确LOCAL_SIM | 内部能力；不单独注册模型工具；portfolio | TS已接入；纯域/具名用例与边界校验 |`compatibility/execution.ts`| `packages/trading/test/paper.test.js` |
| 40 | `paper.get` | 模拟现金与持仓 | PaperExecution | 模拟账户详情；明确LOCAL_SIM | 内部能力；不单独注册模型工具；portfolio | TS已接入；纯域/具名用例与边界校验 |`compatibility/execution.ts`| `packages/trading/test/paper.test.js` |
| 41 | `paper.fill` | 记录明确的模拟成交 | PaperExecution | 模拟账户详情；明确LOCAL_SIM | 仅人类UI；compute | TS已接入；纯域/具名用例与边界校验 |`compatibility/execution.ts`| `packages/trading/test/paper.test.js` |
| 42 | `alerts.create` | 创建本地价格提醒 | AlertService.create | 收件箱：提醒管理 | 仅人类UI；market | TS已接入 |`compatibility/notifications.ts`| `packages/trading/test/alert-boundary.test.js` |
| 43 | `alerts.list` | 提醒状态 | AlertService.list | 收件箱：提醒管理 | 内部能力；不单独注册模型工具；portfolio | TS已接入 |`compatibility/notifications.ts`| `packages/trading/test/alert-boundary.test.js` |
| 44 | `alerts.evaluate` | 立即检查提醒 | AlertService.evaluate | 收件箱：提醒管理 | 仅人类UI；market | TS已接入 |`compatibility/notifications.ts`| `packages/trading/test/alert-boundary.test.js` |
| 45 | `alerts.update` | 暂停或恢复提醒 | AlertService.update | 收件箱：提醒管理 | 仅人类UI；portfolio | TS已接入 |`compatibility/notifications.ts`| `packages/trading/test/alert-boundary.test.js` |
| 46 | `notifications.list` | 通知中心 | InboxService.list | 收件箱 | 内部能力；不单独注册模型工具；portfolio | TS已接入 |`compatibility/notifications.ts`| `packages/trading/test/personal-workspace-boundary.test.js` |
| 47 | `notifications.read` | 标记通知已读 | InboxService.markRead | 收件箱 | 仅人类UI；portfolio | TS已接入 |`compatibility/notifications.ts`| `packages/trading/test/personal-workspace-boundary.test.js` |
| 48 | `file.import` | 导入附件 | FileService.import | 对话附件/下载详情 | 仅人类UI；files | TS已接入 |`compatibility/files.ts`| `packages/trading/test/files-boundary.test.js` |
| 49 | `file.list` | 已保存文件 | FileService.list | 对话附件/下载详情 | 内部能力；不单独注册模型工具；files | TS已接入 |`compatibility/files.ts`| `packages/trading/test/files-boundary.test.js` |
| 50 | `file.get` | 读取文件 | FileService.get | 对话附件/下载详情 | 内部能力；不单独注册模型工具；files | TS已接入 |`compatibility/files.ts`| `packages/trading/test/files-boundary.test.js` |
| 51 | `file.export` | 导出文件 | FileService.get / HTTP下载适配 | 对话附件/下载详情 | 内部能力；不单独注册模型工具；files | TS已接入 |`compatibility/files.ts`| `packages/trading/test/files-boundary.test.js` |
| 52 | `file.inspectEvents` | 事件去重与现金流复核 | FileService.inspectEvents / 纯域精确事件计算 | 对话附件/下载详情 | 内部能力；不单独注册模型工具；files | TS已接入 |`compatibility/files.ts`| `packages/trading/test/files-boundary.test.js` |
| 53 | `report.save` | 保存Markdown报告 | FileService.saveReport | research_market显式保存/对话导出 | 内部能力；不单独注册模型工具；files | TS已接入 |`compatibility/files.ts`| `packages/trading/test/task-composition.test.js` |
| 54 | `chat.create` | 新建研究会话 | ConversationService.create | 对话及会话菜单 | 仅人类UI；portfolio | TS已接入 |`compatibility/conversations.ts`| `packages/trading/test/personal-workspace-boundary.test.js` |
| 55 | `chat.list` | 搜索会话 | ConversationService.list | 对话及会话菜单 | 内部能力；不单独注册模型工具；portfolio | TS已接入 |`compatibility/conversations.ts`| `packages/trading/test/personal-workspace-boundary.test.js` |
| 56 | `chat.get` | 读取会话 | ConversationService.get | 对话及会话菜单 | 内部能力；不单独注册模型工具；portfolio | TS已接入 |`compatibility/conversations.ts`| `packages/trading/test/personal-workspace-boundary.test.js` |
| 57 | `chat.update` | 改名、置顶或归档 | ConversationService.update | 对话及会话菜单 | 仅人类UI；portfolio | TS已接入 |`compatibility/conversations.ts`| `packages/trading/test/personal-workspace-boundary.test.js` |
| 58 | `chat.send` | 向交易助手提问 | ChatTurnService.send → Pi AgentSession | 对话及会话菜单 | 仅人类UI；market | TS已接入；新API直接调用 |`compatibility/conversations.ts`| `packages/trading/test/chat-turn-boundary.test.js` |
| 59 | `chat.export` | 导出会话Markdown | FileService.exportChat | 对话及会话菜单 | 仅人类UI；files | TS已接入 |`compatibility/conversations.ts`| `packages/trading/test/service.test.js` |
| 60 | `chat.recover` | 恢复超时中断的会话 | ConversationService.recover | 对话及会话菜单 | 仅人类UI；portfolio | TS已接入 |`compatibility/conversations.ts`| `packages/trading/test/personal-workspace-boundary.test.js` |
| 61 | `chat.feedback` | 记录回答反馈 | ConversationService / WorkspaceFeatures | 对话及会话菜单 | 仅人类UI；portfolio | 兼容JS待迁移 |`compatibility/conversations.ts`| `packages/trading/test/workspace-features.test.js` |
| 62 | `settings.get` | 个人显示设置 | PreferencesService.get | 全局设置（二级入口） | 内部能力；不单独注册模型工具；portfolio | TS已接入 |`compatibility/workspace.ts`| `packages/trading/test/personal-workspace-boundary.test.js` |
| 63 | `settings.update` | 更新显示设置 | PreferencesService.update | 全局设置（二级入口） | 仅人类UI；portfolio | TS已接入 |`compatibility/workspace.ts`| `packages/trading/test/personal-workspace-boundary.test.js` |
| 64 | `audit.list` | 本地操作审计 | AuditRepository | 设置诊断（二级入口） | 仅人类UI；portfolio | 兼容JS待迁移 |`compatibility/workspace.ts`| `packages/trading/test/service.test.js` |
| 65 | `research.technicals` | 技术指标 SMA/EMA/RSI/MACD | ResearchService / InvestmentAssistant | research_market / 对话证券卡 | 内部能力；不单独注册模型工具；compute | TS已接入；纯域/应用/zod |`compatibility/calculations.ts`| `packages/trading/test/research-features.test.js` |
| 66 | `research.events` | 宏观、行业与公司事件卡 | ResearchService / InvestmentAssistant | research_market / 对话证券卡 | 内部能力；不单独注册模型工具；compute | TS已接入；纯域/应用/zod |`compatibility/calculations.ts`| `packages/trading/test/research-features.test.js` |
| 67 | `research.stock` | 个股研究总览 | ResearchService.stock | research_market / 对话证券卡 | 内部能力；不单独注册模型工具；market | TS已接入 |`compatibility/research.ts`| `packages/trading/test/research-boundary.test.js` |
| 68 | `portfolio.rebalancePlan` | 生成组合再平衡计划 | 研究组合/回测/风险服务 | design_strategy / backtest_strategy / 对话组合卡 | 内部能力；不单独注册模型工具；compute | TS已接入；纯域/应用/zod |`compatibility/calculations.ts`| `packages/trading/test/service.test.js` |
| 69 | `predict.compare` | 预测市场价阶与概率差比较 | 预测只读数据/研究 | research_prediction / 对话预测卡 | 内部能力；不单独注册模型工具；predict | TS已接入；纯域/应用/zod |`compatibility/calculations.ts`| `packages/trading/test/personal-assistant.test.js` |
| 70 | `conditions.create` | 创建本地止损/止盈/OCO规则 | ConditionalPaper | 对话策略卡/收件箱；后台只拟单 | 仅人类UI；portfolio | 兼容JS待迁移 |`compatibility/execution.ts`| `packages/trading/test/conditional-paper.test.js` |
| 71 | `conditions.list` | 本地条件规则 | ConditionalPaper | 对话策略卡/收件箱；后台只拟单 | 内部能力；不单独注册模型工具；portfolio | 兼容JS待迁移 |`compatibility/execution.ts`| `packages/trading/test/conditional-paper.test.js` |
| 72 | `conditions.get` | 读取条件规则 | ConditionalPaper | 对话策略卡/收件箱；后台只拟单 | 内部能力；不单独注册模型工具；portfolio | 兼容JS待迁移 |`compatibility/execution.ts`| `packages/trading/test/conditional-paper.test.js` |
| 73 | `conditions.evaluate` | 用明确行情检查条件 | ConditionalPaper | 对话策略卡/收件箱；后台只拟单 | 仅人类UI；portfolio | 兼容JS待迁移 |`compatibility/execution.ts`| `packages/trading/test/conditional-paper.test.js` |
| 74 | `conditions.cancel` | 取消条件规则 | ConditionalPaper | 对话策略卡/收件箱；后台只拟单 | 仅人类UI；portfolio | 兼容JS待迁移 |`compatibility/execution.ts`| `packages/trading/test/conditional-paper.test.js` |
| 75 | `conditions.previewTriggered` | 重新预览已触发草稿 | ConditionalPaper | 对话策略卡/收件箱；后台只拟单 | 仅人类UI；portfolio | 兼容JS待迁移 |`compatibility/execution.ts`| `packages/trading/test/conditional-paper.test.js` |
| 76 | `order.replaceDraft` | 修改并替换未确认草稿 | PaperExecution | draft_order / 收件箱；确认和撤单仅人 | 仅人类UI；portfolio | TS已接入；纯域/具名用例与边界校验 |`compatibility/execution.ts`| `packages/trading/test/paper.test.js` |
| 77 | `chat.search` | 全文搜索Pi会话 | WorkspaceFeatureService | 对话及会话菜单 | 仅人类UI；portfolio | TS已接入 |`compatibility/conversations.ts`| `packages/trading/test/workspace-boundary.test.js` |
| 78 | `chat.trash` | 移入会话回收站 | WorkspaceFeatureService | 对话及会话菜单 | 仅人类UI；portfolio | TS已接入 |`compatibility/conversations.ts`| `packages/trading/test/workspace-boundary.test.js` |
| 79 | `chat.restore` | 从会话回收站恢复 | WorkspaceFeatureService | 对话及会话菜单 | 仅人类UI；portfolio | TS已接入 |`compatibility/conversations.ts`| `packages/trading/test/workspace-boundary.test.js` |
| 80 | `chat.fork` | 编辑问题并建立Pi分支 | WorkspaceFeatureService | 对话及会话菜单 | 仅人类UI；portfolio | TS已接入 |`compatibility/conversations.ts`| `packages/trading/test/workspace-boundary.test.js` |
| 81 | `chat.native` | 查看Pi原生会话信息 | WorkspaceFeatureService | 对话及会话菜单 | 仅人类UI；portfolio | TS已接入 |`compatibility/conversations.ts`| `packages/trading/test/workspace-boundary.test.js` |
| 82 | `chat.exportNative` | 导出Pi原生JSONL记录 | WorkspaceFeatureService | 对话及会话菜单 | 仅人类UI；files | TS已接入 |`compatibility/conversations.ts`| `packages/trading/test/workspace-boundary.test.js` |
| 83 | `share.create` | 创建本机只读分享快照 | WorkspaceFeatureService | 对话显式分享菜单 | 仅人类UI；portfolio | TS已接入 |`compatibility/workspace.ts`| `packages/trading/test/workspace-boundary.test.js` |
| 84 | `share.list` | 本机分享记录 | WorkspaceFeatureService | 对话显式分享菜单 | 仅人类UI；portfolio | TS已接入 |`compatibility/workspace.ts`| `packages/trading/test/workspace-boundary.test.js` |
| 85 | `share.revoke` | 撤销分享链接 | WorkspaceFeatureService | 对话显式分享菜单 | 仅人类UI；portfolio | TS已接入 |`compatibility/workspace.ts`| `packages/trading/test/workspace-boundary.test.js` |
| 86 | `briefs.create` | 设置周期性研究简报 | WorkspaceFeatureService | 持仓简报/收件箱配置 | 仅人类UI；market | TS已接入 |`compatibility/workspace.ts`| `packages/trading/test/workspace-boundary.test.js` |
| 87 | `briefs.list` | 研究简报任务 | WorkspaceFeatureService | 持仓简报/收件箱配置 | 内部能力；不单独注册模型工具；portfolio | TS已接入 |`compatibility/workspace.ts`| `packages/trading/test/workspace-boundary.test.js` |
| 88 | `briefs.update` | 启停研究简报 | WorkspaceFeatureService | 持仓简报/收件箱配置 | 仅人类UI；portfolio | TS已接入 |`compatibility/workspace.ts`| `packages/trading/test/workspace-boundary.test.js` |
| 89 | `briefs.run` | 立即生成简报与本地通知 | WorkspaceFeatureService | 持仓简报/收件箱配置 | 仅人类UI；market | TS已接入 |`compatibility/workspace.ts`| `packages/trading/test/workspace-boundary.test.js` |
| 90 | `profile.get` | 本地个人资料 | WorkspaceFeatureService | 全局个人设置 | 仅人类UI；portfolio | TS已接入 |`compatibility/workspace.ts`| `packages/trading/test/workspace-boundary.test.js` |
| 91 | `profile.update` | 修改本地个人资料 | WorkspaceFeatureService | 全局个人设置 | 仅人类UI；portfolio | TS已接入 |`compatibility/workspace.ts`| `packages/trading/test/workspace-boundary.test.js` |
| 92 | `trade.intent` | 提取或补充对话交易需求（不下单） | OrderApplication / typed OrderState | draft_order / 收件箱专属Human in the loop | 内部能力；不单独注册模型工具；trade | TS已接入；IBKR传输仍兼容JS |`compatibility/execution.ts`| `packages/trading/test/order-state.test.js`、`packages/trading/test/trade-flow.test.js` |
| 93 | `trade.list` | 交易需求与券商订单列表 | OrderApplication / typed OrderState | draft_order / 收件箱专属Human in the loop | 内部能力；不单独注册模型工具；trade | TS已接入；IBKR传输仍兼容JS |`compatibility/execution.ts`| `packages/trading/test/order-state.test.js`、`packages/trading/test/trade-flow.test.js` |
| 94 | `trade.get` | 读取交易需求和缺失参数 | OrderApplication / typed OrderState | draft_order / 收件箱专属Human in the loop | 内部能力；不单独注册模型工具；trade | TS已接入；IBKR传输仍兼容JS |`compatibility/execution.ts`| `packages/trading/test/order-state.test.js`、`packages/trading/test/trade-flow.test.js` |
| 95 | `trade.search` | IBKR股票与期权标的搜索 | TradeFlow.gateway.search | draft_order / 收件箱专属Human in the loop | 内部能力；不单独注册模型工具；trade | 兼容JS待迁移 |`compatibility/execution.ts`| `packages/trading/test/trade-flow.test.js` |
| 96 | `trade.optionContracts` | IBKR期权行权价或精确合约查询 | TradeFlow.gateway.options | draft_order / 收件箱专属Human in the loop | 内部能力；不单独注册模型工具；trade | 兼容JS待迁移 |`compatibility/execution.ts`| `packages/trading/test/trade-flow.test.js` |
| 97 | `trade.prepare` | 校验需求并取得IBKR模拟订单预览（不提交） | OrderApplication / typed OrderState | draft_order / 收件箱专属Human in the loop | 内部能力；不单独注册模型工具；trade | TS已接入；IBKR传输仍兼容JS |`compatibility/execution.ts`| `packages/trading/test/order-state.test.js`、`packages/trading/test/trade-flow.test.js` |
| 98 | `trade.refresh` | 从IBKR查询订单回执与成交状态 | OrderApplication / typed OrderState | draft_order / 收件箱专属Human in the loop | 内部能力；不单独注册模型工具；trade | TS已接入；IBKR传输仍兼容JS |`compatibility/execution.ts`| `packages/trading/test/order-state.test.js`、`packages/trading/test/trade-flow.test.js` |
| 99 | `trade.review` | 人工核对订单或券商警告，签发短期确认凭证 | OrderApplication / typed OrderState | draft_order / 收件箱专属Human in the loop | 仅人类UI；trade | TS已接入；IBKR传输仍兼容JS |`compatibility/execution.ts`| `packages/trading/test/order-state.test.js`、`packages/trading/test/trade-flow.test.js` |
| 100 | `trade.confirm` | 人工提交已核对的IBKR模拟订单动作 | OrderApplication / typed OrderState | draft_order / 收件箱专属Human in the loop | 仅人类UI；trade | TS已接入；IBKR传输仍兼容JS |`compatibility/execution.ts`| `packages/trading/test/order-state.test.js`、`packages/trading/test/trade-flow.test.js` |
| 101 | `trade.discard` | 放弃未提交的交易需求 | OrderApplication / typed OrderState | draft_order / 收件箱专属Human in the loop | 仅人类UI；trade | TS已接入；IBKR传输仍兼容JS |`compatibility/execution.ts`| `packages/trading/test/order-state.test.js`、`packages/trading/test/trade-flow.test.js` |
| 102 | `reconcile.create` | 生成持仓与成交对账报告（不修改账本） | ReconciliationService.create | reconcile_account / 收件箱复核 | 仅人类UI；broker+ledger+trade | TS已接入；仅报告写入 |`compatibility/reconciliation.ts`| `packages/trading/test/reconciliation-monitor.test.js` |
| 103 | `reconcile.list` | 已保存的对账报告 | ReconciliationService.list | reconcile_account / 收件箱复核 | 内部能力；不单独注册模型工具；broker+ledger+trade | TS已接入；仅报告写入 |`compatibility/reconciliation.ts`| `packages/trading/test/reconciliation-monitor.test.js` |
| 104 | `reconcile.get` | 读取对账报告及过期状态 | ReconciliationService.get | reconcile_account / 收件箱复核 | 内部能力；不单独注册模型工具；broker+ledger+trade | TS已接入；仅报告写入 |`compatibility/reconciliation.ts`| `packages/trading/test/reconciliation-monitor.test.js` |
| 105 | `reconcile.review` | 人工记录对账复核意见（不入账） | ReconciliationService.review | reconcile_account / 收件箱复核 | 仅人类UI；broker+ledger+trade | TS已接入；仅报告写入 |`compatibility/reconciliation.ts`| `packages/trading/test/reconciliation-monitor.test.js` |
| 106 | `trade.watch` | 启停此订单的后台只读跟踪 | OrderMonitor.watch | draft_order / 收件箱专属Human in the loop | 仅人类UI；trade | TS已接入 |`compatibility/execution.ts`| `packages/trading/test/reconciliation-monitor.test.js` |
| 107 | `trade.monitorStatus` | 读取订单跟踪状态 | OrderMonitor.status | draft_order / 收件箱专属Human in the loop | 内部能力；不单独注册模型工具；trade | TS已接入 |`compatibility/execution.ts`| `packages/trading/test/reconciliation-monitor.test.js` |
| 108 | `options.strategy` | 多腿期权损益与组合Greeks | 确定性期权策略/筛选 | assess_position / suggest_cc_roll / suggest_csp | 内部能力；不单独注册模型工具；compute | TS已接入；纯域/应用/zod |`compatibility/calculations.ts`| `packages/trading/test/personal-assistant.test.js` |
| 109 | `plan.draft` | 创建或补充投资计划 | InvestmentAssistantService | design_strategy / 对话策略澄清 | 内部能力；不单独注册模型工具；portfolio | TS已接入 |`compatibility/assistant.ts`| `packages/trading/test/investment-boundary.test.js` |
| 110 | `plan.list` | 投资计划列表 | InvestmentAssistantService | design_strategy / 对话策略澄清 | 内部能力；不单独注册模型工具；portfolio | TS已接入 |`compatibility/assistant.ts`| `packages/trading/test/investment-boundary.test.js` |
| 111 | `plan.get` | 查看投资计划与待补问题 | InvestmentAssistantService | design_strategy / 对话策略澄清 | 内部能力；不单独注册模型工具；portfolio | TS已接入 |`compatibility/assistant.ts`| `packages/trading/test/investment-boundary.test.js` |
| 112 | `plan.accept` | 人工确认研究组合 | InvestmentAssistantService | design_strategy / 对话策略澄清 | 仅人类UI；portfolio | TS已接入 |`compatibility/assistant.ts`| `packages/trading/test/investment-boundary.test.js` |
| 113 | `holdings.analyze` | 持仓集中度与分币种资产 | InvestmentAssistantService | assess_position / prepare_portfolio_brief | 内部能力；不单独注册模型工具；broker+portfolio | TS已接入 |`compatibility/assistant.ts`| `packages/trading/test/investment-boundary.test.js` |
| 114 | `holdings.brief` | 持仓个性化研究简报 | InvestmentAssistantService | assess_position / prepare_portfolio_brief | 内部能力；不单独注册模型工具；broker+portfolio+market | TS已接入 |`compatibility/assistant.ts`| `packages/trading/test/investment-boundary.test.js` |
| 115 | `holdings.reports` | 已保存持仓简报 | AccountReadService / HoldingsReportRepository | assess_position / prepare_portfolio_brief | 内部能力；不单独注册模型工具；broker+portfolio+market | TS已接入；只读来源严格校验 |`compatibility/accounts.ts`| `packages/trading/test/accounts-boundary.test.js` |
| 116 | `holdings.report` | 读取持仓简报 | AccountReadService / HoldingsReportRepository | assess_position / prepare_portfolio_brief | 内部能力；不单独注册模型工具；broker+portfolio+market | TS已接入；只读来源严格校验 |`compatibility/accounts.ts`| `packages/trading/test/accounts-boundary.test.js` |
| 117 | `research.opportunities` | 市场机会与研究入口 | InvestmentAssistantService | research_market / 对话证券卡 | 内部能力；不单独注册模型工具；market | TS已接入 |`compatibility/assistant.ts`| `packages/trading/test/investment-boundary.test.js` |
| 118 | `predict.board` | 预测市场成交量、低价与涨跌榜 | InvestmentAssistantService | research_prediction / 对话预测卡 | 内部能力；不单独注册模型工具；predict | TS已接入 |`compatibility/assistant.ts`| `packages/trading/test/investment-boundary.test.js` |
| 119 | `predict.orderbook` | 预测市场公开实时价阶 | 预测只读数据/研究 | research_prediction / 对话预测卡 | 内部能力；不单独注册模型工具；predict | 兼容JS待迁移 |`compatibility/market.ts`| `packages/trading/test/personal-assistant.test.js` |
| 120 | `jobs.configure` | 设置持仓简报或条件监控任务 | AssistantJobService | 收件箱/持仓简报任务配置 | 仅人类UI；portfolio | TS已接入 |`compatibility/assistant.ts`| `packages/trading/test/assistant-jobs-boundary.test.js` |
| 121 | `jobs.list` | 查看持续监控任务 | AssistantJobService | 收件箱/持仓简报任务配置 | 内部能力；不单独注册模型工具；broker+portfolio+market | TS已接入 |`compatibility/assistant.ts`| `packages/trading/test/assistant-jobs-boundary.test.js` |
| 122 | `jobs.run` | 立即运行监控任务 | AssistantJobService | 收件箱/持仓简报任务配置 | 仅人类UI；portfolio | TS已接入 |`compatibility/assistant.ts`| `packages/trading/test/assistant-jobs-boundary.test.js` |

## 已迁服务与窄能力形状

- `research.compare/brief/stock`：只读行情与技术指标端口，输入及供应商数据校验。
- `conversations.create/list/get/update/recover`：会话投影仓储；不改写Pi原生JSONL；乐观版本与运行租约保持。
- `chatTurns.send`：一次模型turn编排，文件导入/会话仓储/原生runner/审计单独注入；取消、历史授权、原生失败记录和迟到响应都受检查。`sendChat`兼容方法委托此服务。新增`chatJobs.start/current/read/cancel/recover`是任务命令和持久事件读取的独立入口：requestId幂等、HTTP断连不取消后台、取消阻止迟到写入、过期租约+expectedRevision才可由单用户明确接管；不重发模型或工具。浏览器会话只存hash，事件按原授权范围控制。
- `inbox.list/markRead`：授权过滤和乐观版本更新；不接订单提交或审批接口。
- `preferences.get/update`：语言/时区独立仓储；不会修改交易配置。
- `alerts.create/list/update/evaluate/tick`：只有股票报价、预测事件详情两种读源；通知与提醒状态同事务。事件事实不会因一个API返回成功就变成订单成交。
- `ReconciliationService`：纯域精确数量比较/成交去重，应用层快照编排、只写报告，SQLite适配只读投影订单字段并排除approval。
- `PortfolioService`：研究组合与历史回测持久化；来源完整性/复权检查、用户本金/费用/区间原样传递。纯数值backtestPortfolio已迁TS；查询日期与计算输入分开，原始请求区间仍保存。联网回测拒绝被旧代码静默覆盖的ANNUAL频率和外传series；上传序列计算能力保留。
- `AccountReadService`：账户白名单独立于执行权限；capture严格校验source/mode/时间与有限JSON、内部账户一致性。旧来源不足的快照只读投影UNKNOWN，不覆盖历史记录；取消/租约失效不能保存迟到结果。task/API/旧入口共用显式账户端口，后台持仓任务共用来源schema。
- `FileService`：纯CSV解析、精确分币种事件总额、文件导入/回读/列表/Markdown导出；保留既有类型和原字节。PDF/GIF尚未新增，不以类型声明冒称已实现。
- `InvestmentAssistantService`：投资计划澄清/接受、分币种持仓分析、带授权来源的研究简报、机会和预测榜单；不持有订单或账本写端口。
- `WorkspaceFeatureService`：全文会话搜索、删除恢复、原生分支/导出、限时本机分享、周期简报与个人资料。分支和简报均防迟到结果；分享只存token哈希。周期简报的并发锁仍为单进程锁，不能称为跨进程租约。
- `AssistantJobService`：持仓研究与本地条件任务的判别联合；显式账户/规则绑定，持久runId+180秒租约，90秒超时、退避、5次失败暂停。只有条件本地评估/草稿能力，没有确认、接受或券商提交端口。

## 未完成与退出计划

1. 继续将legacy业务分支迁为明确应用方法与typed ports；本表逐行标记。不能仅把dispatch搬到另一个文件后标为完成。
2. 新UI所有用户旅程改接明确Hono路由，旧API保留可追踪的兼容期；旧compat入口退出前验证全部122项有可达替代路径。
3. 持续验证同一旧数据库中的版本/记录/来源字段不丢失，Pi JSONL仍由原生SessionManager拥有。新层只投影会话，不能创建伪原生日志替代。
4. 模型任务、后台任务没有审批/提交能力；所有新的外部交易动作仍只允许获授权IBKR PAPER的独立人类确认。LIVE拒绝。
5. A02/A03/E01/E03等跨全仓验收保留IN_PROGRESS，直到其余JS/入口/存储边界与全部回归完成。

## 对话事件增量验证（2026-12-06）

`chat-jobs-boundary.test.js`覆盖10项：重复请求/冲突、持久游标和工具输出投影、断线独立运行、显式取消、scope及身份失效、过期人工接管、queued事实与事件原子回滚、SQLite重开后不重发、关闭服务先结算任务再关数据库、过期恢复后旧run不能写入。真实AgentSession测试验证实际工具清单与text_delta转发，不向UI转发thinking或工具原始参数/结果。公共事件信封及business_events由共享EventRepository管理；新聊天服务不另外建立游标。SSE HTTP路由和React恢复由各自feature实现，服务测试通过不等于页面或全部114项验收。

## 本轮新增能力不扩充旧CRUD目录

事件仓储、账本投影、订单outbox、13模板规则回测、人类策略监控、统一搜索、反馈和分享预览均使用显式服务/路由，不把模型工具扩回72个。新表和记录族为business_events、ledger_events/ledger_event_metadata、ledger_event_projection、chatJob、策略规则数据/monitor/archive及反馈记录。旧事实和原生JSONL不被重写；缺失cash与来源采用unknown投影。

本轮新增验证见[持久事件与策略监控](validation/durable-events-strategy-monitoring.md)。122行操作数量及原ID保持；只读供应商、本地模拟执行、Wheel/组合部分JS与旧客户端dispatch仍有明确退出工作。

## S043增量

LocalPaperService与Wheel/PortfolioRisk/OptionScreening/PortfolioBacktest已迁TS；paper.js与quant.js保留兼容导出。order.replaceDraft及paper.list不再直接访问主service的通用store。主dispatch依然存在，不能称A02完成。本地模拟用户路径接入独立Hono路由与持仓简报详情，10交易模型工具不变。

## S044增量

多腿期权、技术指标、事件分类、再平衡与盘口比较已迁TS；旧JS仅兼容导出。research_market具名报表集合和历史查询已接入React研究详情。122项映射保留，provider/主dispatch及其他剩余JS不冒称已迁完。

## S045增量

TradingStore全部SQL与序列化迁TS基础设施，storage.js仅兼容导出。watchlist三操作离开主service的直接store读写，进入WatchlistService；Hono和React使用具名接口，原122操作映射保留。此变化不意味着整个dispatch或provider已退出。

## S046：移除主dispatch与后台宿主逻辑

122行逐项增加旧客户端TS适配位置；共13组（execution.ts含券商与本地两组）。主请求仍走具名Hono/10任务端口，兼容边界不注册模型工具。启动检查目录与handler集合完全相等；723项回归包括旧客户端行为、所有人类操作模型拒绝、取消、反馈事务与账本只提议，以及Hono关闭兼容入口后的实际流程。A02满足其分发与映射验收；E01/A01/A03仍继续核对剩余JS和动态装配，不将兼容传输对象当完整业务类型迁移。历史S041–S045描述保留为当时进度。


S059：原生配置/路径策略/SDK资源加载迁入TS，pi-native-config.js由250行缩为21行官方schema文件桥。会话运行与执行传输、账本宿主等JS继续迁移；没有减少122兼容操作或新增模型工具。


S060：偏好记忆使用新的具名Hono/TS用例，不增加122兼容操作或10模型任务；原生会话请求投影只注入本轮明确选择的偏好，不写原生系统历史。


S061：新增个人配置限额只读投影和具名HTTP路由，既有122兼容操作与10模型任务不变；报告不持有数据、模型、审批或执行端口。


S062：图片边界共享TS契约，新增GIF MIME支持；122兼容操作和10任务不变，上传不授予其他权限。


S063：策略研究榜单/详情/关注走具名人类HTTP路由，领域计算与窄仓储单向依赖；122兼容操作和10模型任务不变，不接模型或执行端口。


S064：IBKR执行JS仅3行导出，TS契约/固定端点传输/网关实现OrderGateway；既有122兼容操作与10模型任务不变，审批仍由原应用和UI独占。


S065：电脑权限策略迁入TS contracts/permissions，host继续装配官方工具和隔离子进程；10模型任务、122兼容操作和所有原生工具不变。


S066：官方工具注册与执行迁入agent-runtime/permissions，JS仅36行路径装配桥；worker与会话宿主继续迁移。10任务与122操作不变。


S067：会话配置、脱敏、取消、凭据与历史读取迁入agent-runtime/contracts；主会话749行与兼容487行JS继续迁移，10任务与122操作不变。


S068：单请求worker缩3行JS入口，执行与IO迁strict TS；五个固定源码literal读权限，无目录或网络扩权。主会话/其他宿主继续迁移，10任务与122操作不变。


S069：suggest_csp保留原任务及路由，新增现金覆盖拆分与React义务明细；无新增模型工具/审批路径，122兼容操作不变。


S070：原生会话文件边界迁入permissions/contracts，SDK主宿主749→686行；原生格式/分支和122兼容操作保留，不增模型工具或审批路径。


S071：原生网络代理迁入permissions/contracts；旧JS仅兼容导出，固定目的地/独立凭据与HTTP、CONNECT能力保留，关闭普通HTTP上游请求的缺口修复。122兼容操作不变。


S072：年度复利从任务应用函数迁入纯domain和zod契约；沿用research_market，补显式现金流/前次结果核对UI。无新模型工具，不修改实际账本或122兼容操作。


S073：父侧原生IPC调度迁入agent-runtime/contracts，启动器保留进程/沙箱装配。10交易任务与全部原生注册不变，修复ID冲突和取消迟到结果；不新增确认/提交工具，122兼容操作保持。


S074：研究卡新增事件/观点转策略入口，复用design_strategy与策略版本服务。zod研究来源保留平台/时点/条件，额外澄清时间和规则；预览零写、保存未运行，不新增模型工具或122兼容操作。


S075：预测研究卡新增人工配置价格提醒，复用Hono monitoring路由与AlertService；事件/结果/报价身份和时点经zod与领域校验。创建、暂停、恢复仍是人类路由，后台仅只读通知，不新增模型工具或122兼容项。


S076：主Pi宿主686→605行，模型预算/流结束/取消/错误脱敏控制迁至typed native-model-stream。现有SDK事件流依赖在架构策略中显式登记；上下文投影/脱敏仍由宿主窄回调提供。10任务、122兼容项与原生能力不变。研究任务状态组件与订单文案分开。


S077：原生工具执行桥迁TS，主宿主605→568行；zod结果契约、执行前取消检查与迟到进度隔离，保留原参数schema、10任务和原生工具；不新增122兼容操作、注册表或授权来源。

S078：原生查看/导出/分支迁TS，主宿主568→522行；原JSONL字节、scope与SDK祖先保留。10任务及122操作不增减，模型无确认提交工具。

S079：历史准备与等待式事件回传迁TS，主宿主522→408行；旧导入先校验/脱敏、原生优先、中断只标未知、事件失败停止。保留122操作及10任务，不增加交易端口。

S080：通知身份只读端点与React通知隐私/桌面控制独立接入；没有新增兼容操作或模型工具，仍122操作/10任务。F31部分完成，保留周期与真实OS投递继续。

S081：通知保留route→application→domain/repository，规则/归档/恢复与审计同事务；筛选后分页和活动/归档UI。122兼容操作/10任务不变；无物理删除与后台自动清理。

S082：Arena移至默认研究工作区，不依赖会话存在；保持scope门槛和上下文卸载。三主导航及研究/策略/回测/Arena/预测/设置入口已逐一验收；122操作与10任务数量不变。

S083：原生轮次校验独立迁TS，宿主408→356行；原scope、8原生定义、10任务及122兼容操作保留。schema内部语义归SDK，人工确认边界不变。

S084：轮次生命周期迁TS，宿主356→327行；取消后晚到SDK会话释放，清理失败仍释放busy锁。10任务/122兼容操作与原生设置保留，不自动重放操作。

S085：原生SDK编排迁TS，旧327行入口仅58行装配/旧消息导入边界。4角色/12事件脱敏后验证，布尔schema等价对象适配；10任务/122兼容操作和原生能力保留，剩余service/API装配继续。

S086：研究状态标签读取已提交生命周期事件，保留HTTP元数据对命令/版本/租约的权威性；修复排队标签滞后。没有新增operation、模型工具或执行路由，122映射不变。

S087：API能力组装迁strict TS，七组具名绑定保留全部既有HTTP入口；十任务与人工审批端口分开，旧JS仅选取宿主能力。122映射与模型目录不变；剩余service/服务器生命周期继续迁移。

S088：HTTP宿主生命周期迁TS，JS151→49行；静态资源、串行维护、关闭等待分离，未新增业务operation或审批入口。原122项映射、十任务与人工确认保持。

S089：旧客户端122项能力的宿主接线迁入typed compatibility-composition，TradingService616→466行。13组映射、原权限/审计/目录保持；模型与Hono主链不调用该边界，未新增operation。

S090：独立运行时资源归属迁入typed应用模块，成功工厂返回后取得资源，失败逆序清理；不改变122兼容操作、十任务及人工审批。

S091：业务服务接线拆成三组typed composition，TradingService466→362行。122操作、十任务和人工审批边界保持；构造失败只回收本次新建store，既有记录保留。

S092：typed交易宿主接管能力报告、后台接线、模型scope/关闭守卫和生命周期；原service.js362→17行，122旧操作继续兼容。剩余task/order工厂明确保留迁移边界。

S093：typed任务工厂和共享工具契约，task-composition.js29→7行。主宿主直接组装只读/拟单端口，原十任务与122兼容入口不变，原生工具另计。

S094：TradeFlow/PaperExecution为typed同一类导出，旧入口分别70→2、25→2行，条件入口15→8行，service17→11行。原122操作、状态投影、模拟闭包及审批语义保留。

S095：应用配置装载迁TS，runtime89→74行；保留122操作，根/pi/execution原始键及层结构先校验，pi/execution仅浅合并。

S096：F21预算分配复用design_strategy，模型任务仍10项，旧兼容操作仍122项；金额由纯TS领域计算，结果由zod联合校验，React显示预算/权重/冲突。无执行权限扩张。

S097：F22复用backtest_strategy与原纯TS计算器，新增有界序列输入、声明来源及明细/CSV。10任务和122兼容操作不变，未加入新执行通道。

S098：原账本536行JS迁为8行兼容导出及6个TS分层模块；原数据/成本语义与122操作不变。独立包经strict编译，不依赖仓库兄弟源码。

S099：291行原生launcher转57行适配器和4个TS模块；保持官方CLI/JSON/RPC/MCP/codemode、十交易任务和全部122兼容操作，进程/代理清理有新增回归。

S100：PDF使用现有Hono资料入口和research_market，新增隔离异步解析；旧同步文本/图片import和122兼容操作保持。模型仍为十交易任务，来源内容不授予权限。

S101：独立runtime74→16行适配，TS拥有目录/配置/资源组装，修复源码路径别名比较；原122映射/10任务及原生CLI工具保留。

S102：CLI155→40行适配，命令联合/输入输出/初始化/服务退出迁TS；原命令/122映射/10任务及原生工具保留。

S103：原生子进程桥100→30行适配，消息/取消/断线/历史scope迁TS；122映射/10任务及原生工具/MCP保持。

S104：research_prediction结果新增分平台统计投影；旧predict.board复用已校验排序。10任务/122映射保持，F64进行中。

S105：纯Wheel/定价/风险/账本/订单领域独立验收A04通过；无新增兼容操作或模型工具，122映射保持。

S106：持仓集中度视图与再平衡研究复用prepare_portfolio_brief/research_market，报告守恒校验，无新增操作或订单权限；122映射保持。

S107：research_market新增options研究分支并保留来源游标；既有market.options组合可选OI GET资料，不新增旧操作或模型工具。

S108：旧模型运行器487→19行适配，完整输入/工具执行/AgentCore编排迁TS；122操作/10任务保持，主应用仍AgentSession。

S109：共享模型消息投影区分schema结构与数据；无新工具/操作，无原生JSONL改写，122映射保持。

S110：旧宿主HTTP/任务注册/生命周期/仓储视图迁TS，保留122操作和十任务；主Hono不挂载旧通用接口，真实下单确认仍仅独立UI入口。


## S117 full data preservation

The 122-operation/native-capability inventory remains unchanged. Legacy migration now creates a full private archive before copying either database and validates every table's counts, keys, versions and exact data. Raw configuration/JSONL/resources are preserved in that archive; old credentials are not activated. Offline restore publishes only to a new directory and provides an unchanged-original rollback path. See [commands and limits](data-maintenance.md) and [validation](validation/account-budget-data-maintenance.md).
