# 策略固定记录的期间切换与逐笔核对验收记录

## S236 · 策略固定记录的期间切换与逐笔核对（2026-12-13）

按交接第 7 节第 5 组复核 F61。回测、仿真、本人实际记录分别选择历史，按可见范围和快照分页。在同一版本和同一记录内切换完整、近 30 天、90 天和本地首版创建以来。创建日按 UTC 收盘定界，仅在有当日及更晚估值时显示，不跨版本拼合。逐笔材料可选，校验账户、版本、股票、ETF、期权合约、有效期、乘数、收支、费用和外部资金流。旧材料继续保留缺项提示。

从本机独立模拟账户读取全部成交，经本人提供收盘价和归属确认后重建独立记录。保存要求重新核对成交、估值、摘要、授权和唯一归属，记录及审计同时落盘。合成实际分类记录全段 4 笔交易、费用 0.35 USD，创建日收盘后 2 笔、0.20 USD。三语浏览器核对分区、分页、旧格式、拒绝相差一分的材料、重启、撤权和 390 像素显示。另用隔离库控制第一版日期，核对创建以来的现金、持仓、收益与回撤。两笔本地模拟成交由夹具在浏览器前生成，未触发真实模型、外部账户、下单或审批。

回归发现回测记录缺少投影，修复后复验。应用层类型引用改为使用契约返回值，保持原有依赖约束。新增 14 项测试，457 项专项、2,259 项全量通过，无取消或跳过。设计 v197 保留 114 项验收、29 条追溯和 70 项 BOBBY 能力。83 VERIFIED、23 IN_PROGRESS、6 IMPLEMENTED、2 BLOCKED，剩余 31 项，含非 BOBBY 的 G05、G08。F61 处于 IMPLEMENTED，尚无独立券商历史、真实账户归属和外部完整性验收。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test -name '*.test.js' | grep -E '/(api\.test|strategy-|backtest|local-paper|paper|execution-|arena-|shared-|broker-|language|account-|task-runtime|research-)')
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs scripts/check-feature-traces.test.mjs
```
