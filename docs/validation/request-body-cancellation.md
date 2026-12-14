# 请求体取消与宿主退出复验验收记录

## S252 · 请求体取消与宿主退出复验（2026-12-13）

针对 S251 首次全量停滞复现。Node v26.11.1 下，调用方只保留响应 Promise 时强制执行垃圾回收，兼容请求三次都未收到取消，保留 Request 的对照两次正常。开启跟踪后中止或关闭也会留下未清的活动操作。主 API 在客户端取消、会话失效和服务器退出三个对照中均能取消。兼容入口由旧宿主安装，主 Hono 服务没有挂载它。

两端共用原有 30 秒接收期限。兼容读取按整个请求体计时，空块不追加。实测未收到数据、已收到合法 JSON 但流尚未关闭两种情况分别约 30.02 秒返回 408 REQUEST_TIMEOUT，只取消一次，无业务调用。错误流取消不等待，释放监听器、定时器和读取锁。第一版修复后另发现业务启动后也会丢失信号。现在保留每次调用的信号直到退出，收到取消返回 499 CANCELLED，已完成的业务按真实结果展示。保留和丢弃原始引用、直接调用、经宿主跟踪和主动关停六种执行组合均释放完成。中止不等于撤销已发生的动作。

独立回环监听器验证，客户端未发完请求头时旧版等待 37 秒仍需由测试客户端断开。关闭时现在记录各连接的在途响应，释放未开始请求的连接并等待业务调用结束，防止断连后过早关闭存储。复测半截头退出 2 毫秒，未完成上传在服务关闭及会话注销时均返回 499。以上时长属于本机样本。复用连接还验证了已开始的 401 响应内容完整、长度一致。初测误把未认证首页预期为公开内容，改用未登录会话接口验证鉴权响应。未扩大任何权限。

两轮 390px 独立 Pi 应用核对无效阈值、保存、来源关闭返回 503 UNCONFIGURED、暂停、注销、重启恢复及再次注销。初次截取第二轮注销时仍显示退出中，等待完成后补录，两次均隐藏规则。未调用外部数据、模型与券商，无通知或订单。账户、账本、交易、策略与审批前后相同。服务均已关闭。

新增 11 项，关停相关 53 项连续 5 轮通过，专项 1,382 项与 npm test 全量 2,526 项通过，均无失败、跳过或取消。构建与改动文件检查通过。干净候选按锁文件隔离复测，沿用 S229 的离线原生搜索依赖，实际记录见本批 release-checks.json。

设计 v213 保留全部 114 项原验收条件、29 条追溯和 70 项参考。98 VERIFIED、7 IN_PROGRESS、7 IMPLEMENTED、2 BLOCKED，共 16 项未验收。G05 仍需真实部署模型、订阅行情与逐家券商验证，G08 仍需其余必选项及严格检查实际通过。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(bootstrap\.|server-maintenance\.|compatibility-|http-|api-|public-alert|alert-|market-alert|daily-market|public-event|opportunit|watchlist-input\.|render\.|provider|trading-library\.|strategy-|composition\.|research-allocation|library-monitoring|conversation-|personal-workspace|workspace-|account-selection|scope-|chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
