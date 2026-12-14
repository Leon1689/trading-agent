# 公开期权合约筛选与供应商指标时点验收记录

## S254 · 公开期权合约筛选与供应商指标时点（2026-12-13）

进入「对话 → 查询供应商 IV / Greeks / OI → 公开期权日表」。数据源独立、默认关闭。按需在 `providers` 中显式启用 `taifex.enabled`。两张日表分别为 4,239,298 和 1,338,499 字节，第一张超过单次默认上限 2 MiB。本次只在隔离环境指定 `limits.maxBytes=8388608` 和 `limits.timeoutMs=50000`，保留工程默认值。共享限制的作用范围见工程 `docs/provider-setup.md`。只需市场数据权限，未传账户、凭据或筛选条件。

[每日行情](https://data.gov.tw/dataset/11320) 共 13,070 行，[每日 Delta](https://data.gov.tw/dataset/11321) 共 9,250 行。2026-12-11 一般交易时段 TXO 3,286 行，CDO 144 行。按商品、系列、十进制行权价与方向核对。TXO 配对 2,936 行，202612F2 的 350 行保留报价和系列，不猜到期日或 Delta。CDO 全部配对。[台指规格](https://www.taifex.com.tw/cht/2/tXO)按指数每点新台币 50 元。[台积电 2330 对应 CDO](https://www.taifex.com.tw/cht/5/sSOFSP) 按[标准股票合约](https://www.taifex.com.tw/cht/2/sSO)每张 2,000 股，排除[调整型合约](https://www.taifex.com.tw/cht/4/sSFAdjustedInfo)。标识是行情核对键，不可下单。

期限使用合约表内日期减行情日的日历天，未知日期不命中日期或期限筛选。成交量和 OI 按张计，报价与买卖价差按点计。只用正的双边报价比较价差，整表先过滤排序再限定数量，15 分钟内可在同一快照重筛和翻页。刷新、重启或商品不符均需重读。[交易所关于 Delta 的说明](https://www.taifex.com.tw/cht/3/optDailyDelta)指出下午可能预先披露下一营业日数据。接口没有逐行生效时间。行情日、两次接收时间与未知的 Delta 生效日分别保留，原值不换算，OI 只有报告日，IV、Gamma、Theta、Vega 均缺。所有成功查询仍标为 PARTIAL。

臺灣期貨交易所 2026 年，選擇權每日交易行情、選擇權每日Delta值，依[政府資料開放授權條款第1版](https://data.gov.tw/license)提供，須遵守條款方可使用。

三次独立启动，首轮实际完成四个公开 GET，第五次在撤权时中断，没有捕获上游结果。后两轮拦截外部请求，复核撤权信号、403、响应超限、原表异常和恢复，未请求重发订单。15 次研究任务回执、35 份 390 像素宽度检查，三语、到期日缺失、清空和重授权通过。合计 35 条浏览器展示记录与原始来源匹配。另用相同日表离线回放 18 组条件共 156 页，独立 Python Decimal 对照累计 7,193 条含重复筛选的记录，覆盖两个商品的全部一般时段合约。实际模型、私人账户、券商和提交均为零。

首轮专项发现授权署名未使用三语字典，已补译并区分拒绝、超限和数据损坏。最终 1,437 项专项、2,567 项全量通过。设计 v215 维持原有 114 项验收、29 条追溯及 70 项参考。F14 已实现，付费行情完整链及订阅权益未验收。F15 仍待核对其余单位、来源与时点。98 VERIFIED、9 IMPLEMENTED、5 IN_PROGRESS、2 BLOCKED，共 16 项未验收，含非 BOBBY 的 G05、G08。真实部署模型、订阅和券商各自验证，严格门槛保留。

### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(taifex|option|public-options|historical-options|alpaca-|desktop-|notification|personal-workspace|bootstrap\.|server-maintenance\.|compatibility-|http-|api-|public-alert|alert-|market-alert|daily-market|public-event|opportunit|watchlist-input\.|render\.|provider|trading-library\.|strategy-|composition\.|research-allocation|library-monitoring|conversation-|personal-workspace|workspace-|account-selection|scope-|chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
