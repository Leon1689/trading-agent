# 账本归属边界验收

## 账本归属身份与响应边界（S181，2026-12-11）

v142继续E03/E06。持久归属记录同时核对查询symbol、正文symbol与存储id，账户归属列表、绑定、解绑、任务账本投影、实际交割和滚动关联共用身份契约。错配拒绝继续，不按另一标的投影，不覆盖或自动修复源记录；任务读取保留既有RECORD_IDENTITY错误码。历史缺少symbol/status仍按原查询键与BOUND默认读取，未知历史元数据原样保留在存储，不进入公开响应。此兼容读取不宣称所有历史未知字段都严格拒绝，显式后续写入仍遵循原写入语义。

新增严格的列表、结果和行DTO，由应用层、Hono和React共用。检查明确账户/币种、整数版本、精确十进制、非负股数、已知持仓的必要值、唯一标的/白名单、归属状态与账本版本一致性及未知响应字段。应用保存的结果校验位于事务内，异常回滚；HTTP响应异常使用固定INVALID_RESPONSE/502，不把服务端错误算作用户输入，也不回显schema细节。BINDING_INVALID提供保留原记录的固定说明。没有新增模型工具、订单或读取权限。

归属刷新先清除旧记录和表单，取消前次读取；卸载/取消后的成功和失败均不更新页面。52专项/1774全量（6新增）通过，覆盖查询键错配、原记录保持、历史默认/元数据、重复行/异常数值/账户命名空间、滚动身份、实际Hono三条路线及响应状态/版本矛盾。第一轮新增HTTP夹具缺必填端点导致2失败，补齐测试配置；首轮全量1773通过/1失败为任务身份错误码被提前schema拒绝改变，修复校验顺序后全量1774通过。失败日志保留，未修改原验收或放宽校验。640 TS分层、类型、格式、构建等按实际日志核对。

独立合成Hono/React应用由UI关联TEST→DU1/USD一次。测试宿主仅在该临时数据库注入正文symbol=OTHER，刷新显示BINDING_INVALID，旧金额/记录/表单全部移除，私有元数据不回显；数据库错配正文未被应用修复。随后测试宿主恢复精确原正文，刷新恢复1条记录和4个未勾确认。浏览器测试将较早的真实500响应延后交还fetch调用，较新的成功结果显示后释放，旧失败未覆盖新结果；测试结束恢复原fetch。该注入属于明确合成负例，不是产品修复数据功能。

390px文档宽390，截图已检视。隐藏金额仍保留账户/币种归属表单（2个form、1个currency输入），不宣称整个归属DOM被移除；退出后私人标的与表单清除。账本保持rev2/N11000/P500/Q200、全部源事件逐项不变，绑定版本仅正常UI创建的1，0订单/真实券商/真实模型请求，服务已停止。

E03/E06保持IN_PROGRESS：其他泛型响应、全边界语义/超时与外部协议验收继续；历史扩展字段的无损兼容与新DTO严格性分别陈述。114原验收、29追溯、70BOBBY及65 VERIFIED /46 IN_PROGRESS /3 IMPLEMENTED保持，49未完整。F43服务端固定说明与其他详情的三语工作仍待，不能把本次修复当整体完成。

命令：node --test packages/trading/test/ledger-bindings.test.js packages/trading/test/wheel-roll.test.js packages/trading/test/task-runtime-boundary.test.js apps/api/test/ledger-delivery.test.js apps/api/test/wheel-roll.test.js apps/api/test/typed-composition.test.js apps/api/test/library-monitoring.test.js apps/api/test/ledger-binding-boundary.test.js apps/web/test/language-ledger.test.js；全量既有11组node --test --test-concurrency=4。check、build:web、check:design通过；check:complete退出1。
