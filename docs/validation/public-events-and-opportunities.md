# 公开事件检索与机会卡时点核验验收记录

## S249 · 公开事件检索与机会卡时点核验（2026-12-13）

F02、F09 按原要求验收。使用「对话 → 市场事件与机会线索 → 公开事件索引」，在受控配置中独立启用 providers.sec.enabled 和 providers.federalreserve.enabled，保留显式市场数据权限。操作仅接入原有 research_market。公司需同时指定股票和十位 CIK。公开来源验收范围限两个美联储栏目和 SEC 近期 8-K 索引，无账户、密钥、私有评分或交易依赖。

[美联储新闻源目录](https://www.federalreserve.gov/feeds/feeds.htm) 明确区分 [货币政策](https://www.federalreserve.gov/feeds/press_monetary.xml) 和 [银行及消费者监管政策](https://www.federalreserve.gov/feeds/press_bcreg.xml)。分别作为本项目宏观与银行业事件入口，按源栏目分类。RSS 的 pubDate 是发布时刻。政策何时生效以及何时修订需要另行查证。仅凭发布和抓取时间不推断生效时间。

[SEC 申报记录接口](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) 提供发行人的近期记录。[8-K 表格](https://www.sec.gov/files/form8-k.pdf) 首页说明报告日期是本次申报中最早的事件日期。只标日期精度，另列 filingDate 和 acceptanceDateTime。8-K/A 标为修订申报，修订受理沿用该行受理时点。无明确关联时不推断它修改了哪一条原申报。

按条款编号提供部分三语检索提示。未知条目只列编号，内容仍须查看原文。美联储按固定主机、路径、栏目、原文、guid 和带星期的 GMT 时间核对。仅接受有界的 UTF-8 发布源。SEC 的 8-K/8-K/A 独立保留，最多 500 条。搜索支持关键词、分类、不同日期字段和含两端的日期范围，按发布或受理从新到旧每页五条。授予、撤回权限或修改来源条件均使旧选择失效。栏目出错保留独立已验证记录。读取耗时包含排队与解析，另列发布或受理到读取的间隔，数据源延迟保持未知。

在三轮独立 390px 浏览器中，三次完整读取分别返回 15 条宏观、15 条行业与 60 条公司记录。按原始响应逐条核对。实测[微软近期申报索引](https://data.sec.gov/submissions/CIK0000789019.json)的[修订申报](https://www.sec.gov/Archives/edgar/data/789019/000119312524062997/d808756d8ka.htm)，最早事件日 2024-01-17，申报日 2024-03-08，受理为 13:58:04 UTC。两项日期筛选互不替换。界面按主题分别查得 2 条和 10 条记录。无效身份不发请求，公司与代码错配的真实反例不出卡。重启后结果须重新读取。11 次受限公开 GET、五次研究任务、三次策略预览。未调用模型，问题保留在草稿，策略未保存、未运行，无新增审批、交易、账户、资金或持仓变化。全部验收服务已关闭。

首轮发现间隔秒数不便阅读，已改为分段单位。复测补齐三语条目和未确认参数的提示，原始申报和手写文本保持原语言。浏览器第一次自动等待超过 10 秒，实际请求完成后按相同响应核对，未把等待超时当成来源错误。首个组件测试把策略引用放错层，按 answers.researchOrigin 修正，并核对 previewOnly、PROPOSED 与预算空白。新增 21 项，专项 1,279 和 npm test 全量 2,469 均通过，无跳过、取消或失败。70 项功能追溯含 296 个具名测试。构建通过，前端共享入口约 1.30 MB，仍有体积告警。

设计 v210 保留 114 项原验收条件、29 条追溯、70 项参考和来源标记。95 VERIFIED、9 IN_PROGRESS、8 IMPLEMENTED、2 BLOCKED，仍有 19 项未验收。G05 仍缺部署模型、许可行情和逐家券商验证，G08 等待其余必选项与严格完成检查。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(public-event|opportunit|watchlist-input\.|render\.|provider|trading-library\.|strategy-|composition\.|research-allocation|library-monitoring|conversation-|personal-workspace|workspace-|account-selection|scope-|chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
