# 在自己的电脑上运行 trading agent

## Mac 独立 IBKR 入口（v246）

只用电脑时，可按 [IBKR 电脑端指南](validation/ibkr-desktop.md)构建 `trading agent IBKR.app`。窗口分别提供临时只读工作台、单次复查和保留本机记录的模拟订单工作台。无需配置模型、手机或远程连接。模拟订单的改价及美元换汇需另选，进入工作台后每笔仍由本人审批。

Hub 的 `paper-orders` 也可由本人显式使用 `--authorize-selected-paper` 和 `--allow-price-change`，不与 `--mobile` 并用。其他配置不会自动获得改价权限。打开本机服务不等于提交订单。

Hub 是本机启动入口。每位使用者从 GitHub 获取同一份代码，自己保管账本、模型密钥和券商登录。公开仓库提供程序，没有共享的交易账户或托管模型。

## 第一次打开

准备 Git 和 Node.js 26，建议使用仓库 `.nvmrc` 固定的 26.11.1。在自己的终端运行以下命令。

```sh
git clone https://github.com/Leon1689/trading-agent.git
cd trading-agent
npm ci --ignore-scripts
npm run hub -- --check
npm run hub
```

如果电脑上已有仓库，从该目录运行安装和检查即可。最后一行构建网页，启动只监听本机的服务。用当前电脑上的浏览器打开终端给出的临时链接。链接只给本人使用，勿上传、转发或截图。按 Control+C 停止。下次在同一目录运行 `npm run hub` 即可，书签中的旧登录链接不能代替重新启动。

| 想做的事 | 命令 | 需要准备 |
| --- | --- | --- |
| 检查运行环境 | `npm run hub -- --check` | 不连接模型或券商 |
| 选择工作台 | `npm run hub -- --menu` | 在交互式终端选择本地、研究或只读 PAPER |
| 本地账本 | `npm run hub` | 无需 API Key，可录入持股和期权收支并看每股成本 |
| 对话研究 | `npm run hub -- research` | 本人的 `DEEPSEEK_API_KEY` 环境变量，发送问题会产生模型用量 |
| macOS 已配置钥匙串 | `npm run hub -- research --keychain --open` | 当前用户的钥匙串条目。请在本机配置，勿写入仓库 |
| 查看模拟账户 | `npm run hub -- paper-read --port 5001` | 自己的 IBKR Gateway 已登录 PAPER，证书可由本机正常验证 |

macOS 和 Linux 可选 `--open` 在本机打开浏览器。未配置模型时，选择本地模式。未登录券商时，单独的研究模式仍能运行。独立的 PAPER 执行入口有额外授权，参见 [模拟订单工作台](validation/ibkr-paper-orders.md)。模型和手机都没有提交或确认订单的权限。端口号标识本机上的服务，5001 在这里指 IBKR Gateway。Hub 的主工作台使用独立的临时端口。

## 数据和迁移

本地工作台使用当前系统用户目录下的 `.trading-agent-local`，独立研究使用 `.trading-agent-research`，两者不会自动共享账本。PAPER 账户使用本人的专属数据。不同人应使用独立的系统账户，并在各自的用户目录运行。请先备份重要记录，勿用别人的主目录、登录链接或钥匙串。更新程序后重新安装锁定依赖和检查环境。遇到本地目录权限错误时先核对归属和备份，保留旧数据。

## 可选的手机访问

[公开手机版](https://leon1689.github.io/trading-agent/) 只分发静态程序。输入问题后，可以点复制或通过右上角菜单朗读。手机通知可单独配对。此页无私人账本、模型和券商通道。

### 已安装 Tailscale 时

在 Mac 或 Linux 上用个人账号登录并确认私人域名和 HTTPS 后，可让本地或研究工作台读取本机身份。使用 HTTPS 前请核对[设备域名的公开记录](https://tailscale.com/docs/how-to/set-up-https-certificates)。在个人的 Tailscale 内使用 Serve，仅转发手机端口。保留你已有的其它服务。

```sh
npm run hub -- local --tailscale --check
npm run hub -- local --tailscale --open
```

使用已配置的 DeepSeek 时，研究工作台可用 `npm run hub -- research --keychain --tailscale --open`。只在自己的电脑上配置密钥。检查命令仅核对本机状态和格式，不会安装、登录、申请证书、启动 Serve 或授权任何手机。实际访问还需本人确认 Serve 配置、在手机登录同一私人网络并逐次配对。收件箱「手机与电脑配对」可按需显示私人入口二维码。只分享给本人的手机。

### 手动指定手机入口

如果要从移动网络访问自己的对话和持股成本，请按 [私人手机方案](private-mobile.md) 配置。手机入口默认关闭。仅在本人完成 Tailscale 安装和 HTTPS 配置后，在自己的电脑指定本机私人域名、Tailscale 登录名和回环端口。以下为格式示例，示例值不能直接登录。

```sh
export TRADING_MOBILE_ORIGIN='https://my-desktop.example.ts.net'
export TRADING_MOBILE_USER='owner@example.com'
export TRADING_MOBILE_PORT=4119
npm run hub -- research --mobile --check
npm run hub -- research --mobile
```

本人使用 macOS 钥匙串时可加 `--keychain`。仅查看本地账本可运行 `npm run hub -- local --mobile`。检查命令只校验环境与配置格式。Tailscale Serve 只指向手机专用的 `http://127.0.0.1:4119`。保持主工作台、登录链接、密钥和 Gateway 仅本机可用。不能把 Gateway 或图片中看到的临时端口当作手机端口。

从私人地址申请连接，在电脑收件箱核对手机显示的 8 位数字。分开选择研究与成本权限、可提问次数及 1、4 或 8 小时有效期。撤销、账户变化、退出或重启后要重新配对。停用远程访问时同时在 Tailscale 中移除专用转发，避免该端口后续复用。手机调试与通知演练见 [验收记录](validation/mobile-hub.md)。
