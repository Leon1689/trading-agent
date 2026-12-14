# Draft differences and contract revalidation

2026-12-09 · S137 · design v99

本批完成F33「修改待确认订单参数」的UI路径与版本/审批回归，推进VERIFIED。原验收允许自然语言或UI修改；本次验收明确为UI路径，不冒充真实模型理解质量。当前57 VERIFIED /50 IN_PROGRESS /3 IMPLEMENTED /4 TODO，57项未完整；114验收正文、29条追溯和70项BOBBY均保持。

- 新增：OrderDraftEditor先请求服务端只读差异预览，再显式保存新版本；修改任何输入立即废止本地差异，清空字段明确发送clear，不继续隐含保留旧值。差异表显示原始精确字符串，100.0001与100.0002不被显示舍入合并。保存只是修改草案，不是Human in the loop下单授权。
- 修改：领域mergeOrderFields由应用服务的只读预览和保存共同使用；界面通过Hono预览接口取得after，不直接依赖领域层。改变标的/资产类型/到期/Call-Put/行权价后不能继承旧conid和乘数；明确给出不同新conid时仍由既有券商预览检查真实合约。股票转换删除期权专属字段；初始缺项草案保留明确填写的参数，不凭空填充。所有修改仍产生新版本、重置预览/审批/回执并生成新clientOrderId。
- 新增：服务器写入lastEdit（fromRevision、at、before、after），与订单同一次存储事务和既有事件提交；这是最近一次字段差异，不是新建完整版本历史库。读回经zod与当前字段/版本一致性检查，客户端不能注入lastEdit，篡改后拒绝读取且不覆盖原记录。刷新/重启/再次券商预览保留最近差异，下一次编辑替换为新的最近差异。
- 修改：OrderCard按订单ID/版本隔离异步确认卡和错误返回，已过期的响应不能恢复新版本的旧确认卡。编辑器卸载会取消请求与后续状态更新；已到服务端的草案修改可能已保存，回来后读权威版本，不盲目重发。
- 复用：新增Hono只读POST edit-preview，复用现有PATCH、强类型状态机、SQL仓储、乐观版本、scope与身份、独立人类确认挑战。无新增模型工具或下单渠道。Pi原生能力及10交易任务、文件/Shell/网络独立权限、READ_ONLY默认和仅PAPER/DU逐笔Human in the loop保持。

验证：10新增测试（领域2、真实Hono/持久存储5、React/表单3），30相关及1445全量通过。覆盖初始草案、删除、股票/期权身份变更、旧conid复用阻断、不同新合约仍需预览、精确差异、旧挑战失效403、持久化读取与再次预览、伪造/篡改拒绝和不发送订单。初次新增用例把旧挑战的拒绝码写成409，实际既有契约为403；核对原测试及路由后修正断言，未改变权限代码以迎合测试。完整check/type/lint/build/架构/运行边界及安装复验见证据。分层检查发现最初UI直接导入领域模块，安装前阻止发布；已改为route→application→domain的只读预览，Web仅依赖contracts，未放宽分层规则。最终预览不写订单、不改版本、不废止当前挑战，真正保存才作废。

浏览器使用实际本地Hono/React和专用合成IBKR网关：数量2→3、限价100.00→100.0001差异预览后，再改100.0002使旧本地差异消失；保存得到版本3、旧预览为空，刷新后精确差异仍在。AAA→BBB保留旧conid输入时，预览/服务端同时清除101，进入NEEDS_INPUT，刷新券商预览被INTENT_INCOMPLETE拒绝。清空价格明确删除；延迟PATCH响应期间离开收件箱，释放响应后旧卡和金额没有回流；重启后版本5/最近差异/限价与合约缺项一致。390px页面宽=390且差异可读。假网关仅提供只读/what-if响应并拒绝执行，实际执行请求计数0，hasApproval=false，没有真实券商连接或确认提交。

未覆盖范围：F32自然语言完整拟单/真实模型和真实券商确认链、T06完整跨能力边界、W07完整对账与其余个人功能继续；本批F33完成不改变它们的状态。没有将保存草案当作真实下单或完整版本审计实现。

分层修正后，30专项/1445全量重新通过；浏览器通过新的服务端edit-preview完成版本5→6保存和再次预览到7，未保存的AAA→CCC/DDD预览不改变版本7或原预览；合约清除差异一致。延迟只读预览返回时离开页面，旧差异未回流。新增入口不修改既有挑战，不提供审批权。

最终界面补充：未保存输入或差异存在时，旧券商预览按钮禁用、冻结确认卡入口隐藏；取消未保存修改会恢复字段与操作。避免把正在修改的字段误当已保存的订单去核对。重新执行完整测试与浏览器编辑/取消/保存流程后再安装。

Reproduce: `node --test packages/trading/test/order-edits.test.js packages/trading/test/order-state.test.js packages/trading/test/order-events.test.js apps/api/test/order-flow.test.js apps/web/test/order-draft-editor.test.js apps/web/test/order-presentation.test.js`; full package test list with `--test-concurrency=4 --test-timeout=120000`; `npm run check`; `npm run build:web`.
