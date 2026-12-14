# 三块工作区功能查找与无障碍到达验收记录

## S228 三块工作区功能查找与无障碍到达

2026-12-13 按 U06 在原有三处主导航增加“找功能”。支持 70 项名称、编号、关键词和区域过滤，简繁英使用同一目标。主入口仍为对话 56、持仓简报 11、收件箱 3。跨区入口标明去向，定位只展开必要的上级区域，不发送问题、提交表单或切换授权。切换工作区前提醒保留草稿。无会话、未授权、未连接与业务执行结果分别呈现。

实测 1470 像素桌面键盘和 390 像素窄屏点击，每种遍历 70 项。F37、F38、F40、F41、F55、F69 在未选择会话时先引导选择，选定后各再查 6 项。152 次实际焦点均可见、无遮挡、无页面横向溢出，浏览器无障碍树的焦点名称与说明齐全。设置、搜索及查找使用键盘取消或关闭按钮后的 12 次焦点回返通过。320 像素另验四组筛选和同区草稿与授权保留。窄屏使用浏览器模拟，未在实体手机或硬件读屏环境试听。无障碍树核对不等于所有设备兼容性认证。

复核空筛选、无订单、账户列表加载、连接未就绪及重试，断网读取失败后恢复联网并手动重读。初测发现另一页退出后当前页显示未认证仍残留个人资料。修复后分别用跨页退出、禁用对端广播后的服务端 401 和 6.6 秒空闲到期复验，私人资料、账户和弹窗均收起，新会话可正常读取。当前代次失效即阻止迟到结果，退出连接中断保留未知提示。临时数据库仅含合成会话，账户读取请求由本地桩拒绝，写请求只有两次退出。没有外部访问、模型调用或订单。两次服务均已停止。

初次并发专项有两处翻译断言失败。隔离对应测试的 Vite 文件监听，保留原断言后专项 453 项及全量 2,151 项通过，新增 11 项，无跳过或取消。设计 v189 保留全部 114 项原验收、29 条追溯和 70 项参考能力。78 VERIFIED、33 IN_PROGRESS、3 IMPLEMENTED，余 36 项。非 BOBBY 余 G05、G08，BOBBY 余 34 项。入口通过不改变各业务状态，严格整体完成检查仍应拒绝。

### 复核命令

```sh
node --test --test-concurrency=4 apps/web/test/*.test.js apps/api/test/{api,chat-stream,composition,order-flow,personal-data,request-diagnostics}.test.js scripts/check-feature-traces.test.mjs
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs scripts/check-feature-traces.test.mjs
```
