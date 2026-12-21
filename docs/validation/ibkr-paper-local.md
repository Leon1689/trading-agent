# IBKR 模拟账户联调与复测

## v246 · 电脑端只读复查

[新 Mac 启动器](ibkr-desktop.md)可单独运行一次复查。账户不一致、同义字段冲突、数量无法核对、订单列表达到返回上限、成交更正或时间异常均不能作为终态凭证。连续读回分别核实身份、买卖方向、金额与成交数量。列表未匹配时，单笔详情只提供线索。本人仍须在券商端核实原单。缺本机记录与网关不可用分别提示。结束时不打印账户、委托标识或登录链接。

## v235 · 只读结果如何判定

当且仅当已匹配的列表记录报告终态、有效期可核对且近期观察没有矛盾时，`npm run ibkr:recheck` 返回 0。退出码 2 表示仍需对账，1 表示未完成查询。`Inactive`、时间条件缺失、仅单笔详情、查询窗口内没有已报告的成交、同一编号出现多次、疑似更正或数量冲突均保留未决。零退出码只说明这次观察满足核对条件，不会修改本机订单、释放额度或触发交易。

使用 [IBKR Trades](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/order-monitoring/trades) 与 [Live Orders](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/order-monitoring/live-orders) 的各自可见窗口。仅对原单关联的唯一成交编号按十进制相加。版本式编号的冲突是保守提示，参考 [TWS 执行记录说明](https://www.interactivebrokers.com/docs/tws-api/ref/execution)。不把编号后缀当成 Client Portal 的正式更正证明，不选取猜测的最新值。历史记录有不一致时还需本人核对正式回单。

2026-12-17 · S279。当前[原单查询](mobile-hub.md)在已确认列表缺失时补查单笔详情并再次验证账户。未获得独立列表印证时，单笔结果仍是单独线索。保留历史证据、旧单占用和逐笔本人确认。下述为此前版本的核验记录。

2026-12-15 · S268 · 设计 v227 · 基于 8f52927。应用仍采用独立的只读查询和 PAPER 执行许可。其他券商的新增开发暂缓，原条件保持。

## 只读核对本机唯一原单

2026-12-15 · S275 · 设计 v231。仅适用于之前在独立模拟工作台保存过一笔带券商编号的委托。本人先登录官方 Gateway 的 Paper 模式。按下文检查本机证书和端口，随后在仓库目录运行一次。

```sh
NODE_EXTRA_CA_CERTS=/path/to/verified-local-gateway.pem npm run ibkr:recheck -- --selected-paper --port 5001
```

[只读命令](../../scripts/ibkr-paper-recheck.mjs)核对已登录的单一模拟账户，以只读方式查询本机的原单标识、条件和历史成交数量。它不读取人工确认凭据、登录口令或警告答复编号，不会新建草案、启动交易工作台、发单、改撤、接管其他会话或自动保活。没有原单、带编号的记录不唯一或账户变化时停止。多笔订单请在[收件箱](ibkr-paper-orders.md)按原单逐一核对。

[读回逻辑](../../packages/infrastructure/src/ibkr-order-readback.ts)在订单和成交查询前后检查模拟身份。委托列表清缓存后若首次为空，会按限速再读一次常规列表。只在身份、合约及数量可靠时返回订单状态。单独判断有效期差异。近期成交仅核对是否有关联记录，不能替代清算或推断终态。根据 [IBKR 成交接口](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/order-monitoring/trades)的使用建议，每个会话宜只查一次成交历史，该命令每次运行只调用一次。请勿循环运行。

退出 0 表示列表查到原单且没有识别到报告缺口，仍须核对券商状态和实际数量。退出 2 表示列表未匹配、条款差异或来源不完整。退出 1 表示登录、唯一原单或运行环境未通过。空结果不能证明没有成交，不应据此重发。命令不更新收件箱或账本。

## 本机复测

前提为 Node.js 26、按本项目锁文件安装的依赖、同一台电脑上运行的官方 Client Portal Gateway 和已由本人登录的 Paper 会话。网关默认为 5000。本次 Mac 上该端口被占用，网关使用 5001。端口是服务地址的一部分，模拟身份由 [IBKR 会话接口](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/accounts/receive-brokerage-accounts) 和账户选择共同确认。

启动前按 [IBKR 的本地证书说明](https://www.interactivebrokers.com/docs/web-api/authentication/cpgw/client-portal-gateway-faq)准备签发给 localhost 的有效证书，将相应的受信 PEM **公有证书**仅交给本次 Node 进程。不要把密钥、口令、账户编号、登录链接或网关日志加入仓库。下列命令在同一台电脑上分开执行，路径需指向已核对的证书。

```sh
NODE_EXTRA_CA_CERTS=/path/to/verified-local-gateway.pem npm run ibkr:check -- --selected-paper --port 5001
NODE_EXTRA_CA_CERTS=/path/to/verified-local-gateway.pem npm run ibkr:workbench -- --selected-paper --port 5001
```

- `--selected-paper` 明确选择本次唯一且已选中的模拟账户。未登录、并发冲突、账户不唯一、身份不符或未报告 PAPER 时停止。不会通过接口切换账户、抢占会话或保活。
- 检测只输出状态、时间及可见行数。退出 0 表示本次读取符合检查条件，1 表示未完成，2 表示连接成功但有数据缺口。即便通过，数据也来自多个请求，订单和成交仅覆盖当次接口可见范围。
- 工作台使用临时目录、随机本地端口、只读配置。未启用模型、后台监控或执行。仅在本人电脑打开终端给出的本地链接。在「持仓简报」选择账户，授权本次只读查询，再选择「读取新快照并查看资金与成交」。授权默认未选，撤回后隐藏明细。退出浏览器后在终端按 Ctrl+C 结束服务并清理临时目录。异常强制结束可能留有临时文件，不作持久账本使用。
- 现有应用可在 `providers.ibkr` 设置 `paperOnly: true`，同时给出明确的本机 `baseUrl` 和单一 `accountIds` 白名单。不要修改 `execution` 来解决只读错误。配置普通多账户接入时可保留原行为。没有新增任何执行授权。

## 代码与数据路径

[命令入口](../../scripts/ibkr-paper-read.mjs)仅连接本机 HTTPS。它先查 [认证状态](https://www.interactivebrokers.com/docs/web-api/authentication/faq)，再核对可见账户集合、唯一选中项和布尔标志。显式选择的身份只在当次进程有效。常规读取经 [IBKR 适配器](../../packages/infrastructure/src/broker-read-adapter.ts)、[账户服务](../../packages/application/src/accounts.ts) 和 [活动明细](../../packages/application/src/account-activity.ts)。新增 paperOnly 读取先验身份，再拿账户资料。若订单查询前或整份快照完成时身份发生变化，停止并丢弃结果。其他来源的读写范围保持原样。

[账户契约](../../packages/contracts/src/account-id.ts) 识别 DU 后接 1–18 位数字及本次遇到的 DUT 后接 6 位数字，保留前导零，不推断其他格式。配置、API、查单、任务、表单、预算、监控、换汇和[执行路径](../../packages/infrastructure/src/ibkr-paper-transport.ts)共用该规则。实际提交仍须独立账户白名单、有效 PAPER 会话、固定版本和本人审批。界面中的只读检测没有执行适配器权限。

## 实际验证和限制

| 项目 | 现场证据 | 尚不能推断 |
| --- | --- | --- |
| 登录与证书 | 初始会话返回 401。人工登录后，会话、账户列表和只读快照可用。默认本地证书过期，更换为本机独立证书后重启，由本人重新登录。Node 严格校验成功。 | 不保证下次登录仍有效。未启用自动登录或系统全局信任。 |
| 只读快照 | 在独立实例核对所选单一 PAPER 账户、现金、可用资金、购买力、持仓分页、可见委托与近期成交。工作台初始未授权，主动读取一次返回 200，撤回后不再显示明细。390 和 1280 像素视口通过。 | 没有验证跨账户切换的真实样本、非空持仓/成交的完整性、历史对账或付费报价。 |
| 股票预览 | [合约资料](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/contract/find-all-info-and-rules-for-a-given-contract)实测股票乘数为 null，首次解析在预览前停止。修复后仅调用一次获准的 [What-If](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/orders/preview-order-what-if-order)，收到模拟预估佣金和预览提示。随后只读复核，未见新增委托或成交。 | 现场检测只保留提示存在这一事实，未采集正文。行情首次返回未提供可验证的最新价。未发送订单或答复警告。 |
| 预览展示 | 分列报价时间与预览接收时间，缺价显式提示，原始警告以文本显示。三语测试采用合成警告。 | 界面未回放真实账户数据。未从缺失行情推算价格或订阅权限。 |

复验使用 [账户与传输用例](../../packages/trading/test/ibkr-paper-identity.test.js)、[命令隔离用例](../../scripts/ibkr-paper-read.test.mjs) 和 [三语展示用例](../../apps/web/test/language-orders.test.js)。集成回归中的订单、修改、撤销、换汇、策略、余额边界与失败响应均使用隔离合成输入。没有用用户会话演练以上写入。F13、F32、F34、F35、F52、F56、F57、F61、F66、F70 仍需各自剩余的行为证据。G05、G08 尚未通过。
