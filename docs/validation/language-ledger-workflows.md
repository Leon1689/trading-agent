# 三语归属与交割操作验收

## 三语账本归属、期初范围与交割（S180，2026-12-11）

v141继续F43，静态字典866→965条，新增99条。LedgerBindings、OpeningCoverageEditor/Notice、LedgerDelivery四个组件迁移简体/繁体/English，包括归属关联/取消、期初范围未声明/重叠/差异/保存、实际交割许可/记录选择/费用/原成本/乘数/现金影响及两项人工确认。保留单次参数插值、来源原文、账户/合约代码、日期和精确数值；截止包含当天、零净额不证明无历史、CC部分合约先拆分/实际lot成本、股票费用与P不重复及现金计算不冒充券商余额等约束不变。

期初与交割本地schema错误改为类型化UiInputError，服务端错误原文保持；保存交割后的反馈保存为成功状态，渲染时按当前语言生成，不固定为保存时语言。作用域、API参数、版本/摘要、N/P/Q/C算法与人类确认端口没有变化，没有新增模型任务。

43专项/1768全量与类型/构建通过，新增2项三语回归覆盖期初截止/重叠来源/隐藏和交割全部合约/实际lot/未授权/未确认；此前金额错误、三语占位符及各类领域/API测试保持通过。独立合成应用从N11000/P500/Q200及1张CC开始，英文期初预览截止2026-12-07，切繁体后原文USD 500.0000 {date}、金额和未勾同意保持，人工保存一次，账本rev2→3且金额不变。人工关联DU1/USD后，繁体CC交割预览切英文：1×100股、K54、实际A5500、费用0，N11000→5600、Q200→100、P500保持、C52.5→51，现金计算5400、损失转移100。两项实际交割/核对确认仍未勾；随后由测试界面逐项勾选并保存一次，rev4/源审计保留原事件。成功消息切英文正确重渲染，归属标为需重新核对；显式取消关联形成版本2未绑定，未改交割账本。

隐藏金额移除期初来源和私人输入，返回后更正许可未选；退出清理标的。首次切换视口后的即时宽度记录1205px，后续诊断390；再用全新合成home独立完成归属/交割预览并等待布局条件，390px文档/312px表格区域均无横向溢出，确认未勾，未保存交割，账本保持rev2。初次异常记录保留，未定位持续产品溢出、未修改CSS或宣称已修复根因。英文/繁体手机截图均已检视；两个测试服务均停止，0订单/真实券商/真实模型请求。

F43仍IN_PROGRESS：研究、对账、持仓等其他详情/原始服务端文案与真实模型语言遵从性继续。114原验收、29追溯、70BOBBY及65 VERIFIED /46 IN_PROGRESS /3 IMPLEMENTED保持，49未完整；本批翻译不升级W07真实对账或F56真实连接。

命令：node --test apps/web/test/language.test.js apps/web/test/language-orders.test.js apps/web/test/language-ledger.test.js apps/web/test/ledger-corrections.test.js apps/web/test/opening-coverage.test.js apps/web/test/opening-editor.test.js apps/web/test/ledger-delivery.test.js apps/api/test/ledger-delivery.test.js packages/trading/test/ledger-bindings.test.js；全量使用既有11组node --test --test-concurrency=4。check、build:web与check:design通过，check:complete仍退出1。
