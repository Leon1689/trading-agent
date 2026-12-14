# 公开财报来源与同期间盈利风险研究验收记录

## S243 · 公开财报来源与同期间盈利风险研究（2026-12-13）

F05 在“对话 → 打开财报比较”选择期间、币种、股票和 CIK。相同报告期有多份申报时手动指定编号。匹配表单、申报日、受理时刻与精确起止日。余额看期末，流量要求起止日一致，季度累计额不替代当季。重复标签、单位或日期错配、负分母和缺项均说明原因。风险提示覆盖亏损、现金流、短期偿债和非正权益，保留原始附注与行业差异的核查提示。没有触发提示也不保证没有风险。

依据 [SEC EDGAR API](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) 的近期申报目录及 Companyfacts，按 [SEC 访问指引](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data) 声明客户端身份并限制读取频率。仅在部署显式启用 SEC 后由用户查询。固定 GET 路径仅含十位 CIK，同一传输器对 SEC 启动间隔至少 250 毫秒。测试部署允许 8 MiB，默认 2 MiB 及全局上限保持。无任意地址、令牌或估值参数外发。文件超限直接报告未完成。仅支持近期记录、10-K/10-Q 及其修订和已列 US GAAP 标签。

用全新隔离目录、实际 React、Hono 和来源适配器直接读取六份 SEC JSON，均为 HTTP 200。将三个 2024 年 1 月 1 日至 12 月 31 日的美元年度申报与发行人原文链接对应。用独立 Python Decimal 逐项核对 CIK、版本、财报日、来源数组和精确值。42 项中 41 项匹配，17 项比率有值，另 1 项保留空缺。比率按小数一次四舍五入至六位。

| 发行人和申报 | 匹配项 | 净利率小数 | 经营现金流减购建支出，美元 |
| --- | ---: | ---: | ---: |
| [Alphabet 10-K](https://www.sec.gov/Archives/edgar/data/1652044/000165204425000014/goog-20241231.htm) | 14 | 0.286037 | 72,764,000,000 |
| [Meta 10-K](https://www.sec.gov/Archives/edgar/data/1326801/000132680125000017/meta-20241231.htm) | 14 | 0.379086 | 54,072,000,000 |
| [Amazon 10-K](https://www.sec.gov/Archives/edgar/data/1018724/000101872425000004/amzn-20241231.htm) | 13 | 0.092871 | 32,878,000,000 |

差额为本程序计算。Amazon 购建支出取 PaymentsToAcquireProductiveAssets 对应的毛额，单列口径提示，不等同于发行人的自由现金流定义。该申报的标准 Liabilities 标签未匹配到，负债合计及对应比率保留空缺。仅限这三份披露，未评价估值水平、推荐操作或验证收益。

F04 对比 1 至 8 家发行人，独立标明日期、币种和来源。年报的市盈率、市净率、市销率仅由用户输入的假设总市值计算。缺失、早于受理、未来、异币、非正分母或非同一时点不做整组比较。重启仅用已存原始字节回放 20 次本地读取，以两家公司的假设数字复核 12 个倍数。相差一秒即改为逐家显示。三语和 390 像素通过，横移 99 像素后首列保持。撤权和改条件清空旧结果，手写草稿保留。无模型时拦截，隔离固定回执仅验证附件和草稿实际组合，10 个任务工具均无确认提交。真实模型研究和授权行情另验。

补齐负购建支出阻止完整标记、申报日早于报告期的拒绝与来源错配校验。新增 18 项，553 项专项与 2,355 项全量通过，未跳过或取消。F05 按原条件验收，F04 记为 IMPLEMENTED。设计 v204 保留原始 114 项、29 条追溯与 70 项参考。87 VERIFIED、15 IN_PROGRESS、10 IMPLEMENTED、2 BLOCKED，剩余 27 项，非 BOBBY 为 G05 和 G08。未读取个人密钥，未调用真实券商、模型或交易。

### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test -name '*.test.js' | grep -E '/(chat-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-)')
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs scripts/check-feature-traces.test.mjs
```
