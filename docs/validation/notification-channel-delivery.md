# 通知渠道配置与单次远端投递验收记录

## S253 · 通知渠道配置与单次远端投递（2026-12-13）

「收件箱 → 通知投递与隐私」分别显示本机、桌面和远端状态。未读通知下可打开「核对远端投递」，先显示固定通用文字和接收范围，须本人勾选并点击「仅发送这一次」。隐藏后移除核对页、正文和回执。隐藏选择仅在当前浏览器同一应用地址保留，换端口或设备需再次核对。已读/归档只能看记录。本机保留只移动已读通知，归档可恢复。

工程选用 [Pushover API](https://pushover.net/api) 作为可选通道。默认关闭。只有本人需要且已核对接收端时，在受控部署配置增加 `"notificationDelivery":{"enabled":true,"provider":"PUSHOVER","recipient":"PERSONAL_DEVICES"}`，在宿主环境单独设置 `TRADING_AGENT_PUSHOVER_APP_TOKEN` 和 `TRADING_AGENT_PUSHOVER_USER_KEY` 后重启。仅使用本人用户密钥，不得配置群组。接收范围为该用户的全部活跃设备。服务会获知调用时间和固定通用提示。核对时点并不能证明密钥归属，错误配置可能改变接收人。不要将真实值写入文档、聊天、模型或行情配置。未开启、凭据缺失和未核实接收端分别提示。无后台自动发送。

核对绑定通知版本、60 秒期限和浏览器会话，私有签名只在本进程有效。本人单次提交后先原子写入本地尝试和审计，再请求固定的用户验证接口。发送前复核会话和通知是否仍未读。只发送固定提示、低优先级及必要的服务凭据，不含原通知内容、编号、账户或标的。各次 HTTPS 请求独立限 10 秒和 16 KiB，拒绝重定向及不确定回执。仅在服务明确受理时标记排队，不声称已送达。拒收、核验失败、发送前取消与结果未知分开。未完成的尝试重启后保守显示未知，避免再次投递。每条通知仅登记一次，失败也不会自动补发。

桌面仍需本人启用，分别显示尝试、浏览器 [show 事件](https://developer.mozilla.org/en-US/docs/Web/API/Notification/show_event) 和 [click 事件](https://developer.mozilla.org/en-US/docs/Web/API/Notification/click_event)。不据此标读。三轮 390px 独立 Pi 应用使用 10 条合成通知。首次运行由测试进程拦截六次接收端核对和四次模拟提示，结果为受理 1、拒收 1、核验失败 1、发送前取消 1、断开及超时未知 2，共 12 条登记与结果事件。三语、60 秒过期、同源刷新隐藏保留、未读 7 与已读 3 筛选、7 天归档两条后恢复一条均核对。重启切换为关闭和缺凭据后仍可查回六条记录，无新增投递。未调用实际外部服务、模型、交易或钱包，未申请系统通知权限。桌面展示和点击仅测受控回调。应用均已关闭。

新增 25 项测试。初跑专项发现全路由测试未装载新接口，已补齐，原有反例仍执行。190 个查询、61 个路径、147 个写入反例通过。改动文件与构建检查通过，131 项通知相关测试、1,421 项专项和 npm test 全量 2,551 项通过，无失败、取消或跳过。70 项功能追溯含 367 个具名测试。

设计 v214 保留 114 项原验收、29 条追溯及 70 项参考。98 VERIFIED、6 IN_PROGRESS、8 IMPLEMENTED、2 BLOCKED，共 16 项未验收。F31 真实 OS 与远端设备仍待本人授权联调。G05 缺真实部署模型、订阅行情与逐家券商验证，G08 依赖其余未验收项与严格门槛。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(desktop-|notification|personal-workspace|bootstrap\.|server-maintenance\.|compatibility-|http-|api-|public-alert|alert-|market-alert|daily-market|public-event|opportunit|watchlist-input\.|render\.|provider|trading-library\.|strategy-|composition\.|research-allocation|library-monitoring|conversation-|personal-workspace|workspace-|account-selection|scope-|chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
