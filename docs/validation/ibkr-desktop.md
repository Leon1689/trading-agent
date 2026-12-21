# 在 Mac 上使用 IBKR 模拟账户

2026-12-21 · v246 · S295　[配置与证书](ibkr-paper-local.md) · [逐笔审批](ibkr-paper-orders.md) · [策略历史](../strategy-records.md) · [验收状态](../agent-requirements.json)

## 先按目的选择入口

| 目的 | 在 `trading agent IBKR.app` 中选择 | 结果 |
| --- | --- | --- |
| 第一次看账户 | 只读工作台 | 打开临时工作台，查看现金、可用资金、持仓、委托与成交。停止后清除本次临时目录。 |
| 复查独立模拟工作台中的一笔旧单 | 复查原单 → 仅复查这一次 | 只读核对本机唯一带券商编号的原单。没有记录或多笔记录时不猜选。不更新账本，不解锁额度。 |
| 保留记录并逐笔核对 | 模拟订单 → 核对本次权限 | 沿用该模拟账户的独立本机记录。提交、警告答复、改价、撤单、替换、换汇与资金跟踪各自审核。 |

此应用无需手机、远程网络配置或付费模型。打开窗口不会读取账户。只有本人点击后才检查本机 Gateway。未启用实盘、自动委托、后台重试、自动登录或会话接管。停止工作台不会撤单。关闭浏览器标签页不会停止工作台，结束使用请在启动器中点击「停止」或「退出」。

## 安装与登录

1. 准备 macOS、Xcode 命令行工具、Node.js 26、Google Chrome 和已安装的官方 Client Portal Gateway。按[本机只读说明](ibkr-paper-local.md)核对 HTTPS 证书。入口只使用本机地址。证书校验失败时先核实配置。
2. 在仓库根目录安装并构建。若目标已有同名应用，请选新的输出目录。命令不会替换旧版。应用引用当前代码目录和构建时的 Node.js 路径，移动目录或更换环境后请重新构建。

```sh
npm ci --ignore-scripts
npm run build:web
npm run check:mac
zsh -f scripts/macos/build-desk.sh "$HOME/Applications/trading agent" --ibkr-only
```

3. 在访达打开新应用。点击「登录指引」可定位已安装的网关启动文件，由本人自行核实和启动。若已有网关则不要重复启动。用同一台 Mac 的浏览器在网关登录页选择 Paper Trading。单独登录 TWS 可查单，不能替代此接口的登录。不要在聊天中发送账号、验证码或私有登录链接。
4. 在启动器填与网关一致的 HTTPS 端口。界面预填 5001，可自行修改。只接受已连接、无冲突、唯一选中的允许模拟账户。切换账户、网关重启、浏览器会话失效时，停止本地工作台，再重新核对权限。「重开已登录的页面」仅复用有效的浏览器会话。
5. 「模拟订单」在显示账户尾号和权限摘要后等待本人选择。确认后再次按完整身份检查模拟会话。核对期间即使两个账户尾号相同，切换也会阻断启动。启动授权不构成任何一笔订单的授权。改价和换汇默认关闭，停止后再次启动须重选。

## 从一句话到人工审批

选择「模拟订单」，在持仓简报选中对应账户。到「对话 → 本轮权限」勾选「订单拟定/查询」。展开「研究与交易任务 → 拟定订单 → 单腿限价拟单」。在股票表单点「用一句话填写股票条件」。以下均是虚构示例，不会预填。

| 输入 | 填入 |
| --- | --- |
| 买入开仓 TEST 1 股，限价 10.25 美元，当日有效 | 买入开仓、1 股、10.25 USD、DAY |
| 卖出平仓 TEST 2 股，限价 12 美元，撤销前有效 | 卖出平仓、2 股、12 USD、GTC |
| Buy to open 1 share of TEST, limit USD 10.25, DAY | 与第一项相同 |

仅支持单句、常规时段、正整股和最多两位小数的美元限价。其他情况请回到手动表单核对。拒绝否定指令、附加动作、缺项、多个标的和模糊价格。点击「填入表单并核对」会替换本页条件并清空旧合约编号。原句不发给模型、网关或服务器。

下一步由本人检查字段，点击「准备未提交草案」，核实股票合约，获取预览，再去收件箱。核对预测费用、行情状态及时间、原委托和实际可用资金。只有生成冻结确认卡、逐项勾选并点击对应的 **Human in the loop** 才能发起该次操作。原条件、账户或确认时效变化后须重新核对。每条新警告单独处理，不会自动答复。详情见[操作顺序](ibkr-paper-orders.md)。

## 先核对证据，再决定是否继续

- **报价**。把 [IBKR 行情快照](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/market-data/live-market-data-snapshot)中的 13 位更新时间转成 UTC，和预览接收时间、预览有效期分开。根据[字段 6509](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/market-data/market-data-fields)显示原始标识及含义。延迟、冻结、未订阅、时点缺失和字段不完整均须单独考虑。
- **账户活动**。[委托列表](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/order-monitoring/live-orders)最多返回 1,000 项。达到上限时，不能把可见记录当成整户完整状态。[持仓接口](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/portfolio/positions)分页读取，重复合约、账户错配和跨页矛盾需要重新核对。缺权限、读取失败与真实空列表分别呈现。
- **未决原单**。先在收件箱查单，或用一次性复查。未激活、未知、缺有效期、成交与剩余数量冲突、列表未见、仅有[单笔详情](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/order-monitoring/order-status)时均保留未决。[成交接口](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/order-monitoring/trades)仅覆盖当日及此前六日。另行查看[近七天合约活动](ibkr-history.md)不能替代同一委托的回执。不要因查不到而重发。可由本人在 TWS 或[模拟账户报表](https://www.interactivebrokers.com/support/faq/content/download-paper-account-activity-statements-83248035)核实。缺交易记录不能推断已撤。
- **改撤与替换**。改价仅限允许范围内已核实、未成交的常规时段美元股票限价单。买入开仓只能调低，卖出平仓只能调高。撤单请求获受理后仍要查终态。替换仅在原单最终撤销且真实剩余为正整股时准备新草案。关联和额度继续由服务端检查。
- **换汇**。启动前单独勾选本次换汇，仅支持美元换入 EUR、GBP、AUD 或 NZD 中的一种。滚动 24 小时上限、单笔费用预留、保留现金均用美元填写，最多两位小数。没有预设金额。上限须大于费用预留。收件箱另行查看报价、可用资金和费用，再独立确认。实际成交和费用可能变化。没有转账权限。
- **资金与保护**。在同一账户和会话中，先核对资金计划、资金快照和整户保护。在「PAPER 策略资金跟踪」选择「读取本地跟踪记录」，再选择「使用已复核的账户保护快照」。若旧记录缺少会话依据、读取失败或失效，先刷新资金，再刷新整户保护。两个面板会使对方的旧卡失效。复用只减少重复读取。暂停、恢复、跟踪和下单分别核对。
- **策略与高级规则**。[历史快照和日结单](../strategy-records.md)只能辅助核实本人导入的固定版本。只读取本人选中的单日文件，原始 CSV 不上传。策略 JSON 导入会在浏览器和接口检查小数原文。浏览器无法保留数值原文时拒绝导入。[条件与多腿演练](conditional-capability-and-leg-review.md)仅核对规则、合约和候选能力。原生触发、OCO 和整组执行仍阻断。

## 可以离线复验的范围

在已安装依赖的工作副本运行。浏览器用例仅连接临时本机应用，所有券商响应均为合成数据。原生测试只启动测试二进制自身，检查设置、分段结果、异常、拒绝未经确认的工作台以及停止。

```sh
npm run build:web
npm run check:mac
npm run check:hub
npm run check:ibkr-orders
npm run check:browser
npm run check:startup
npm test
npm run check
npm run check:complete
```

仍需真实凭证和本人在场的环节包括非空活动、原单终态、真实账户切换、从对话到同一 PAPER 回执、各项获准的改撤与换汇、日结单格式和策略归属、实际结算与失联恢复。测试不会要求为验收而新做一笔交易。其他券商和手机端的验收条件保留。以[矩阵](../agent-requirements.json)与严格检查结果为准。
