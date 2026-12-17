# trading agent · 云端开发交接

2026-12-17 · S279 · v233。共 117 项，状态见[当前矩阵](agent-requirements.json)。先核对[Hub 与手机验收](validation/mobile-hub.md)和[部署说明](local-hub.md)。当前只继续 IBKR。移动网络访问、本人语音结果、手机到达凭据与真实原单改撤各自验收，不把另一个账户或自动化样例算入。以下为历史交接。

2026-12-16 更新，基于设计 `2026-12-16.v232`。**114 项中 100 项已验收，14 项未验收**。G05、G08 受阻，12 项 BOBBY 功能已实现待验。交接时从[需求矩阵](agent-requirements.json)核对。

## S277 与 S278 · 本轮结果

[对话入口](deepseek-workbench.md)已跑通公开年报和公告追问。个股可本机显示个人成本，支持买入的长期期权回单。F14 在获准 PAPER 上按期限与数量返回实际标识和报价时间，冻结报价与缺项不通过流动性判断。F52 已在独立数据中走完无信号监控的启动、名额限制、暂停、重启、恢复和结束。未向券商写入。原单情况继续按 S275 核对。详见[核验记录](validation/conversational-research.md)。

## S275 · 重新登录后仍须核对原单

当前仅推进 IBKR PAPER。外部重连时未匹配到原单，近期成交无可关联记录，单笔详情不可用。先用[原单只读复查](validation/ibkr-paper-local.md)或收件箱核对本人原账户。若仍未匹配，保留历史，不重发。条件满足后再由本人逐次确认改撤，查回同一委托的实际限价及终态。云端可运行合成测试，不能直接核实本机账户。

## S274 · 继续查未激活原单

仅推进 IBKR PAPER。外部提交后曾查回一笔未激活原单，仍待有效挂单、原单改价及撤单的券商回报。重新登录后先查原单，核对列表、单笔详情及数量。找不到原单也不要自动重发。请按[模拟订单工作台说明](validation/ibkr-paper-orders.md)复核，保留每一步人工确认。独立浏览器测试使用三个合成场景。

## S271 · 空白拟单及回执复核

在已构建前端且可用 Chrome 的隔离环境执行 `npm run check:ibkr-orders`。桌面覆盖空白拟单、合约选择和额外警告，窄屏从已有草案开始。两者固定使用虚构网关。回执存在冲突时保留待核状态，先查原单。见[IBKR 订单核验](validation/ibkr-paper-orders.md)。

## S270 · IBKR 模拟订单核验

见[模拟订单流程](validation/ibkr-paper-orders.md)。本机独立工作台支持本人逐次审批，合成浏览器回归覆盖提交、查询、原单改价和撤单。真实订单要查看本人实际授权和同一原单的券商回执，不得从合成测试推定。其他券商本期暂缓。

## S268 · 本阶段只推进 IBKR

本机网关的个人会话不能从云端工作区直接使用。见 [IBKR 联调证据](validation/ibkr-paper-local.md)。只读账户、浏览器快照、DUT 识别和单次授权的股票 What-If 通过。没有提交订单。优先处理 IBKR 非空持仓、权限与获准回执核对，其他券商开发暂缓。所有既有验收条件与逐笔审批保持。不得为接续任务自动重发预览。

## S265 云端进展

本批修复了 14 个待验收功能中可在本地复现的问题。新增独立浏览器回归，核对未授权语音、四家未连接券商、离线提示、缓存清理及退出。逐项变更、测试范围与下一步见[本批验证](validation/cloud-acceptance-v226.md)。下表仍是外部验收清单，状态按矩阵统计。

## 新对话可以直接发送

> 继续开发 trading agent。先读仓库根目录 AGENTS.md、agent.md、docs/cloud-handoff.md、docs/agent-design.md 和 docs/agent-requirements.json。核对工作分支、HEAD 和最新进度，先跑 npm run check:design。当前仅推进 IBKR，其他券商保持现状。G05、G08 按完整验收条件复核。缺少授权的外部联调保持未验收，先做无需账户或设备的工作。全程使用隔离测试目录，保留本人逐笔确认和只读权限边界。不要读取个人密钥、接入实盘、发出订单或自行批准交易。收尾给出实际通过数、失败原因、剩余 ID 和证据。

## 从干净的工作区开始

仓库为 [Leon1689/trading-agent](https://github.com/Leon1689/trading-agent)，默认分支 `main`。先进入包含 `package.json` 和 `AGENTS.md` 的仓库根目录。云端工作区可能来自较早的环境快照。先检查是否已有改动，保留其他人的工作。清洁的旧版 main 可通过 `git pull --ff-only origin main` 同步。不要为追赶远端而丢弃本地修改。

```bash
git status --short --branch
git log -1 --oneline
bash scripts/cloud-setup.sh
bash scripts/cloud-setup.sh -- npm run check
bash scripts/cloud-setup.sh -- npm run check:publication
```

- 安装脚本适合干净检出。它会按锁文件重建依赖并构建前端，执行设计审计、隔离启动、迁移和重启检查。项目使用 `.nvmrc` 指定的 Node.js 26.11.1。Linux x64 和 arm64 缺少该版本时，脚本使用 npm 注册表中经 SHA-512 核验的运行时包，限于个人缓存目录。需有 Bash、curl、OpenSSL 和 GNU tar。已有依赖时可用 `bash scripts/cloud-setup.sh -- <命令>` 复用运行时。
- 缓存根目录不可写时安装器改用临时缓存，命令结束后清理。要复用运行时，可将 `XDG_CACHE_HOME` 设为个人可写目录。检测到 Chrome 或 Chromium 时自动执行 `npm run check:browser`。也可指定 `CHROME_PATH` 后单独运行 `bash scripts/cloud-setup.sh -- npm run check:browser`。只在本机回环地址使用临时实例。
- 程序运行时不依赖个人知识库。只需使用仓库内的[设计镜像](agent-design.md)、[工程约定](../agent.md)、[功能对照](bobby-coverage.md)、[功能入口](feature-paths.md)及各项证据。不要将个人配置、数据库、会话、密钥或私有原始资料加入仓库。
- Linux 可做代码开发、构建和适用的自动化测试。当前本机文件、Shell、原生进程和部分 PDF 隔离使用 macOS 的 `sandbox-exec`。完整验收在 macOS 上还需 ripgrep 和 fd。保留 macOS 全量回归，不得启用无沙箱回退。平台限制、未运行、失败和通过应分开记录。
- 如需启动应用，请按[使用指南](workbench-usage.md)使用独立目录和合成数据。不要把带有认证信息的启动地址、券商接口或私人目录暴露到公开网络。

## 优先处理的 2 项

| ID | 状态与目标 | 下一步与证据 |
| --- | --- | --- |
| G05 | BLOCKED · 真实行为验收 | 补齐各真实部署、获准行情与券商环境的关键路径及失败反例。已有[本机真实模型与合成订单](validation/local-model-order-review.md)、[历史行情演示](validation/historical-us-options.md)和[多券商受控测试](validation/broker-probe-coverage.md)。按来源分别验收。 |
| G08 | BLOCKED · 可复现运行与完整完成门槛 | 持续复验[干净安装与迁移](validation/clean-bootstrap-journeys.md)、构建、启动、全量行为及严格完成检查。依赖其余要求通过，不能先行勾选。 |

## 仍需完整验收的 12 项 BOBBY 功能

下表均为 `IMPLEMENTED`。所列链接记录当前已有证据。外部数据、个人操作和设备实测须另有对应授权。

| ID | 功能 | 验收缺口与当前证据 |
| --- | --- | --- |
| F13 | [账户与交易查询](validation/account-environment-and-balances.md) | 已见模拟现金和空列表，待核对可归属的非空委托、成交和来源时点。 |
| F15 | [供应商期权指标](validation/historical-us-options.md) | 已读真实冻结 IV 和四个 Greeks。待验证精确 OI、Theta 单位、数据权益及倍率。 |
| F31 | [通知中心](validation/notification-channel-delivery.md) | 已核对 Mac 展示、未读筛选和标读。实际远端送达与撤权仍需验证。 |
| F32 | [对话拟单与人工确认](validation/local-model-order-review.md) | 待本人在独立授权的 IBKR PAPER 环境逐笔操作，验证受理、回报与对账。 |
| F34 | [条件单及复杂订单](validation/conditional-capability-and-leg-review.md) | 逐种核对券商条件、止盈止损、OCO、多腿和触发范围。不能证明支持时明确阻断。 |
| F35 | [交易动作及换汇](validation/paper-fx-conversion.md) | 核对 PAPER 订单全生命周期、改单、换汇、资金和结算。LIVE 继续拒绝。 |
| F46 | [移动端与语音](validation/mobile-voice.md) | 已核对 Mac 朗读和语音草稿。实体手机安装和权限仍待验。 |
| F56 | [多券商接入](validation/broker-probe-coverage.md) | 逐家验证 IBKR、RockFlow、moomoo、Webull 的地区、许可、可用能力和错误。 |
| F57 | [多账户选择](validation/account-environment-and-balances.md) | 核实不同账户身份及只读和执行能力，验证切换使旧审批失效。 |
| F61 | [策略与收益历史](validation/strategy-history-and-reconciliation.md) | 使用经授权且可核对的真实记录验证 30 天与创建以来视图，分别核对收益、回撤、持仓和交易。 |
| F66 | [策略资金与暂停线](validation/paper-funding-review.md) | 对照实际 PAPER 账户资金、费用、净值、挂单、暂停线和模拟差异，保留实盘限制。 |
| F70 | [全策略执行限制](validation/execution-account-protection.md) | 核验真实 PAPER 数据下的仓位、资金、止损、频率、并发、失联、重启及对账。 |

## 收尾判定

1. 确认 114 条原验收条件、29 条追溯、70 项 BOBBY 对照仍完整。更新受影响的实现和行为证据及哈希，不得把已实现直接记为验收通过。
2. 运行 `npm run check:design`、`npm run check`、`npm run build:web`、`npm run check:startup`、`npm test`、`npm run check:browser` 和 `npm run check:complete`。云端平台受限时保留失败记录，并补做相应平台验证。
3. S264 基线在 macOS 上通过 1,923 项专项及 2,812 项全量测试。严格检查仍退出 1。只有实际行为证据完整、114 项均通过且严格检查退出 0，才能宣布全部完成。请在交接中写明版本、变更、命令结果和剩余 ID，供本地知识库同步。
