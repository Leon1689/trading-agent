# Daily briefing schedule and account grants

2026-12-07 · S116 · design v78

本版继续实现F11每日持仓简报，保留全部114项原验收正文、29条用户意见追溯与70项BOBBY范围。F11从TODO进入IN_PROGRESS，不能把新增调度与阅读入口当完整收益归因实现。当前42 VERIFIED /60 IN_PROGRESS /1 IMPLEMENTED /11 TODO，共72项未完整验收。

新增可选dailySchedule={kind:DAILY,timeZone,localTime}，仅用于HOLDINGS_BRIEF。通知时间和IANA时区由人明确填写，没有替用户选投资参数。原intervalMs任务和CONDITION检查保留；日历任务用24小时作为失败退避基数，不以24小时代替本地日历时间。严格输入拒绝无效时间/时区、额外执行字段、条件任务日历配置及冲突间隔。新增/恢复从未来时间开始，暂停不删除旧报告；旧任务不批量迁移。

纯领域规则按指定时区寻找首次有效分钟：夏令时缺失分钟/日期跳过，重复分钟只取首次；支持非整小时偏移。应用退出后不调度，重启只合并处理漏跑，不连续补发历史简报；人工立即生成不消耗下一次定时。持久nextRunAt、租约和revision围栏阻止并行重复写入，最近成功计划时点用于时钟回退后恢复的下界；失败保持有界退避，五次失败暂停。每天包含周末，未冒充交易所日历。

每份新简报固定accountId/snapshotId、触发方式、计划时点、研究源与时点。快照、简报、成功任务状态、通知与成功审计同一SQLite事务提交；读取/研究网络调用在事务外。动态账户白名单在配置、读取前后和提交前校验；期间撤权丢弃私人结果，仍可暂停任务。历史简报读取也检查当前账户白名单，支持原holdings.accountId；未知/冲突归属拒绝读取但原始字节保留，不猜账户或删除证据。

新增POST /api/positions/reports/:id/read，仅人类会话+CSRF，body要求accountId和显式allowedScopes；当前账户、来源scope和输出结构继续校验。收件箱监控卡可主动勾选并读取最近简报；显示固定快照/来源/获取时间、各币种已报告现金与持仓值、相关行情/事件源、缺项和后续待办。账户/报告变化通过key重建，取消或撤权清除结果且不展示迟到响应；没有订单确认提交按钮。

日收益贡献仍明确UNAVAILABLE：当前规范化快照没有可核对的逐持仓日收益及统计区间，不能用成本、市值或现金差推算实际日收益。事件部分复用来源化研究，缺数据不当没有事件。F11仍需真实收益归因数据与完整交互验收；浏览器按用户指示暂缓，S111语音/PWA候选仍未安装。

24项定向测试通过，覆盖实际SQLite、Hono与静态React渲染；全量1218项通过。strict类型、lint、格式、444文件分层检查、359源码入口闭包/20个JS边界、241模块构建通过。源码校验和安装后复验另存。首轮HTTP夹具把PAPER执行配置误用于只读配置、并改错配置对象，测试失败后改为动态只读白名单端口并通过，保留原日志；未降低生产校验。

原Pi 1.6.0能力、read/bash/edit/write及10任务工具保持；文件/Shell/网络/账户/执行授权独立。后台仅研究或生成本地草稿，IBKR PAPER/DU仍须逐笔界面Human in the loop；LIVE未启用，没有真实模型/行情/券商联调，没有暂存、提交或推送实际Git。

Tests: `daily-schedule.test.js` (calendar/DST), `assistant-jobs-boundary.test.js` (leases/rollback/revocation/restart), `accounts-boundary.test.js` (legacy/current account ownership), API and React `holdings-report.test.js` (session/CSRF/scopes/static rendering). Manual browser behavior has not been exercised. No live daily PnL adapter was added, and the report explicitly says unavailable.
