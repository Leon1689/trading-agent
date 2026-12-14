# Immutable strategy revision and rule backtests

2026-12-08 · S123 · design v85

本批补齐策略版本的可读修订入口和固定版本规则回测流程，复用现有10个交易任务中的design_strategy与backtest_strategy，不新增模型工具，不接入确认/提交端口。Pi原生入口、基础工具、资源与会话能力、独立权限、界面Human in the loop保持。

策略库提供活动/归档/全部筛选与分页；读取权限先于分页。规则模板和组合策略均从原版本精确填充，未知字段不代入提议，null与0区别保留。本人核对参数后先预览逐字段差异，只有与预览完全一致的输入才能保存；改动会使预览失效。保存使用原版本和expectedVersion，新增不可变版本且不运行、不替换旧监控；历史版本只读，订单、成交审计和旧回测继续引用原版本。归档需界面确认，归档历史仍可导航和研究回测，不能重新编辑。空白可选字段保留既有限制，排除列表可以显式清空。SHORT改LONG时移除继承的借券参数，旧版本字节不变。

规则回测从选定固定版本上传UTF-8 JSON（非空、最大3 MiB），用户明确填写日期、资金、费用、年化参数和基准，NONE表示明确不比较。日历、复权OHLC、事件与来源声明按现有zod/领域规则校验；缺少预热数据、完整日历或不支持的条件拒绝，不替换输入。结果显示策略和基准曲线、回撤与统计、模拟成交的信号/执行时间或窗口、股数/金额/费用和计算假设，可导出JSON并选择保存不可变记录。来源/完整性仍是用户声明，不代表真实供应商认证或未来收益。

浏览器验收发现并修复了两个实际问题：策略编辑与监控使用同一个React key，导致保存后旧表单残留；规则回测使用value字段，而图表原来读取equity导致空曲线。现在组件key分离、曲线按报告类型选择字段，并补反例测试。另在切换资料类型时立即清除旧详情，防止瞬时按另一类型展示。策略卡补固定版本标识，明确本次任务保存时未运行，最新状态在策略列表/监控区读取，避免把旧卡当实时状态。

本地浏览器实际完成规则v1→v2→v3和组合v1→v2修订、差异改动失效、历史只读/最新导航、归档筛选、规则回测上传/保存/JSON下载、服务重启后历史读取、权限撤销隐藏与390px无页面横向溢出。模拟回测明确资金12345（不替换为策略预算13000）、2026-01-22至01-30、10bps及BENCH：2笔模拟成交，期末权益12391.112；这是合成数据验证，不是真实市场绩效。桌面与手机截图已检查。新增14项行为/渲染/边界测试；1295项全量与类型、分层、lint、格式、构建及出版检查需全部通过后安装。本批初次测试中的错误夹具及浏览器失败记录保留，不作为最终通过证据。

F48、F53、F54按原验收条件完成本地验收，升为VERIFIED：48 VERIFIED /58 IN_PROGRESS /2 IMPLEMENTED /6 TODO，共66项仍未完整验收。114项验收和29条用户意见追溯原文、70项BOBBY列表不变。实际模型、IBKR PAPER、行情/预测源、麦克风/手机系统、LIVE等未验证范围不升级；真实提交仍必须本人界面确认，LIVE没有启用。未进行Git提交或推送。

Repeatable checks: `node --test packages/trading/test/strategy-revision.test.js packages/trading/test/strategy-controls.test.js packages/trading/test/strategy-rules.test.js packages/trading/test/trading-library.test.js apps/api/test/strategy-library-history.test.js apps/web/test/strategy-revision.test.js apps/web/test/rule-backtest-input.test.js apps/web/test/strategy-workflow-render.test.js`, `npm test`, `npm run check`, `npm run build:web`. Browser fixtures use isolated READ_ONLY storage and synthetic inputs. No real account, microphone permission, paid provider or order submission was used.
