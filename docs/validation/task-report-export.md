# Task report export and artifact verification

2026-12-08 · S129 · design v91

新增统一任务报告导出与文件核对：十类交易任务卡均可下载JSON、CSV、Markdown，沿用现有会话Markdown、原生JSONL、回测交易CSV与资料原文下载。复用原任务结果契约，不新增模型工具、HTTP执行端口或后台任务；Pi原生能力、10交易任务、默认券商只读、独立PAPER与界面Human in the loop保持。

共享文件契约模块校验有界JSON树和TaskResult，拒绝循环、非有限数、可执行属性、未知字段静默丢失、结构过深/过大以及无损性不成立的记录。三种格式都在生成后立即解析回读，比对原始数据；原数字/精确金额字符串、来源/时点/缺项与submitted:false保持，不采用界面四舍五入数值。CSV按字段存JSON值（不是伪装成交明细表），引用/换行/公式样式文字按数据保存；Markdown使用安全长度代码围栏保存完整当前记录。已有投递裁剪保留omittedPaths并明确提示，不补造上游完整内容。

React任务卡提供三个下载入口和本地文件选择核对。实际选择的UTF-8文件需非空且不超过8 MiB，再按自己的文件契约回读；结果一致、不同或损坏分别显示，不导入、不改记录、不执行文件、不授予Agent文件/Shell权限。说明私有账户/金额可能随当前授权结果导出；隐藏金额时三个下载禁用且移除文件选择；上下文/权限变化取消迟到反馈。浏览器下载不等于公开研究分享。

10项新增专项覆盖十任务×三格式、精确金额字符串、公式字符与围栏、损坏/重复字段/未知格式/超限/循环/getter、文件名、隐藏状态和省略提示；1363全量测试通过。合成浏览器用明确1000 USD本金、5%固定年利率、3年、年末追加100 USD完成实际计算，下载三份文件并通过独立回读及UI文件选择核对；修改文件显示不一致，损坏文件拒绝。撤权时等待文件读取不会恢复私有结果；桌面及390px页面复验通过，没有生成订单或读取真实凭据。

F20报告/文件导出按本地验收完成，整体53 VERIFIED /54 IN_PROGRESS /3 IMPLEMENTED /4 TODO，61项未完整验收。114原验收、29追溯及70项BOBBY均保留。真实模型/行情/券商与其他功能仍须逐项验收，LIVE未授权，严格整体检查仍退出1。

Reproduce: `node --test packages/trading/test/task-report.test.js apps/web/test/task-report.test.js`, `npm test`, `npm run check`, `npm run build:web`.
