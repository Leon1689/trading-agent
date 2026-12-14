# IBKR 本机验收指南

2026-12-14 · S266 · 设计 v227

当前只验 IBKR。RockFlow、moomoo 和 Webull 暂缓，无需准备这三家的账户或授权。多券商要求 F56 仍保留。完整状态见[验收矩阵](../agent-requirements.json)和[剩余清单](../cloud-handoff.md)。

## 第一步只需要本机只读权限

| 要准备的内容 | 用途 |
| --- | --- |
| 本人能登录的 IBKR Client Portal Gateway，与应用运行在同一台电脑 | 本人选择账户、完成登录和双重验证。应用使用本机回环地址与可信证书。云端的 localhost 无法访问个人电脑的网关。 |
| 一个允许读取的 IBKR 账户，优先选 DU 模拟账户 | 核对账户身份、现金、可用资金、持仓、委托、成交和时间。账户编号仅在本机填写。本人用 IBKR 对应页面或同一时段的报表交叉核对。 |
| 第二个可访问账户，仅多账户切换时需要 | 验证切换后范围、能力和旧审批失效。只有一个账户也能完成单账户核对。 |

**不要上传账号、密码、验证码、会话、私钥、启动链接或原始账单。** 反馈问题只需说明阶段、是否匹配、错误码和脱敏后的字段差异。不要把网关暴露到公网。证书需要额外信任时使用本机已核验的 CA，保留 TLS 验证。

在安装好项目依赖的设备上，从仓库根目录初始化一个新的个人目录。已有专用目录可直接使用，不要覆盖原配置。

```sh
IBKR_HOME="$HOME/.trading-agent-ibkr"
node apps/trading-agent/cli.js init --home "$IBKR_HOME"
```

打开该目录中的 `config.json`，在已有的 `providers` 中添加 `ibkr`，保留其他必要设置。以下为可单独解析的最小只读配置，示例编号要在本机换成自己的编号。这里 `live` 表示直接读取网关数据，账户实际环境以会话为准。执行模式保持 `READ_ONLY`。同一配置下的连接检查会访问其他已配置券商，因此本轮专用目录只配置 IBKR。

```json
{
  "providers": {
    "mode": "live",
    "ibkr": {
      "baseUrl": "https://localhost:5000/v1/api",
      "accountIds": ["DU1234567"]
    }
  },
  "execution": { "mode": "READ_ONLY" },
  "scheduler": { "enabled": false },
  "strategyMonitoring": { "enabled": false },
  "orderMonitoring": { "enabled": false }
}
```

```sh
npm run ibkr:check -- --home "$IBKR_HOME"
```

命令只读明确指定目录下的配置，复用应用配置校验。它不启动应用、不创建数据库、不登录、不访问网关、不切换账户、不授权。输出只含模式、计数和提示。`sessionChecked` 始终为 `false`。退出码 0 表示配置符合本次检查目标，1 表示请按 `issues` 核对，2 表示参数、文件或配置无效。留意 `reminders` 中的示例编号提示。只检查本次验收范围，结果不改变应用本身支持的配置。

本人完成网关登录后，再在同一台电脑启动应用。

```sh
npm start -- --home "$IBKR_HOME"
```

1. 在设置的「券商只读连接」勾选查看权限并刷新状态。选择「连接并检查白名单账户」，核对范围后本人确认。核对本次返回账户和时间。已启用或历史检查成功都不能证明当前仍已登录。
2. 在「持仓简报」显式选择账户，按次允许券商和持仓读取，获取新快照。比对币种、现金和已结算现金、可用资金、购买力、持仓数量、委托和成交。核对来源时刻、会话选中账户和 PAPER 标志。快照由多次读取组成。网关可见的委托和近期成交范围有限，缺项保留未知，不能推断为零。
3. 有第二个账户时切换并复验。断开后验证新的读取被拒绝，重启后仍断开。断开只读不会退出网关、撤销订单或关闭已配置的独立模拟执行。

## 第二步单独核对 IBKR PAPER

仅在本人决定进行模拟联调后，在专用目录中保留上述只读配置，参考[执行示例](../../config.ibkr-paper.example.json)单独设置 `execution`。该示例本身未提供只读连接。要求 `mode` 为 `IBKR_PAPER`，`ibkr.environment` 为 `PAPER`，`ibkr.accountIds` 只列本轮获准的 DU 模拟账户。为联合验收，执行账户要在只读名单内，两个 `baseUrl` 必须指向同一网关。

```sh
npm run ibkr:check -- --home "$IBKR_HOME" --paper
```

此处 `--paper` 只选择检查目标。**启动应用时不要附加 `--paper`**，启动参数会选择 `LOCAL_PAPER` 本机模拟。核对计数后仍须本人登录并选中对应模拟账户，网关应明确返回选中账户、账户列表和 `isPaper=true`。DU 前缀本身无法证明当前会话环境。

| 范围 | 继续验收的条件 |
| --- | --- |
| F32、F35 | 本人确定允许的模拟品种、金额及订单范围，确认对应交易权限和行情可用性。对照[对话拟单](../conversational-trading.md)逐笔检查预览、警告、受理、查询、成交或撤销及对账。每次对外动作仅由本人在界面确认。结果未知时先查单，禁止自动重发。 |
| F35 改单与换汇 | 改价需独立的 `amendmentAccountIds`。换汇需按账户提供 `conversionLimits`，含 USD 支出、目标币种、每日限额、手续费预留及最低保留现金，金额以美分整数字符串表示。当前支持的目标范围为 EUR、GBP、AUD、NZD，实际权限仍须验证。见[换汇记录](paper-fx-conversion.md)。 |
| F34 | 对照 IBKR PAPER 可用能力逐类核对条件单、止盈止损、OCO 和多腿。当前只允许已支持的单腿限价审批。尚未接入或未证实的复杂订单保持阻断。 |
| F52、F61、F66、F70 | 另需策略范围、资金和暂停阈值、频率和风险限额、可比对的历史记录，复核持仓与挂单、暂停恢复和重启。未授权时仅保留模拟验证。 |

## 本批可复现的离线检查

在隔离环境使用合成数据检查配置、只读请求和订单回报。HTTP 集成用例只连接本机临时网关，验证应用授权、快照和断开后的行为。读取中撤权会丢弃未完成的快照，重启仍维持断开。只读适配器核对来源账户、合约重复与分页，保留时间和数量精度。模拟订单在强制刷新返回空列表后只补读一次，核对完整快照、账户及原单身份、成交数量和长编号。回报冲突保留上一次有效记录，缺少成交数量的撤单不会生成替代单。没有引入自动提交或写入重试。

```sh
node --test apps/trading-agent/test/ibkr-preflight.test.js apps/api/test/ibkr-read-integration.test.js packages/trading/test/ibkr-read-snapshot.test.js packages/trading/test/ibkr-paper-boundary.test.js packages/trading/test/ibkr-amendment.test.js packages/trading/test/ibkr-conversion.test.js packages/trading/test/trade-flow.test.js apps/api/test/order-flow.test.js
```

未接入个人账户、未验证本人授权、未向 IBKR 发送订单。F13、F32、F34、F35、F56、F57 仍需外部证据，G05、G08 保持阻塞。全部 114 项中 98 项已验收，16 项待验收。
