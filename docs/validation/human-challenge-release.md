# 对话拟单与冻结确认撤回验收记录

## S240 · 对话拟单与冻结确认撤回（2026-12-13）

F32 沿用十个模型任务中唯一的订单预览任务。受限对话可写入未提交草稿和预览，临时确认编号、令牌及其摘要不得进入对话工具、回放或业务事件。退出确认与撤单、拒绝券商警告、真正提交分开。退出和确认单次竞争同一会话凭据，先作废浏览器编号，再核对订单修订、账户选择和令牌摘要。应用只清除对应的待核对记录，保留原单状态、期限、部分成交、义务和警告。更新与专属事件同事务。故障注入让审计写入失败，持久化变更一起回滚，浏览器仍无法确认。并发、错会话、改价、过期、伪造身份、后台和模型边界有独立回归。

第一次验收逐张复核发现，刷新时界面短暂回到版本 4。等待作废并隐藏旧数据后，再用 1.2 秒的延迟复测，发现快速切走再返回能读到版本 7。增加同一客户端跨页面的在途请求等待，另一个会话不受影响。保留首次及延迟复现。最终 390 像素合成对话实际调用一次 draft_order，预览仅一次。打开与退出、刷新、快速返回的版本依次为 2 至 8，等待时卡片数为 0，刷新不可重复。重启后重新打开和退出至版本 10。四条确认退出事件，无批准、提交、撤单或外部调用。临时服务均关闭。突发断网或关闭浏览器不保证清理请求送达，仍受会话、一次性编号、过期和版本独立约束。

隔离替身只模拟对话请求与网关预览。没有真实模型理解质量、券商 PAPER 提交与账户对账的完整证据，F32 保留 IMPLEMENTED。799 项专项与 2,312 项全量通过，新增 13 项，无跳过或取消。设计 v201 保留 114 项验收、29 条追溯与 70 项参考能力。84 VERIFIED、19 IN_PROGRESS、9 IMPLEMENTED、2 BLOCKED，剩余 30 项，非 BOBBY 为 G05、G08。LIVE 继续关闭。

### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test -name '*.test.js' | grep -E '/(chat-|challenge-|trading-tasks|trade-flow|task-|conditional-|integration-capabilities|broker-|human-|allocation-|account-activity|api\.test|strategy-|daily-|research-follow|research-allocation|language-|execution-|order-|orders\.|account-risk|schedule|rebalance|wheel-|task-runtime|portfolio-)')
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs scripts/check-feature-traces.test.mjs
```
