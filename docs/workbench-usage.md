# Workbench guide

## IBKR on a Mac

[Build and use the desktop launcher](validation/ibkr-desktop.md) with Node 26 and an authenticated local IBKR Client Portal Gateway in Paper mode. Open the login guide to locate an existing start script. The app never enters credentials. Use the first tab for a temporary read-only desk. The middle tab checks one original order in local history. The right tab requests PAPER permissions for this session. Optional USD conversions and price changes start off.

For a stock limit draft, select the PAPER account, grant draft and status access, then open **Chat → Research and trading tasks → Draft order**. Under the single-leg form, choose **Fill stock terms from a sentence**. A synthetic example is `Buy to open 1 share of TEST, limit USD 10.25, DAY`. Filling clears any old contract ID. Select the contract and review the preview separately. Submission, each warning, price changes and cancellations each require the owner's review in the inbox. Do not send a duplicate when an acknowledgement is missing.

## Reading the new checks

In Positions select the corresponding PAPER account. In Chat, open a saved conditional or combination study to request contract rules for each leg, or open a [reconciled simulation](strategy-records.md) to compare recent saved executions. The latter reads only local snapshots. Switching accounts clears previous approval cards. A change of price or cancellation always requires its own review. See [v235 verification](validation/remaining-verification.md).

## Local and mobile entry points

Run `npm run hub -- --check` and `npm run hub` after installing locked dependencies. Start with a local journal or opt into a separate research profile using [the Hub guide](local-hub.md). On a phone, use the microphone once to enter the final transcript directly in your question. Choose the bell to pair an alert. A [private connection](private-mobile.md) is required to send a question to your own model or see position costs. Order confirmations remain on the desktop.

## Conversational research

After the local macOS Keychain setup, `npm run deepseek -- --keychain --open` opens the research profile in Chrome. Ask for a filing or disclosure and follow up in the same conversation. Inspect the sources below each answer. The separate PAPER launcher requires an authenticated simulator. Use Positions to review a stock basis and the account before recording new option receipts. See [DeepSeek and local costs](deepseek-workbench.md) for the full setup, scope and examples.

## Local setup

Use Node.js 26 on macOS. Run `npm ci --ignore-scripts`, initialize a data directory, then start the application:

```sh
node apps/trading-agent/cli.js init --home "$HOME/.local/share/trading-agent"
npm start -- --home "$HOME/.local/share/trading-agent" --port 3100
```

The server prints a local authentication link. Configuration is loaded from that data directory's `config.json`; restart after changing it. Initialization will not overwrite an existing file.

## Calculations and ledger

The options page accepts explicit pricing and risk inputs without a model. Review units, contract multipliers, date conventions, and missing data before using a result.

The ledger page stores holdings, confirmed premiums, and assignment events. Revisions prevent stale changes from overwriting newer state. Proposed model changes require review; a broker snapshot is not imported as confirmed strategy history automatically.

## Conversations

Configure the model provider, model ID, and credential environment-variable name. Grant only the scopes needed for the question. File/Shell permissions, imported files, resources, account data, and trade preparation are separate choices.

Private data already in a conversation remains in its history. To continue, restore its required scopes or create a new empty conversation. Editing a message creates a branch.

## Orders

Local paper orders and IBKR paper orders are distinct. For IBKR, enable the independent execution configuration, log into the paper Gateway, select the configured account, and follow the [conversation workflow](conversational-trading.md).

A complete request specifies the account, instrument, direction, position effect, quantity, limit, currency, duration, and trading session. Options also require expiry, right, strike, multiplier, and the verified contract ID. Incomplete requests stay as drafts.

Review the confirmation card and broker warnings before clicking the final button. Submitted is not Filled. Query the broker status before interpreting a receipt as a fill. If a network result is unknown, do not create a duplicate order.

## Terminal entry

```sh
npm run native -- --home "$HOME/.local/share/trading-agent" --scopes compute,resources --
npm run native -- --home "$HOME/.local/share/trading-agent" --scopes compute,resources -- --mode rpc
```

Add localRead/localWrite/shell only when needed. Native file paths and network destinations are controlled by configuration. See [native capabilities](runtime-capabilities.md).

## Data and compatibility

Keep runtime data outside the source checkout and back it up before migration. The default standalone application does not use Harness. The legacy packages remain available for existing installations; see [migration](upgrade-3.0.md).

## 成交与持仓对账、自动查单（3.4）

在“市场研究”保存券商只读快照，然后进入“成交与持仓对账”，读取快照/账本、填写人工核对的股票 conid、确认账户归属并生成报告。报告可下载、复核，不自动入账。订单卡的“启用自动查单”仅适用于已提交的 IBKR 模拟订单；每笔独立启停。程序关闭时停止查询。完整步骤、缺失覆盖和错误恢复见 [对账与订单跟踪](reconciliation-and-monitoring.md)。

## Personal assistant integration (3.5)

See [personal assistant design](personal-assistant.md) for the complete module graph, data structures, operation scopes, workflow and remaining gaps. The additions reuse the existing runtime, ledger and human-confirmed IBKR paper gateway.


## 仿真与实际策略记录

对话区打开策略研究榜单，再展开“导入仿真或实际记录”。粘贴绑定现有固定策略版本的记录JSON，先预览再确认；分类切换后刷新查看详情。实际记录另需“券商只读”范围，导入不会连接券商。未知现金流不显示未经调整的收益，止日持仓缺失不借用旧值。详见[记录格式](strategy-records.md)。
