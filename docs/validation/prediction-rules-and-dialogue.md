# 预测市场规则来源与对话实测验收记录

## S248 · 预测市场规则来源与对话实测（2026-12-13）

F27 按原要求验收。预测市场研究可按单一市场 ID 读取公开详情，保留原有列表、结果和盘口查询。从收藏、选中结果或明确单市场问题进入，逐级核对平台、市场、结果以及事件和系列。缺失、过期标识、错误平台、无权限或读取失败显式披露。服务端按原始十进制换算价格隐含百分数，未报告的一侧保持未知。来源卡分开列出市场原文、平台数据、观察时间、例外与风险。回复旁独立核对本轮字段，恢复聊天时不重读行情。来源中的文字与链接不能触发工具或交易。

[Kalshi 市场字段](https://docs.kalshi.com/api-reference/market/get-market)、[所属事件](https://docs.kalshi.com/api-reference/events/get-event)与[系列规则](https://docs.kalshi.com/api-reference/market/get-series)分开核验。选定[纽约市天气市场](https://external-api.kalshi.com/trade-api/v2/markets/KXHIGHNY-26DEC13-T60)的[事件](https://external-api.kalshi.com/trade-api/v2/events/KXHIGHNY-26DEC13)和[系列](https://external-api.kalshi.com/trade-api/v2/series/KXHIGHNY)均匹配，展示系列给出的[条款入口](https://assets.kalshi.com/contract_terms/GLOBALTEMPERATURE.pdf)。阈值和例外来自该市场的规则字段。另一份[市场详情](https://gamma-api.polymarket.com/markets/7740058)依[Polymarket 字段说明](https://docs.polymarket.com/api-reference/markets/get-market-by-id)核对。网页不给供应商返回的陌生网址自动发请求。

本机 2026-12-13 读取的两个公开样本只代表各自采集时点，不能相互替代。

- Kalshi 的 KXHIGHNY-26DEC13-T60 使用 CLINYC 和 The Weather Company，严格大于 60°F，恰好等于不满足。初次非初步数据的重大错误由交易所认定，暂缓有较早期限，缺失有最后公平价格条款。Yes 0.0100 USD 对应 1%，未据此推算缺失的 No 价格。收盘为 2026-12-14 04:59 UTC，预计到期同日 20:00 UTC，最晚到期为 12 月 20 日 15:00 UTC。
- Polymarket 的 7740058 是 KLGA 60–61°F 分组，按观测站当地日期，SPECI 不计入。Yes 0.002 USD、No 0.998 USD 对应 0.2%、99.8%。平台结束日期为 2026-12-13 12:00 UTC，观测范围及次日结算、替代来源条件另见规则。两个样本未提供可核实的报价时间和最终结果。价格只反映平台读数，未对天气、结算或收益作预测。

独立 Pi 网页使用按摘要校验的本地 Qwen3-4B-Q4_K_M。最终在 390px 完成两个独立会话各一次 research_prediction、两次手动读取，合计 8 次限定公开 GET。另核验两次公开采样共 8 次 GET。无效 ID 不发出请求，刷新和三语回读未额外访问平台。没有账户、钱包、审批、订单、资金或持仓变化。隔离服务和推理进程已关闭。

保留前七次证据，包括错误市场占位符、误认报价时间、重复输出中止、遗漏特殊观测、连接重置、无效日期、误读非初步数据、暂缓期限和当地观测日。已补精确请求、原文引用、独立时间核对和警告。最后两次回复均给出市场、边界或例外、正确价格及未知报价时间，也均出现重复内容，界面已提示。第一轮漏答预计到期，第二轮漏写来源网址和替代来源的准确截止条件，任务卡均能核对。模型分组仍会夹杂重复事实，不能把生成文字视作权威原文。验收范围包括对话、独立卡片及原文回读，不声称模型永远正确。

新增 29 项，1,258 项专项、npm test 2,448 项均通过，无失败、取消或跳过。保留 70 项功能和 275 个具名测试追溯。前端已构建，共用入口约 1.29 MB，仍有包体积告警。

设计 v209 保留 114 项原验收条件、29 条追溯、70 项参考和来源标记。93 VERIFIED、10 IN_PROGRESS、9 IMPLEMENTED、2 BLOCKED，仍有 21 项未验收。G05 仍缺部署模型、许可行情与各家券商联调。G08 等待其他未验收项与严格完成检查。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(watchlist-input\.|render\.|provider|trading-library\.|strategy-|composition\.|research-allocation|library-monitoring|conversation-|personal-workspace|workspace-|account-selection|scope-|chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
