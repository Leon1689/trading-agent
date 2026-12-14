# 撤单替代三语与整数输入验收

## S196：撤单替代三语与明确整数输入（2026-12-12）

OrderReplacement的源单/最终成交/目标总量、已保存计划、取消后拟单与独立确认说明接入简体/繁体/English，动态原单ID、数量和原始限价以参数插入，不翻译或重新格式化。新增11条文案，字典1868条。明确保存计划尚不撤单、最终撤单才能扣除已成交量生成替代草案、替代仍需独立预览与逐笔Human in the loop。

目标总量改用text+numeric键盘与明确整数校验，避免number旋钮和滚轮改值。replacementPlanInput先按整数数字形式验证，再通过原严格契约校验1至1000000及价格/版本；拒绝空白、小数、指数、十六进制、分隔符、超范围和可能舍入的值，不静默转换成有效数量。限价仍保留原字符串，错误为UiInputError，服务器原文不按同文自动翻译。旧字段缺省只回显已有订单/计划，未新增资金默认或权限。

3个新增语义测试覆盖三语原值/无旋钮/无自动调用、工作/等待人工/最终取消/只读/已生成/原单链的状态门控、整数边界与本地错误翻译。71专项、1855全量、类型和构建通过；先构建后全量，专项与全量顺序执行。初始测试因假定SSR属性顺序失败，改为独立属性检查后通过。

实际独立Pi/Hono/React浏览器使用两个明确合成订单。三语草稿数量5/限价1.2300完全相同，焦点停在数量输入上滚动仍为5；1000001由本地校验拒绝，英文切繁体仍保留无效原值和正确错误。一次保存工作订单替代计划，不撤单；其拟单按钮仍禁用。另一个合成最终取消记录目标4、最终成交1，手动生成新草案数量3、限价50.0100，源单链接与独立预览/确认要求显示正确；新草案READY且无审批/券商订单号。原订单字段、状态、回执和账本保持，网关预览/撤单/提交调用全为0，真实网络/模型调用0。390px文档宽390，英文截图已检查，退出清理界面并停止服务。

首个合成夹具误用了CANCELLED作为旧存储status，被真实边界以ORDER_RECORD_INVALID拒绝；保留失败记录后按原模型修正为ACKNOWLEDGED加最终Cancelled回执，再验收。未修改产品以接受无效记录。F35真实改单/FX/资金及外部联调、F43其他界面与真实模型仍待；66 VERIFIED、45 IN_PROGRESS、3 IMPLEMENTED，48项未完整，114原验收/29追溯/70BOBBY和独立确认保持。

专项：node --test --test-concurrency=4 apps/web/test/language*.test.js apps/web/test/order-presentation.test.js apps/web/test/order-draft-editor.test.js packages/trading/test/order-replacement.test.js apps/api/test/order-flow.test.js，71通过。全量既有11组node --test --test-concurrency=4，1855通过；先build:web再全量，专项与全量不并行。
