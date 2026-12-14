# 原生运行时权限隔离与审批边界验收记录

## S224 原生运行时权限隔离与审批边界

2026-12-13 按 T06、G02 原验收要求复核。支持范围为应用控制的 macOS 进程沙箱、Web SDK、模型工具、兼容传输和既有 IBKR PAPER 授权流程。外部服务真实配置与 G05 分开记录。

### T06 防止确认旁路

官方 Pi 1.6.0 CLI、RPC、用户扩展、stdio 与 Streamable HTTP MCP、codemode 保留可用。原生子进程只投递经批准的环境变量。模型密钥名与提供方密钥名发生重叠，或命中审批、会话与启动环境等保留名时拒绝启动。工作区与资源根、数据根和受保护路径分开核对。配置写入通过独占临时文件和替换完成，拒绝符号链接、多链接与非普通设置文件。Web SDK 读取显式资源目录前另行检查。

实际沙箱 RPC 扩展分别只给 localRead、localWrite 或 shell，验证工作区可读写范围，以及对父进程业务数据、合成凭据和额外保护目录的拒绝。Shell 子进程还需部署与配置开关。文件、Shell、受限网络、授权模型端点、MCP 正向及未授权和重定向反例均执行。服务实际绑定的回环端口按用户保留，第二进程能识别。HTTP 与 CONNECT 在每次连接时重新核对。预先授权的合成目标端口被保留后上游请求数不增长，释放后恢复。项目支持的券商网关和 API 目标独立拦截，未访问真实券商。

### G02 独立授权

研究写入默认关闭。模型在保存报告、创建策略版本或归档回测时，须同时拥有 researchWrite、原读取权限并显式提交保存参数。12 项原授权全部勾选仍不能保存。十个交易任务未增加确认工具。122 项历史操作继续存在，旧报告、组合、收藏、计划与账本提议的模型调用同样核对写入，本地模拟订单预览另需 trade。已保存内容沿用原有私人数据权限，撤销保存不要求回看时重新授权写入。原始排队记录与授权范围保留。独立覆盖默认只读、DU 白名单、订单草案、并发确认、版本失效及券商警告逐次人工确认。未开启 LIVE。

### 验收与限制

两次独立 Hono 与 React 浏览器会话使用同一本地 SQLite 合成数据。原始默认三项权限。仅开私人研究可以预览，记录数为 0。开研究写入后保留表单和预览，保存一个待补资料的未运行策略版本。撤销写入可回看，撤销私人读取清空研究结果。重启后无需写入授权即可查看同一版本。390 像素视口无横向溢出。模型、外部行情、券商订单请求及订单记录均为 0。

本次新增 25 项回归，专项 718 项、完整 2,071 项通过，无取消或跳过。日志保留修复前用例与最终复测，最终以 focused-tests.log 和 full-tests.log 为准。未调用真实模型、券商、实盘或外部 MCP 服务。远程服务若另持交易凭据须独立评估，应用无法保证其自身只读。macOS 以外没有本次进程验收结论。异常退出遗留的监听保留记录继续阻止该端口。真实外部环境验收保留在 G05。

设计 v185 共 114 项，73 VERIFIED、38 IN_PROGRESS、3 IMPLEMENTED。尚余 41 项，其中非 BOBBY 7 项，BOBBY 34 项。29 条需求追溯与 70 项原始能力保留。未提交或推送。

### 复核命令

```sh
node --test --test-concurrency=4 packages/trading/test/{native-*,pi-*,computer-*,trade-flow,execution-*,deployment-config,trading-library,trading-tasks,task-*,chat-jobs-boundary,client,strategy-*,research-allocation,research-follow*,conversation-strategies}.test.js apps/api/test/{bootstrap,composition,order-flow,conversation-strategies,strategy-controls}.test.js apps/web/test/{strategy-*,language*,chat-*,conversation-strategies}.test.js packages/trading/test/{compatibility-*,legacy-*,ledger-origin,personal-assistant,watchlist-boundary,investment-boundary,service}.test.js
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs
```
