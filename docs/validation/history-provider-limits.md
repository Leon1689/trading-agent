# 历史行情请求限额修复验收

## S201 · 历史行情请求限额修复（2026-12-12）

设计v162修复S200浏览器实证发现的历史读取故障：research_market、backtest_strategy及旧research.stock三个入口固定传limit5000，而提供方maxItems默认100，正常日期范围也会在HTTP前被拒绝为INVALID_INPUT。三个入口改为由已配置读取器决定限额，任务history端口limit改为可选；不更改用户日期、标的、费用、权重或默认配置，不增加模型工具与权限。

FMP历史适配器在未显式传limit时采用settings.limits.maxItems，显式数字限额仍必须为1至已配置上限的整数。历史响应现在同样遵守较小显式限额；超限、字符串、非整数和非有限值仍在传输前拒绝。截断继续complete=false并提供原缺项标记，回测仍拒绝不完整/未确认复权数据；5000条来源上限的保守不完整判断保持，其他市场读取的默认条数不变。

新增6项集成回归接实际TradingService/taskRuntime/生产FMP适配器与明确合成fetch，复现默认研究、提供方回测、旧个股研究的失败，再验证修复。覆盖默认100保留3条原始价格、显式limit1、配置maxItems2截断与回测BLOCKED、越界/错误类型拒绝、权限与取消。最初6个失败中5个对应产品故障，第6个是测试把提供方既有ABORTED错误误认为AbortError，按既有契约纠正，未改变取消行为。既有2项测试更新为断言历史请求不再写死limit，保留标的/日期/信号等检查；非历史5条限制不变。

76专项通过。首次全量1877通过/1失败，隔离安装包编译揭示任务端口仍把limit声明为必填；补齐可选端口类型后重新类型检查、build:web及1878项全量通过。没有以源码测试通过替代包内编译。最终check、设计审计与隔离发布另核对；114原验收/29追溯/70BOBBY不变。

实际独立Pi/Hono/React浏览器使用生产FMP适配代码、明确合成传输及默认maxItems100（夹具未提高上限）。同一显式日期2026-12-01至12-03，证券卡显示3个历史点，来源fmp、split_and_dividend_adjusted_eod复权口径及1.00000001/1.10000001/1.20000001原字符串保持。第二次明确运行提供方回测，得到3个权益观察与1条模拟建仓；任务保留来源asOf/延迟未知的缺项，未声称真实市场数据验收。两个JSON导出与实际任务逐字段一致。总计2任务/5次合成GET，其中2次历史GET；无模型/外部网络，订单/策略/账本不变。390px文档宽390、3点图截图已检查，退出清空结果并停止隔离服务。

S200原INVALID_INPUT证据保持不可变，当前来源仅补充修复后证据。状态仍66 VERIFIED/45 IN_PROGRESS/3 IMPLEMENTED，48项未完整；F08/F23/E03等依完整原验收继续，真实行情/模型/券商联调未借此升级。后续继续F43余下持仓/策略/研究交互与其他缺项。

专项：node --test --test-concurrency=4 packages/trading/test/history-provider-limits.test.js packages/trading/test/trading-tasks.test.js packages/trading/test/service-composition.test.js packages/trading/test/research-boundary.test.js packages/trading/test/providers.test.js packages/trading/test/portfolio-boundary.test.js apps/web/test/backtest-workflow.test.js apps/web/test/security-charts.test.js，76通过。最终build:web后全量既有11组node --test --test-concurrency=4，1878通过；未并行专项。
