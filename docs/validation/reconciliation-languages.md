# 账户对账工作区三语验收

## S195：账户对账工作区三语（2026-12-12）

收件箱账户对账、报告/现金详情、跨快照成交输入/证据及人工裁决7个React组件接入简体、繁体与English，覆盖独立授权、版本/过期、缺项、冲突、固定快照引用、分页、CSV文件状态、预览、复核与导出。新增248条文案，字典1857条。金融数值、账户/合约/方向/环境、ISO时间、来源代码、原始证据和本人意见不翻译；缺失/布尔展示使用已有localizedDisplay，报告条目使用独立计数文案，不误用权限计数。

本地表单错误使用UiInputError。现金CSV契约新增CashMovementCsvError的稳定code与行号，保留原有中文message、验证规则和解析结果；Web依结构化错误渲染三语，UTF-8错误单独标识，不按服务器同文字符串猜测翻译。现金仍最多2000笔、2 MiB、7列、8位小数与明确时区；空完整性声明仍保持未验证，不默认为完整。

新增4个语义测试覆盖三语报告的8位金额/来源/原文/过期限制、默认独立授权和裁决空选择、50条分页及未知代码、结构化CSV错误/准确行号与原始错误隔离。79专项、1852全量通过，类型/前端构建通过；先构建后全量，专项与全量顺序执行。最初英文分页测试发现未提供值仍为中文，已改用localizedDisplay后通过；检查中同时纠正复用“项”导致英文出现permission(s)的语义错误。

实际独立Pi/Hono/React合成应用：3语现金/映射/成交来源草稿完全一致，CSV第2行错误随语言切换；一次手动创建报告，现金期初-0.01000000，入金0.03、费用-0.01（相同费用重复观测一次），净现金流0.02、算得期末0.01、观测0.01000001、差额0.00000001。未勾选历史完整性，结果UNVERIFIED而非已验证匹配。英文与繁体JSON导出完全相同；两个原始成交版本、精确数量/价格与来源时点保留。

裁决仅预览与取消，英文切回简体后原版本指纹、本人原文、未勾选确认和禁用确认按钮保持；未应用裁决。另一次人工复核保存原文“RAW_人工复核 <b>原文</b> {row}”，三语切换不改草稿，HTML标签按文本安全显示，未变成授权或过账。撤销本次读取授权后对账私人内容与表单消失；退出清理主界面。英文/繁体390px文档宽390，截图已检查。固定快照、订单、账本与裁决记录不变；仅一次合成broker.accounts查询，真实网络/模型调用0，测试服务已停止。浏览器脚本曾把html语言期望写为zh-TW，实际按规范为zh-Hant；修正等待条件后继续，没有重复保存报告。

F43其他结果/详情（包括撤单替代工作区）及真实模型语言遵从性仍待；W07现金/成交完整闭环与外部真实源继续，不因本批翻译升级业务状态。66 VERIFIED、45 IN_PROGRESS、3 IMPLEMENTED，48项未完整；114原验收/29追溯/70BOBBY保留，独立权限与逐笔人工订单确认不变。

专项：node --test --test-concurrency=4 apps/web/test/language*.test.js apps/web/test/reconciliation-workspace.test.js apps/web/test/cash-reconciliation.test.js apps/web/test/execution-observations.test.js packages/trading/test/cash-reconciliation.test.js packages/trading/test/reconciliation-boundary.test.js packages/trading/test/execution-observations.test.js packages/trading/test/execution-resolutions.test.js，79通过。全量既有11组node --test --test-concurrency=4，1852通过；先build:web再全量，专项与全量不并行。
