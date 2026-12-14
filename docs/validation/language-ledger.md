# 三语券商与账本操作验收

## 三语券商说明与账本更正（S179，2026-12-11）

v140继续F43，静态字典由本批开始770条增至866条（新增96；S157历史为764，后续批次已补6条）。券商能力发现/配置状态/支持范围、人工账本更正的读取/对象/输入/差异/确认、最新更正撤销的原事件/原因/预览/确认接入简体、繁体和English。参数只替换一次，金额、日期、符号、原事件、用户原因/来源和服务端说明原文保持；券商地区/权限/限制段明确标为原文，不能把界面语言当成已完成全界面翻译或真实认证。

账本本地金额/股数/记录选择和输入schema失败使用UiInputError键，渲染时取当前语言；未通过严格schema不会请求预览。原始服务端异常保持原样，不以相同文字冒充本地错误类型。金额分值算法、拒绝空值/科学计数法/超界、人工许可/确认、版本/摘要、保存与不可变审计不变；未增加模型任务、读取供应商或修改领域逻辑。

35专项与1766全量通过，新增3项测试核对两语未授权/隐藏、最近变更限制、券商状态与原始描述、精确金额及本地/外部错误区分；既有字典三语占位符及单次插值回归通过。全量后仅将新英文导航指称统一为已有的Holdings brief，35专项重跑与最终构建通过，没有扩大测试结论。

独立浏览器合成账本rev2：英文输入1e3被拒绝，切繁体后同一错误同步翻译，金额/原因/来源与未勾确认保持；繁体更正预览5000.01→5000.02再切英文，差异与原文不变。英文读取原更正/撤销预览后切繁体，恢复5000.00、P100.00→100.00，原始花括号/123.4500/Asia/Shanghai保持，确认仍未勾。390px页面宽390，两个表格区域312/312，无横向溢出，截图已检视。隐藏金额清除私人表单和预览，恢复后许可撤销/表单为空，退出清理标的；本批没有保存更正或撤销，账本和源事件逐字保持，0订单/真实模型/真实券商请求，服务停止。

自动化定位曾遇到保存偏好已关闭弹窗、同名来源输入、繁体HTML实际zh-Hant，均先读取当前状态后继续，无重复写入。F43保持IN_PROGRESS：账户归属/期初范围、交割、研究和对账等未迁移详情及真实模型语言遵从性继续。114原验收、29追溯、70BOBBY及状态保持65 VERIFIED /46 IN_PROGRESS /3 IMPLEMENTED，49未完整。

命令：node --test apps/web/test/language.test.js apps/web/test/language-orders.test.js apps/web/test/language-ledger.test.js apps/web/test/ledger-corrections.test.js apps/web/test/broker-connections.test.js apps/api/test/ledger-corrections.test.js packages/ledger/test/correction-reversal.test.js；全量使用既有11组node --test --test-concurrency=4。check、build:web与check:design通过，check:complete仍退出1。
