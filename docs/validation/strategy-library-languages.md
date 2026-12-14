# 资料与策略版本三语验收

## S203 · 资料与策略版本三语（2026-12-12）

资料库及入口、会话策略卡、策略修订、13个事件/技术模板和仿真/实际记录导入接入简体、繁体与English。字典增226条至2853条。上传格式/大小/UTF-8及规则与修订的本地校验使用受信任的UiInputError，动态字段名仅作为参数插入；服务端原始错误、用户名称/正文/ID、金额、代码、时区、枚举和历史记录保持原义。记录保存提示保留消息键，切换语言会更新提示而不重做导入。修订差异中的缺项占位可翻译，实际字符串“未填写”仍按原JSON值展示。

实际独立Pi/Hono/React使用明确合成输入完成5次策略任务：100.01预算预览与保存v1、200.01修订预览、改稿300.01后重新预览并显式保存v2。v1原存储记录逐字段不变，v2仍未运行；历史版本不能直接编辑，最新版本回读300.01。会话列表刷新显示当前v2和本会话原关联v1，没有猜测修订的会话来源。未接受参数时客户端拒绝；三语切换保持表单、选择、接受状态和差异预览，改参数禁用旧预览保存。

合成Markdown原文在资料库导入、展示及下载后字节/hash相同，文字中的<script>不执行；切换语言保留待上传文件与未发送问题。13模板三语渲染保留同一参数控件/提议，实际突破模板草稿在三语保留330.03、NONE、0及WEEKLY/周五，未提交该草稿。实际仿真记录预览在两语保留原JSON与出处，保存仅产生1条研究记录；重复导入去重，保存/去重提示随语言变化。修改JSON清除预览。390px无横向溢出，截图已查看；退出清除私人界面，服务已关闭。全部过程模型和供应商请求均0，无订单/审批/监控/账本变更；导入成交仅是研究记录，不是已核验券商成交。

5项新增行为测试，129专项/1887全量通过（0失败/跳过，含隔离安装包编译）。初次回归发现版本按钮与ID的空格丢失，已修复且既有用例通过。初始浏览器夹具缺供应商capabilities()，连接页返回OPERATION_FAILED而未运行任务；改为生产createProviders、空env及拒绝外网的传输后重新启动验收，保留夹具纠正记录，不当作产品缺陷或成功证据。

原114验收/29追溯/70BOBBY与状态保持：66 VERIFIED、45 IN_PROGRESS、3 IMPLEMENTED，即48项未完整。F43仍需后续跟踪/监控/榜单/持仓等界面与真实模型偏好验收；本批不扩大外部数据和执行结论。

专项：node --test --test-concurrency=4 apps/web/test/language*.test.js apps/web/test/render.test.js apps/web/test/conversation-strategies.test.js apps/web/test/strategy-revision.test.js apps/web/test/strategy-schedule.test.js apps/web/test/library-input.test.js packages/trading/test/conversation-strategies.test.js packages/trading/test/strategy-revision.test.js packages/trading/test/strategy-records.test.js packages/trading/test/trading-library.test.js，129通过。build:web后执行既有11组node --test --test-concurrency=4，1887通过；未并行专项。
