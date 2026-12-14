# 期权研究与现金覆盖三语验收

## S198 · 期权研究与现金覆盖三语（2026-12-12）

设计v159继续F43/F15：供应商期权查询、原始IV/Greeks/OI、候选筛选及CSP现金覆盖4个组件接入三语；同时迁移ResearchResult与ResearchDataViews的共享说明、多腿到期/技术指标、来源、表格及新闻分类。字典2107→2302，新增195。仅翻译静态说明和已知排除/停止代码；未知来源原因、原问题、金额/买卖价/OI字符串、时区与源日期保持。供应商原生单位未核实、报价时间不等于Greeks时间、页数不代表全市场完整、现金覆盖不等于批准的约束保持。

新增optionResearchInput使用原严格query/rules契约，整数输入先验证明确数字形式，不接受指数/十六进制/分数的隐式转换。symbol沿原规则trim/upper，价差与最长24位OI仍是原始字符串，不经Number舍入；筛选未启用时不读取隐藏规则。本地失败使用UiInputError并随语言显示；服务端/供应商错误原文不猜译。点击查询才生成当时语言的固定问题，切换语言不重写已返回问题、重发请求或更换参数。

4项新增测试覆盖整数拒绝/精确字符串/本地与外部错误、三语原始单位/Greeks时点/大OI与10项分页、候选边界/原始价格/未知代码，以及CSP缺口/预留/未知现金和共享来源/HTML/不安全链接。97专项、1863全量及构建通过。初次全量因中文“排除 2 条”空格被迁移移除而失败，恢复原空格后专项与全量重跑通过；未放宽断言。类型检查发现停止原因映射可能undefined，改为完整stopReason枚举的Record约束。

浏览器使用实际独立Pi/Hono/React、真实Alpaca只读适配代码与明确合成HTTP传输，无外部网络/真实凭据/模型。输入limit101在本地拒绝，简体→English→繁体的全部表单值相同，错误正确翻译。首个夹具固定评估时钟早于适配器获取时钟，11条观测被正确排除为未来时间，保留此失败证据；只调整夹具使用一致真实时钟与早1秒的合成报价，再验收。最终一次任务/两次合成GET，读取11项、10项符合、展示3项、1项因OI不足排除，停止原因为PAGE_LIMIT。买卖价1.00000001/1.01000001、OI900719925474099301和输入门槛900719925474099300/0.100000保持；English和繁体任务JSON相同且等于实际任务结果，原繁体问题保留。指标第2页仅1项且OI为0。

390px文档宽390，候选表可视区280px/内部滚动1000px，英文截图已检查。撤销market权限卸载查询表单及结果，入口折叠；捕获脚本原先假设仅禁用fieldset，已按实际卸载结果记录。随后恢复权限点击被label遮挡，该恢复与退出动作未完成，不冒充验收通过；停止隔离服务并将本任务页导航至空白，清理已验证。账本及两类订单空集保持。CSP与共用多腿说明本批为三语SSR行为验证，没有宣称新增真实券商链路。

原114验收/29追溯/70BOBBY及66 VERIFIED/45 IN_PROGRESS/3 IMPLEMENTED保持，48项未完整。F43其余持仓/策略/研究详情和真实模型遵从性、F15真实来源/单位核验等继续；公开适配代码的合成GET不等于外部已联调。

专项：node --test --test-concurrency=4 apps/web/test/language*.test.js apps/web/test/render.test.js apps/web/test/option-candidate-screen.test.js packages/trading/test/option-metrics.test.js packages/trading/test/option-candidate-screen.test.js apps/web/test/wheel-evidence-policy.test.js，97通过。全量既有11组node --test --test-concurrency=4，1863通过；先build:web再全量，专项与全量不并行。
