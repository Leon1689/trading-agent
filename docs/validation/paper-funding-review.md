# 跟踪资金调整与券商现金核对验收记录

## S258 · 跟踪资金调整与券商现金核对（2026-12-13）

优先补验 G05，联查 F35 与 F66。本人在收件箱选中 DU 模拟账户后，可单独允许查看本地计划、历史和只读账户依据，或明确刷新并保存账户快照。参考 [IBKR 账户账项接口](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/portfolio/portfolio-ledger) 区分现金和已结算现金。另按计划约束核对可用资金、总持仓、净值、费用、预留、未完成订单和义务，不把购买力、未来卖出收入或假定汇兑收入计作当前现金。合成输入明确标记。正式接入需独立只读许可、同网关和当前选中 PAPER 账户证据。调整只改变本地个人计划，不产生划款、换汇、策略收益或交易授权。

### 账户选择与逐次确认

- 个人资金状态依次支持首次跟踪、调额、复核、暂停与恢复。使用整数美分按固定策略版本和权重分配，余分单列。账户变动只和最近可比来源核对，可能包含资金进出。确认卡展示计划与账户依据、费用、净值阈值、策略金额和目标权重。改动已有计划金额会在一次事务内暂停计划，解绑旧快照、清单和排期，保留历史。需重新提供快照和单独恢复计划。
- 最长 120 秒的一次性确认卡仅用于同一人类会话、同一选择版本及权限。提交前重新计算并比对原内容、策略、计划、账户证据、本地订单和跟踪版本。跟踪暂停仅阻止关联计划的新提交。券商警告、替代来源、每笔资金复核和逐笔交易确认各自保留。只有个人界面有确认入口。服务不持有交易或划转端口。
- 持久化每次读取的修订号和状态，读取失败、取消、迟到或中断均拒用旧依据。保存带前序摘要的记录和独立版本头，返回并核对最近 30 条。记录摘要用于检出不一致，未提供外部防篡改证明。

### 实测与限制

三次隔离启动、两次重启共 57 个 390 像素页面状态，含简体、繁体和英文。39 次资金接口请求有 38 次响应和 1 次中途取消。11 次尝试读取合成快照，保存 9 次，失败 1 次，取消 1 次。生成 10 张确认卡，确认 7 次、放弃 3 次。可用资金从 7,000.00 到 6,800.25 美元显示 −199.75 美元，跟踪金额另从 1,000.00 改为 999.99 美元，两策略各 499.99，余 0.01。更新快照并恢复计划后，原来暂停的跟踪仍需本人另行确认。浏览器未接触外部模型、券商和实际凭据，订单、划转、账本变动均为零。IBKR 形状输入和警告回包仅在隔离测试中演练。

首次专项发现新增路由未进入全路由测试、标签翻译位置和 PAPER 标识大小写不合规范，修正后按原标准重测。另补强时间倒退和失效提示。新增 26 项，专项 1,725 项、全量 2,652 项通过。设计 v219 保留 114 项验收、29 条追溯和 70 项功能对照。98 VERIFIED、12 IMPLEMENTED、2 IN_PROGRESS、2 BLOCKED，剩余 16 项，非 BOBBY 为 G05、G08。真实部署、授权订阅、真实 IBKR PAPER 与其他券商未验收。F35 仍需原地改单与换汇契约，LIVE 拒绝。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(funding-|paper-|execution-|allocation-|wheel-|ibkr-|trade-|collateral-|us-option|taifex|option|public-options|historical-options|alpaca-|desktop-|notification|personal-workspace|bootstrap\.|server-maintenance\.|compatibility-|http-|api-|public-alert|alert-|market-alert|daily-market|public-event|opportunit|watchlist-input\.|render\.|provider|trading-library\.|strategy-|composition\.|research-allocation|library-monitoring|conversation-|personal-workspace|workspace-|account-selection|scope-|chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
