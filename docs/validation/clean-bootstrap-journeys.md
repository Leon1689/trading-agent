# 干净安装与关键流程验收验收记录

## S229 干净安装与关键流程验收

2026-12-13 按 G05、G08 核查工程复现性和行为。最初候选从上一版的 1,540 个发布文件建立，进入时无 node_modules、前端产物或个人配置。macOS、Node 26.11.1 和 npm 11.20.0，按 package-lock.json 使用 npm ci --ignore-scripts 离线安装 233 个包。通过三份离线示例发现两处真实退化。对账命令多传 requestId，被严格账本契约拒绝。研究计划保存缺少单独的 researchWrite。仅修正示例，保留业务校验。测试直接执行三个进程并核对 1 股差异未过账、缺少参数及零订单。公开配置核对覆盖模板和拒绝反例，没有读取用户配置。打包产生预设、账本和交易三份包。

新增 npm run check:startup 接入构建后的 CI。这个本地命令在临时目录启动 CLI 与真实 Hono，检查页面、脚本、样式、清单和离线资源，未认证读取、缺少令牌、未知字段、过期修改、注销后拒绝和不覆盖已有配置。写入一条合成持仓与会话，以旧目录布局执行双库迁移，验证备份、恢复至新目录和覆盖拒绝，比较数据库内容、主键及版本摘要，再用新会话读回偏好、聊天和账本金额。迁移输入是临时生成的旧布局，未触及用户数据库。验证还覆盖领域公式、任务权限、依赖反例、持久事件恢复、旧订单预览失效、未知结果只查不重发及本机网关的人工确认约束。

用干净副本执行 npm start，共五次启动及正常退出。浏览器在对话创建记录和本地估值，撤销后旧结果消失、再查拒绝，重新授权才恢复。持仓显示未配置，IBKR、RockFlow、moomoo、Webull 全为 BLOCKED。收件箱为空。个人字段导出与清除只预览，范围变化令旧预览失效。重启读回合成资料、会话、语言与时区。未开启模型时显示 PI_UNCONFIGURED 和本地任务提示。缺参只请求补充，补齐后保存一个未运行策略，五种权限组合仅两项研究权限均有时可保存。没有交易记录。

修复搜索残留。带私人范围的请求返回前撤权会使旧摘要重新出现，改词也能复现。现在取消旧请求并按范围、查询及页码隔离更新，关闭后丢弃，跳转只传类型和编号。桌面与 390 像素窄屏各做撤权、改词和关闭后重开，两轮 12 个延迟场景均未回填。再次授权能查回。输入关键词后一次 Esc 可关闭查找。初测弹窗按下鼠标时说明提前消失，复选框位置改变，已改为关闭时清除并复测两端首击。移动视口由桌面浏览器模拟。

新增 10 项常规测试，另有需构建后执行的独立启动测试。专项 779 项与全量 2,161 项通过，无跳过或取消。设计 v190 保留原始 114 项验收、29 条追溯和 70 项参考能力。78 VERIFIED、31 IN_PROGRESS、3 IMPLEMENTED、2 BLOCKED，剩余 36 项。G05 的真实模型、获许可的行情及逐家券商外部联调缺少独立配置和授权，IBKR PAPER 全路径还须本人实际确认。G08 依赖其余必选项并要求严格完成检查为 0，本次仍为 1。两项保留阻塞，34 个尚待验收的 F 状态不因本地回归而通过。没有外部服务调用、真实订单或收益验证。

### 复核命令

```sh
node --test --test-concurrency=4 scripts/clean-start.smoke.mjs scripts/check-architecture.test.mjs scripts/check-runtime-boundaries.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs scripts/check-agent-design.test.mjs scripts/check-feature-traces.test.mjs apps/trading-agent/test/*.test.js apps/api/test/*.test.js packages/ledger/test/*.test.js packages/trading/test/{account-selection,application-config-loader,deployment-config,compatibility-composition,data-archive,domain-isolation,execution-budget,fixed-reconciliation,cash-reconciliation,reconciliation-monitor,task-registry,task-runtime-boundary,trade-flow,pi-runtime,pi-session-runtime}.test.js apps/web/test/{client,feature-finder,stream,turn-projection,workspace-query}.test.js
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs scripts/check-feature-traces.test.mjs
```
