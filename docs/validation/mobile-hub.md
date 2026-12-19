# 本机 Hub、手机输入与 PAPER 验收

2026-12-19 · S291 · v244。手机铃铛先显示[通知中心](iphone-pairing.md)。点「配对设置」打开原配对页。手输绑定和旧版 iPhone 横幅送达已由本人确认，新版点击定位与本机历史仍需真机复测。

2026-12-18 · S286 · v239。[手机真机验收与配对步骤](iphone-pairing.md)补充 F46 的设备结果，更新 F31 入口和两端短码。

2026-12-17 · S279 · v233

本版将 G09、U07、U08 纳入原有清单，合计 117 项。用户补充的页面与听写要求进入 U07、F46。条目状态由[需求矩阵](../agent-requirements.json)管理。保留原有 70 个个人功能和 29 行历史需求追溯。

## 手机端的交互变化

| 操作 | 新版要求和本轮结果 |
| --- | --- |
| 打开对话 | 直接显示一个问题框、麦克风和快捷问题。去掉“研究草稿”及环境、配对说明。提醒和语言收进右上角按钮 |
| 点击麦克风 | 同一次点击调用浏览器单次识别。无应用内许可勾选和二次确认。使用当前界面语言 |
| 停止说话 | 最终文字追加到同一个可编辑输入框。重复回调只写入一次。临时结果、识别失败和迟到结果不替换原输入 |
| 取消或拒绝 | 页面隐藏、会话变化或禁用会取消识别。浏览器不提供识别时聚焦原输入框，提示键盘听写 |
| 发送 | 私人页面只在本人点击发送后调用研究服务。朗读单独选择。公开页面仅提供本地输入、复制、朗读、提醒配对 |
| 查看成本 | 在已授权私人页查看每股名义成本、期权净额、每股调整、个人每股成本及更新时间。隐藏、离线、授权失效时移除旧金额 |

[浏览器识别接口](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) 可能使用联网语音服务。页面通过[单次识别](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/continuous)等待最终文字，最多 60 秒。没有录音上传到项目服务器的接口。系统和浏览器自行处理首次授权、撤权及设备选择。[Safari 语音支持说明](https://webkit.org/blog/11648/new-webkit-features-in-safari-14-1/)和 [iPhone 键盘听写](https://support.apple.com/guide/iphone/dictate-text-iph2c0651d2/ios)给出了系统前提和替代输入方式。此版取代 [S122](mobile-voice.md) 当时要求的语音复核流程。

## 可复验的隔离测试

从全新安装的仓库执行以下命令。浏览器测试需要 Chrome 或 Chromium，可以用 `CHROME_PATH` 指定可执行文件。

```sh
npm run build:web
npm run build:mobile
npm run check:hub
npm run check:mobile
npm run check:browser
node --test apps/api/test/private-mobile.test.js apps/web/test/voice-access.test.js packages/trading/test/iphone-alerts.test.js packages/trading/test/ibkr-option-research.test.js
```

- G09 检查无凭据启动、不同用户的会话和数据隔离、重启恢复、参数检查、私人端口按需启用。另见[部署步骤](../local-hub.md)。
- F46 与 U07 检查公开站点子路径、320 和 390 像素宽度、离线重开、麦克风点按、两轮识别、输入期间编辑、拒绝与后台取消。使用模拟语音，未启动物理录音。iPhone 旧版从主屏幕打开及展示示例已由本人确认。Mac 旧版语音和朗读记录保留。本人已在 S286 确认新版主屏幕听写和朗读。
- U07 与 U08 在模拟私人转发、隔离账户和本机 Pi 会话中验证。模型和财报使用固定样例。连续提问会显示工具状态、财报来源、表格和缺项。演练中手机未将个人成本或账本凭据带入模型。成本自动刷新以本机已核实账本为准，每 5 秒重新读取。100 股、20,000 美元总成本，净期权收入 445、143、540 美元，对应每股个人成本 195.55、198.57、194.60 美元。未知项目继续显示缺项。实际券商税务成本独立保留。用户本人安装 VPN 并配置 HTTPS 后，仍须用移动网络验证一次私人地址。
- 公开站点与私人站点分开构建。静态发布只有 8 个文件，含空的 `.nojekyll`。根页面及 6 个资源通过 HTTPS 读回并与构建逐字节核对。公开程序不转发对话、账户或券商请求。

## 一条 iPhone 提醒

macOS 的 `node scripts/phone-alert-demo.mjs --open` 在独立临时目录启动一小时的只读工作台，依赖已构建的桌面页面与 Chrome。唯一示例是“iPhone 提醒 · 隔离测试”。未加载模型、券商或用户账本。测试结束关闭工作台，临时配对和地址随会话释放。

1. 从 iPhone 主屏幕打开[公开页](https://leon1689.github.io/trading-agent/)，点右上角铃铛。按 [WebKit 的主屏幕通知说明](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)，系统通知需用户操作。
2. 电脑打开收件箱，展开「手机提醒 · iPhone」，生成提醒配对码。5 分钟内在公开版点铃铛 → 配对设置，扫码或粘贴电脑邀请，私人版可输入 12 位电脑码。点「允许通知并生成回执」，系统权限由本人决定。
3. 公开版和私人版都可直接手输 12 位手机回执码或用电脑扫码。若要粘贴，请点「复制 12 位回执码」，只复制 12 位纯数字。公开版可在生成前选择「仅用扫码，不经加密中转」。核对数字后由本人绑定这部 iPhone。配对不发送提醒。仅在示例通知下点“核对 iPhone 提醒”。本人核实通用文案后，如同意再点击“仅发送这一次”。
4. 只记录是否受理、手机是否收到、点击后能否回到应用。队列受理不能证明横幅送达。无响应不自动重试，不转投其他通道。演练后分别解除手机订阅与电脑配对。

桌面隔离测试用合成订阅走到发送前停止。独立投递测试使用本地替代传输验证加密请求、目标、超时、撤销、无二次发送。真机收件须本人核实。

## IBKR PAPER 只读核对

2026-12-17 02:33 UTC，已登录的模拟会话返回 AAPL 2027 年 1 月到期、行权价 275 美元的四个看涨期权快照。四组均为冻结数据。按 [IBKR 行情字段表](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/market-data/market-data-fields) 对照字段编号。保留 IV、Delta、Gamma、Theta、Vega 及未平仓量的原始精度，两组未平仓量为精确张数，另一组显示 `6.86K`，一组缺失。缩写与缺失都不参加精确张数筛选。快照时间不替代单个字段的时间。Theta 的供应商时间单位未经证实，未按仓位乘以 100，未推断实时订阅权益。实测范围限字段读取与未知处理。

同日只读复查没有匹配到历史 PAPER 原单和对应成交，保留之前的历史回执与占用。未推断撤单、成交或过期，未提交新单。无工作中委托时不进行改撤测试。其他券商不在本次范围。

### 补充验证

手机切到后台即隐藏对话并终止听写。在内存中仅为当前设备授权保留尚未发送的输入与最近 12 轮研究内容，重新验证相同授权才恢复。断网、退出、撤权或重新配对时丢弃。手机不自动补发消息，持股成本必须重新读取。

[只读账户数据](../../packages/infrastructure/src/broker-read-adapter.ts)在空列表缺少快照标志时，只再取一次常规列表，不覆盖已经收到的订单。实际持仓、现金和余额仍取券商独立字段。近期成交按[IBKR 成交接口](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/order-monitoring/trades)注明当日与此前六天的范围，仅查一次。

[原单复查](../../packages/infrastructure/src/ibkr-order-readback.ts)区分[活动委托列表](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/order-monitoring/live-orders)、[单笔状态](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/order-monitoring/order-status)和成交。新逻辑仅在完整列表可核实且原单缺失时补读单笔。前后校验同一模拟账户，逐项检查券商编号、标的、合约、方向和数量。详情只作线索，不改本地历史、释放占用或开放交易。历史列表和成交均为空的真实结果对应改动前的读取。补读逻辑已使用合成响应验证，尚未在新会话再次查询。没有发出新单。

F34 增加对话工具 [research_market](../../packages/application/src/ibkr-option-research.ts) 的可选 `ibkrOptions.rulesSide`。在已选 PAPER 账户且具备市场、计算和券商只读范围时，用户可询问某个美股或明确期权合约的 BUY 或 SELL 订单类型。选择股票时使用单一代码，选择期权需同时给定月份、方向、行权价和到期日。使用 [IBKR 合约规则接口](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/contract/find-all-info-and-rules-for-a-given-contract) 校验身份，只返回已知订单类型及单独报告的有效期类别。省略上游账户和自由文本。未知账户适用范围不能用来授权。已在 PAPER 只读核对一只股票和一份期权的双向合约规则，完整工具链以合成数据验证。原生组合、OCO、实际审批与触发均未据此开放。

本轮保持原有的时限与断言，限制全量测试同时运行的文件数，避免多个隔离进程同时冷启动。完整 macOS 验收还需 `rg` 和 `fd`。可由包管理器安装，或把已核对的可执行文件放在当前用户的 `~/.pi/agent/bin`，普通临时 PATH 不会自动授予独立运行器访问权限。
