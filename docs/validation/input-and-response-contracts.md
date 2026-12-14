# 输入校验与响应契约全路径复核验收记录

## S226 输入校验与响应契约全路径复核

2026-12-13 依原验收条件通过 E03 和 E06。具体契约、兼容例外与测试入口见代码库 `docs/boundary-contracts.md`。完整接口清单与各路由的响应类型存于本批 `response-inventory.json`。

### 输入和数据边界

对请求、工具、模型结构化输出、配置、附件、供应商和持久记录逐类复核。拒绝重复及转义同名键、非法 UTF-8、非有限数和超深 JSON。只读供应商按 15 种操作检查输入，再复核来源行与返回投影中的标识、单位、时点和账户归属。可选来源缺失仍为未知。业务入口拒绝未知字段，原始供应商列、原生 SDK 扩展和历史主账的附加元数据按兼容协议保留，不能授予权限。模型文本不能确认或提交。

账本直接保存与草案按动作分离，批准前复核旧草案。新表单使用美元，v2 归档使用整数分，拒绝混入另一种表示。股数精确到六位小数。数据库正文中重复的编号、版本和更新时间必须与索引一致。恢复历史对账时保留同值元信息，发现不同值立即报错。修正测试数据中混入直接保存的草案专用字段，保留原断言，补测拒绝和无写入。

### 响应与恢复

Hono 全部可选端口装配后共有 172 条私有路由，逐项与类型表核对。未知查询 172 次、路径编码分隔符 60 次、写入未知字段 130 次合计 362 次均在触发业务前返回 400 并保留追踪号。另测所有契约的非法根值、错误时点、归属与分页。对话历史用时间与编号共同分页，事件按持久序号递增。浏览器读取 30 秒、写入 120 秒，事件按有效帧刷新等待。写超时或中断提示结果待核，禁止自动重发。

隔离 React、Hono 与 SQLite 中，浏览器提交一次合成消息，运行器调用一次拟单。第 8 个事件后实际断开连接，GET 从 8 继续至 11。重启后撤销读取范围时不可见，显式重新授权后恢复 11 个事件，始终只有 1 份缺参草案、版本 1、订单请求 0。桌面及 390 像素视口复验，提示支持三语，本地服务已停止。使用合成运行器和桌面窄视口，没有真实模型、行情或券商操作。G05 外部联调仍待。

### 复核结果

新增 35 项测试，最终同版专项 969 项与全量 2,131 项全部通过，无跳过或取消。保留 114 项原验收、29 条追溯和 70 项 BOBBY。设计 v187 共 76 VERIFIED、35 IN_PROGRESS、3 IMPLEMENTED，尚余 38 项，其中非 BOBBY 4 项为 U06、G04、G05、G08，其余 34 项为 F。严格整体完成检查应继续拒绝。

### 复核命令

```sh
node --test --test-concurrency=4 apps/api/test/*.test.js apps/web/test/{client,stream,turn-projection,language,render}.test.js packages/ledger/test/*.test.js apps/trading-agent/test/*.test.js $(find packages/trading/test -maxdepth 1 -name '*.test.js' | grep -E '(event|config|transport|provider|adapt|broker|moomoo|webull|task|ledger|compatibility|chat|portfolio|account|image|session-file|model|tool|storage|order|market|file|archive|setting|runtime|reconciliation)' | sort)
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs
```
