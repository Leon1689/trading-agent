# W08 验收记录

## S222 滚仓双腿独立记账与W08验收

2026-12-12 复核 W08 的原验收条件。收件箱按两条订单分别跟踪，持仓简报按两份人工核实的实际成交分别预览、记录。快照现金核算只读取固定来源。新集成测试 apps/api/test/wheel-roll-ledger-flow.test.js 将两条路径串联，覆盖先买回和先开仓两种顺序，以及单腿、两腿部分成交、剩余量取消、成本变更后重核、过期版本拒绝与重启恢复。每种顺序核对来源事件、剩余持仓与账本净额，区分限价预计金额与已记录成交。

独立合成账户 DU1 的 TEST 旧仓有 3 张 CC。买回 1 张支出 40 美元，费用 1 美元。另一腿卖出 1 张收入 123 美元，费用 2 美元。实际记录合计费用 3 美元，净收入 80 美元。个人累计 P 从 697 到 656 再到 777 美元，Q 为 300 股，N 为 15,000 美元，C 为每股 47.41 美元。先卖出场景收入 20 美元，费用与买回不变，净支出 23 美元。两次浏览器会话使用同一独立目录，重启后账本、事件、关联和固定快照一致，旧腿剩余 2 张，新增 1 张，两个来源各投影一次。390 像素下页面无横向溢出，双腿表可用键盘横向浏览。

第一轮夹具遗漏快照的持仓字段，重启读取被拒绝。补齐合成持仓和现金数组后，从持仓入口重新验证，并在两种顺序的 HTTP 测试中保留重启读取断言。未放宽产品校验。48 项专项和 2,011 项全量均通过，零失败、零跳过。W08 通过原条件验收。矩阵为 69 项 VERIFIED、42 项 IN_PROGRESS、3 项 IMPLEMENTED。45 项未完整，其中非 BOBBY 11 项。

未调用外部模型或券商，未审批、发单或自动写账。结算真实性、账户全部占用与固定快照完整对账仍按 W03、W04、W07、G05 各自验收。

### 复核命令

```sh
node --test --test-concurrency=4 packages/trading/test/wheel-roll.test.js packages/trading/test/wheel-roll-cash.test.js packages/ledger/test/option-open.test.js packages/ledger/test/option-close.test.js apps/api/test/wheel-roll.test.js apps/api/test/wheel-roll-ledger-flow.test.js apps/api/test/ledger-option-open.test.js apps/api/test/ledger-option-close.test.js apps/web/test/wheel-roll*.test.js apps/web/test/ledger-option-*.test.js
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs
```
