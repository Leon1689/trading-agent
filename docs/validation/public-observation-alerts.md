# 公开股票事件与预测提醒联调验收记录

## S251 · 公开股票事件与预测提醒联调（2026-12-13）

按原验收条件通过 F30，补测 G05。入口为「收件箱 → 管理价格提醒与只读监控 → 新增公开数据提醒」，预测研究结果也能选指定一侧的盘口。按来源分别启用 providers 下 twse、sec、federalreserve、predict 的 enabled 开关。可手动检查，定期检查还需本地 scheduler.enabled，应用退出即停。所有价格比较保留原始十进制文本。来源时点未知时不判断，未假定具备订阅报价或完整事件覆盖。

金融監督管理委員會證券期貨局 / 臺灣證券交易所 2026 年[上市公司基本資料](https://data.gov.tw/dataset/18419)和[盤後資訊 · 個股日成交資訊](https://data.gov.tw/dataset/11549)依[政府資料開放授權條款第 1 版](https://data.gov.tw/license)提供，须遵守其条件方可使用。按名册核对上市股票身份，收盘日以台北日期计算年龄。用 2330 的 12 月 11 日收盘和 12 月 12 日名册复验，允许五天时可核对，只允许当天时拒绝并返回 STALE_ALERT_DATA。后台读取不替换交互分页快照。

[美联储公告目录](https://www.federalreserve.gov/feeds/feeds.htm)与[SEC 申报接口](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)仅检查当前返回的记录。规则同时限制起始时间、回看小时和关键字。按链接或申报编号持久去重，达到上限时明确停止新增。首轮货币政策、行业和 MSFT 申报分别命中 6、14 和 10 条，重启复查均未重复命中。另两条规则各记录 4 和 10 条。合计 44 条按各自规则计数，同一条公告可符合多条规则。

预测市场核对 Gamma 的市场、结果、合约和令牌标识，再按[盘口说明](https://docs.polymarket.com/trading/orderbook)与[订单簿接口](https://docs.polymarket.com/api-reference/market-data/get-order-book)读取指定一侧最优价格及毫秒时点。实测市场 7740058 的 Yes 最佳卖价。过期、缺边、身份改变、停止交易或缺时点均不能用其他字段补齐。价格阈值和报价均用精确小数比较。

四轮 390px 隔离应用共记录 29 次公开 GET、9 条测试规则和 8 条本地通知，其中一次由隔离应用的调度器自动触发。首测发现事件计数和界面刷新有误，已修复显示并复验旧记录、重新启用和后台触发。一次性规则只在实际产生新通知后暂停。测试覆盖三语、隐藏证据、事务回滚、暂停竞态及调度。未投递到用户桌面或外部接收端，未运行模型、连接券商、访问钱包或交易。服务已关闭。

构建和改动文件检查通过。新增 26 项，专项 1,329 项通过。首次全量在兼容宿主的请求体取消测试中停滞，终止该测试进程并保留日志，单独运行通过。未更改该逻辑重跑 npm test 全部 2,515 项通过，无失败、跳过或取消。另以强制垃圾回收复现调用方未保留 Request 时的取消超时，交由 S252 优先修复。70 项功能追溯含 342 个具名测试。

设计 v212 保留 114 项原验收条件、29 条追溯及 70 项参考和来源标记。98 VERIFIED、7 IN_PROGRESS、7 IMPLEMENTED、2 BLOCKED，共 16 项未验收。G05 仍缺部署模型、订阅行情和逐家券商联调，G08 仍待其余验收及严格门槛通过。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(public-alert|alert-|market-alert|daily-market|public-event|opportunit|watchlist-input\.|render\.|provider|trading-library\.|strategy-|composition\.|research-allocation|library-monitoring|conversation-|personal-workspace|workspace-|account-selection|scope-|chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
