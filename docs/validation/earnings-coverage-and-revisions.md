# 财报日历来源覆盖与修订刷新验收记录

## S242 · 财报日历来源覆盖与修订刷新（2026-12-13）

F10 的日历查询保留来源日期，展示时区可选。只转换明确偏移时间或能在命名时区唯一确定的本地时间。重复、缺失、矛盾、无时区、时段标签各自标识。标的和日期可筛选，盈利、收入、币种、确认或预估状态与修订时间分别显示。刷新按来源事件编号匹配，缺编号时以标的和来源日期比较，保留新增、变更、上次有而本次未见、重复与修订回退。来源页不足以推定取消或市场无事件。

2026-12-13 核对 [FMP 开发者文档的 Earnings Calendar 参数及示例](https://site.financialmodelingprep.com/developer/docs) 与 [变更日志对报告时间选项的说明](https://site.financialmodelingprep.com/developer/docs/changelog)。文档列出来源页、日期、includeReportTimes 和响应上限。已读范围未提供所有新增字段名称、逐行时区或全市场覆盖保证。代码对明确出现的字段做兼容解析，不推断供应商必然返回所列字段。未读取生产订阅或实际证券数据。

另可在“导入资料”权限下读取一份已导入的 JSON 文件，明确来源链接、截至时点、覆盖范围、完整声明、记录数、无后续页与原始记录。逐行和目标范围交叉核对，返回文件标识和索引，不返回全文。仅在该文件声明的证券与日期内区分没有事件，文件真实性需另核验。未知总量的空页、筛选不匹配、请求失败均保留独立状态。单次请求不混用文件、行情、写入和交易。

初测 100 行默认输入超过 2 行部署上限，导致误报不可用。修复后按较小上限分段，核对请求和来源页摘要。5 条合成记录依次读取 2、2、1 行，来源变化拒绝续读。纽约 11 月 5 日 16:30 换算上海 11 月 6 日 05:30，刷新后改至 11 月 6 日 16:35，上海显示 11 月 7 日 05:35。预估 EPS 原值由 1.2080 变为 1.3070。夏令时重复时刻不换算。两秒延迟取消后只显示 BBB，未带入 AAA。重启后已导入文件仍可读取，撤权立即清空。首次翻译修正后刷新仍加载旧脚本，经重启并核对新脚本，三语覆盖说明及 390 像素复验通过。三次隔离服务共 21 次离线适配器 GET，模型、外部市场、券商和下单均为零。

按 F10 原条件验收本地界面和查询行为，真实订阅、时间语义和发行人来源真实性仍需独立核验。新增 10 项，515 项专项和 2,337 项全量通过，未跳过或取消。设计 v203 原 114 项验收、29 条追溯和 70 项参考能力不变。86 VERIFIED、17 IN_PROGRESS、9 IMPLEMENTED、2 BLOCKED，剩余 28 项，其中非 BOBBY 为 G05 和 G08。未启用 LIVE。

### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test -name '*.test.js' | grep -E '/(chat-|files|file-|provider-|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-)')
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs scripts/check-feature-traces.test.mjs
```
