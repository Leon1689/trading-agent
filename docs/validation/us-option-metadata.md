# 美股期权合约身份与订阅行情边界验收记录

## S255 · 美股期权合约身份与订阅行情边界（2026-12-13）

G05 继续补验美股期权研究。对话打开“查询供应商 IV / Greeks / OI”。普通查询使用市场数据许可，跨页筛选另需本地计算许可。[行情快照](https://docs.alpaca.markets/us/reference/optionchain)和[合约查询](https://docs.alpaca.markets/us/reference/get-options-contracts)各自使用固定主机、独立密钥引用及游标。主档默认不开启，单页最多 1,000 条，逐次查询最多 30 秒，默认 5 页，另受通用网络限制。到达来源末页与验证整条市场期权链分开记录。跨页发现冲突、失联、重复游标或超过限制时不保留未经核实的关联。

[主档字段](https://alpaca.markets/sdks/python/api_reference/trading/models.html#optioncontract)中的乘数、大小、交割标的与 OI 日期分别展示。按[请求定义](https://alpaca.markets/sdks/python/api_reference/trading/requests.html#getoptioncontractsrequest)显式请求交割资料。精确核对行权价、到期、方向、标的、合约代码及重复 ID。可选同标的股票交割筛选要求单一股票、数量与乘数和大小一致、分配 100%、无延后交收，另核对主档 ID 和状态。报价每页列出关联、未匹配和已读页数。报告值保留在研究结果，未赋予交易权限。

[指标定义](https://alpaca.markets/sdks/python/api_reference/data/models.html#optiongreeks)说明各希腊字母的变化含义，无法单凭定义确定所有数值倍率、年化或日数口径。保留 IV、Delta、Gamma、Theta、Vega、Rho 供应商数值及原始时间精度，逐项区分未知计算时点、行情时间、成交时间、OI 日期与接收时间。估算值不回填。响应未声明行情源时保留未知，冲突时拒收。请求 OPRA、HTTP 成功或主档可交易均不证明订阅已核验。

三轮隔离浏览器共 17 次研究，48 个 390 像素状态，合成 GET 共 70 次（行情 26，主档 44）。首轮模拟 OPRA 严格筛选 1 条、普通 3 条，精度不符和重复身份各排除 1 条。增加逐页覆盖显示后，第二轮以 indicative 核对两页各匹配 2 和 1 条，主档后页失败和重复游标均无合格项，错误来源及拒绝访问明确显示。第三轮缺少凭据，供应商请求为零。独立脚本核对 23 条直接显示的来源记录、三语、服务退出和空账本。零远程请求、模型、券商或订单。初测修正测试时钟、传输前请求头及旧页面输入样本，保留历史记录回归、错误来源和隐藏信息断言。

新增 18 项，专项 1,455 项、全量 2,585 项通过。设计 v216 保持 114 条原验收、29 条追溯及 70 项对照。F15 转为 IMPLEMENTED，F14 保持 IMPLEMENTED，G05 和 G08 仍为 BLOCKED。当前 98 VERIFIED、10 IMPLEMENTED、4 IN_PROGRESS、2 BLOCKED，余 16 项含非 BOBBY 2 项。未验收真实美股订阅、逐字段计量口径、真实部署环境与券商。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(us-option|taifex|option|public-options|historical-options|alpaca-|desktop-|notification|personal-workspace|bootstrap\.|server-maintenance\.|compatibility-|http-|api-|public-alert|alert-|market-alert|daily-market|public-event|opportunit|watchlist-input\.|render\.|provider|trading-library\.|strategy-|composition\.|research-allocation|library-monitoring|conversation-|personal-workspace|workspace-|account-selection|scope-|chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
