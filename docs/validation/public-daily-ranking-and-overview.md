# 公开盘后股票榜单与市场时点核验验收记录

## S250 · 公开盘后股票榜单与市场时点核验（2026-12-13）

按原验收条件通过 F07、F63，补测 G05 的公开行情链路。在「对话 → 市场事件与机会线索 → 上市股票盘后榜单」或「对话 → 市场总览 → 日总览」使用。受控配置可分别设置 providers.twse.enabled、providers.treasury.enabled，另需当次行情授权。沿用 research_market，只读公开数据，不向来源发送筛选条件。缺项、撤权和过期快照不使用旧结果冒充新数据。

金融監督管理委員會證券期貨局 / 臺灣證券交易所 2026 年[上市公司基本資料](https://data.gov.tw/dataset/18419)、[盤後資訊 · 個股日成交資訊](https://data.gov.tw/dataset/11549)、[盤後資訊 · 每日市場成交資訊](https://data.gov.tw/dataset/11672)依[政府資料開放授權條款第 1 版](https://data.gov.tw/license)提供，须遵守其条件方可使用。只保留公司代码、产业、出表日和上市日期作为名册证据。名册日 12 月 12 日有 1,098 条，12 月 11 日成交表 1,399 条，304 条未匹配，排除 10 条其他产品后交集 1,085 条。只看已上市四位证券代码，排除产业代码 91、名称以 -DR 结尾和无有效成交的股票。名册与成交日期分别显示，列表只代表当次交集。

按成交笔数、成交股数、新台币金额、上涨额、下跌额、估算涨幅、估算跌幅排序。同值按代码升序，涨跌榜只列正值或负值。估算以涨跌额除以收盘价减去涨跌额所得的正数，再乘 100 显示为百分数。先比较精确分数，后四舍五入到小数点后四位。无正分母或缺字段不计算。按代码或原始名称、行业、成交笔数、股数和成交金额筛选，单次快照支持每页 5、10、20 或 50 条。独立获取四个来源后离线回放 111 次研究，其中 110 页共 5,363 条排名记录，以十进制独立复算逐条通过。各成交榜 1,085 条，各涨榜 45 条、跌榜 1,009 条，另有 31 条持平。

按[交易所常规时段](https://www.twse.com.tw/en/products/system/trading.html)显示台北时间 09:00 至 13:30，不能据此判断假期、临时调整或个股暂停。指数以点表示，保留原始涨跌点数。[美国财政部日度平价收益率](https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?page=0&type=daily_treasury_yield_curve)用纽约观察日，显示 3 个月及 2、5、10、30 年年化百分数，缺值不填，可查[曲线方法](https://home.treasury.gov/policy-issues/treasury-borrowing/interest-rate-statistics/treasury-yield-curve-methodology)。均另列获取时刻和相隔日历日。发布时刻、实际延迟未知。原有 15 分钟延迟报价另标。未将日终数据用于盘中估价或审批。

三轮独立应用 390px 浏览器实测共 38 次研究、29 次受限公开 GET 尝试，26 个响应供逐项核对。首次并发录制遇到文件编号冲突一次，改为请求发出时分配序号。外部连接重置两次，界面保留独立核实的另一项，手动重试成功。首轮发现美债误用台北时区，已改用纽约并加入跨日测试。按最终构建复测七种排序、分页与筛选、三语、双源同时刷新和撤权。拒绝误用旧结果。模型未调用，未接入真实账户，无交易、审批、资金或持仓变化。服务已关闭。

API 测试先发现夹具令牌短于最小值，已按原校验修正。专项初跑 10 项失败，修正署名和期限的三语一致性，抽离 JSON 校验，让原生工具与 IPC 不再依赖行情及券商请求模块，不增加沙箱权限。最终新增 20 项，专项 1,299 项与 npm test 全量 2,489 项通过，均无失败、跳过或取消。构建通过，保留共享入口体积提醒。70 项功能追溯共 316 个具名测试。

设计 v211 保留 114 项原验收条件、29 条追溯及 70 项参考和来源标记。97 VERIFIED、8 IN_PROGRESS、7 IMPLEMENTED、2 BLOCKED，共 17 项未验收。G05 的部署模型、订阅行情和逐家券商联调仍缺，G08 仍待其余要求和严格完成门槛通过。

### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(daily-market|public-event|opportunit|watchlist-input\.|render\.|provider|trading-library\.|strategy-|composition\.|research-allocation|library-monitoring|conversation-|personal-workspace|workspace-|account-selection|scope-|chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
