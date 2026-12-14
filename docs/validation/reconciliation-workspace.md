# Reconciliation inbox and human review

2026-12-08 · S126 · design v88

本批补齐收件箱的固定版本对账工作区，复用原有ReconciliationService和精确数量比较，不重新建立交易或账本执行服务。Hono提供明确的报告查询、人工创建和人工复核接口，要求broker/ledger范围、登录会话、Origin/CSRF和zod输入校验；模型可见交易任务保持10个，没有新增确认或复核工具。

创建报告明确账户、固定快照、账本版本及用户核对的标的/conid/USD映射；服务校验账户与快照一致、版本未变、映射唯一。保留原股票数量与成交窗口范围：期权、现金、税务成本和公司行为尚未对账，不能把未映射项或未知成交窗口当零。报告补存asOf，旧报告缺少时点保持未知；来源、获取时间、固定版本、差异数量与未决事项分别显示。

React收件箱可展开独立授权工作区，读取固定快照列表和当前账本版本、创建报告、查看持仓差异/成交窗口/订单成交汇总、分页和导出JSON。复核须填写意见并显式勾选，仅新增复核记录，不改差异、账本、券商成本或订单。源账本/订单版本变化后标记stale，服务拒绝过期或重复复核；界面清除表单并要求新报告。关闭、撤权或刷新上下文取消等待、移除敏感详情，迟到响应不能复现。

浏览器使用隔离SQLite与DU1合成账户，完成创建、数量差异-1、未映射期权、未关联成交、人工复核、重新生成、历史详情、源版本变化、导出、撤权迟到响应和390px不横向溢出。源版本变化只由测试夹具触发；原报告差异保留，复核不是清零。发现详情/复核表单相同React key导致残留旧DOM后，已改为不同前缀，并实际复验每次只显示1份详情。新增7项行为/渲染测试，30项对账相关测试及1322项全量通过。安装后的check/build/full与来源hash另行留证。

原OrderCard的PAPER环境、账户、合约、数量、价格、币种、佣金、时段/有效期、风险、冻结版本、未知结果及修改/撤单/刷新行为保留并纳入全量回归；原人工订单确认/警告与通知在同一收件箱。U05界面条款升为VERIFIED；不将它视为真实IBKR联调或完整资金/期权对账完成。当前50 VERIFIED /56 IN_PROGRESS /3 IMPLEMENTED /5 TODO，64项未完整验收；114验收原文/29追溯/70BOBBY不变。保留Pi原生能力、独立权限和Human in the loop，未使用真实凭据、连接实际账户、申请麦克风、下单或推送Git。

Reproduce: `node --test apps/api/test/reconciliation-workspace.test.js apps/web/test/reconciliation-workspace.test.js packages/trading/test/reconciliation-boundary.test.js packages/trading/test/reconciliation-monitor.test.js`, `npm test`, `npm run check`, `npm run build:web`. Explicit synthetic local fixtures only.
