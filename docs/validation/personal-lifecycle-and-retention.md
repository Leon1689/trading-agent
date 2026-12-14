# 个人数据范围导出与清除保护验收记录

## S235 · 个人数据范围导出与清除保护（2026-12-13）

按 12 月 9 日交接第 7 节第 2 组，复核 F45 的应用内个人资料、连接和断开、退出、数据导出与删除。个人字段管理与对话、附件、研究收藏的单条管理并列，使用原有的全局设置。本人登录、授权、类型、动作、摘要与版本均在提交时复核，五分钟后失效。单条记录的 HMAC 不写入日志，收据按随机号单次使用，与影响和审计原子提交。

列表只读取标题和版本等元数据。导出仅含选中记录，包含对话的可见消息、附件原文或编码、收藏来源。删除仅作用于明确选择的本机数据。回收站之外、运行中、关联到原生记录或其他持久引用的对话仍受保护。资料删除校验原件和关联，保留业务事件与其他副本。收藏从活动列表移除，清空标题并递增版本。原生文件、备份、外部原件、账户历史、账本、订单和审计留存，未执行安全擦除。

首轮加入登录校验时发现字段序列差异，改为固定次序摘要后重验通过。全量初次 2,244 项有一项路由夹具未列新增端口，补齐后全站 API 测试重新检查 178 条查询、60 个路径参数及 136 个请求正文。再增加损坏文件不妨碍其他记录浏览的反例。Ego 浏览器编辑合成资料、切换只读连接、下载资料、对话和附件 JSON，核对受保护文件、未入回收站的对话、收藏分页、3 次单条移除、字段清除和退出。实际重启后状态一致，三语 390 像素无横向溢出。

新增 16 项测试，464 项专项与 2,245 项全量通过，无跳过或取消。只读连接使用明确合成账户，真实券商和模型联调不作通过。F45 完成设置及本地数据生命周期验收，外部连接能力由 F56、G05 另验。设计 v196 保留 114 项原始验收、29 条追溯和 70 项 BOBBY 能力，83 VERIFIED、24 IN_PROGRESS、5 IMPLEMENTED、2 BLOCKED。剩余 31 项，含非 BOBBY 的 G05、G08。严格完成检查保持阻断。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test -name '*.test.js' | grep -E '/(personal-|broker-|watchlist|chat-|native-|files-|research-memory|session-|account-|shared-|workspace-|language|security|auth|ledger-event)') apps/api/test/api.test.js
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs scripts/check-feature-traces.test.mjs
```
