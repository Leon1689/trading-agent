# Explicit return contracts and readable sources

2026-12-09 · S133 · design v95

本批完成E05代码可读性要求：517个分层TypeScript源文件执行显式返回类型检查，补齐352处命名函数/方法边界；上下文已有类型的回调及高阶闭包保留推导。服务、SDK会话、适配器及领域报表使用具名契约、已有schema和窄端口的ReturnType，不使用any、强制断言或关闭规则来消除缺项。交易宿主的公开装配接口不下传给业务子模块。

格式与lint纳入npm run check。新增一行一个独立语句、禁止逗号表达式、单声明规则，覆盖TS源及JS兼容入口、脚本和测试；拆开105处TS与208处JS组合声明。保留route → application → domain/repository和现有职责拆分，517文件依赖检查与主运行闭包检查通过。类型声明属于编译边界，不是新的运行授权。

226处变更源/测试经TypeScript去类型后比较语法树；只归一化同顺序的组合变量声明、注释与格式，结果全部一致。人工复核领域报表、SDK官方类型、窄适配端口、宿主组装、CLI/关闭、Zod模型及前端回调。旧JS仅格式整理，不改条件、数值公式、权限、默认值或调用顺序。该比较不能代替行为测试。

完整1401项本地回归通过，包含实际编译发行包、Pi会话/基础工具、隔离、订单与Hono/React检查；类型、lint、format、架构、运行闭包与Web构建通过。首次全量1400通过/1个CLI启动失败，当时另有Web构建并发；CLI单独9项和构建完成后的全量1401均通过。静态资源在启动时逐个读取，构建清空目录可能造成竞态，这是推断，未捕获该次原始底层错误，不宣称已证明根因或修复CLI。后续交付验证构建与测试顺序执行。

Ego使用独立合成数据目录验收：对话/持仓/收件箱切换、显式授权后读取固定快照、生成含明确未映射与过期来源标记的报告、下载JSON、撤权后清除私有详情、390px无页面横向溢出。保留报告来源与精确数量。账本未改变，订单记录为0。未访问真实券商/模型、不请求麦克风。浏览器中READ_ONLY徽标在窄屏隐藏，页尾仍显示逐笔人工确认/LIVE未启用；不以DOM可见性判定后端授权。

E05本地工程验收完成；矩阵为54 VERIFIED /53 IN_PROGRESS /3 IMPLEMENTED /4 TODO，60项未完整验收。114项原验收和29条原文追溯不缩减，70项BOBBY状态不变。10个交易任务及Pi原生read/bash/edit/write、发现、压缩、重试、扩展/独立入口继续保留；界面Human in the loop与文件/Shell/网络/券商独立权限不变。其余真实来源、模型、PAPER联调和本地功能缺项继续，check:complete仍应返回1。

Reproduce: `npm run check`, `npm run build:web`, then `npm test` (not concurrent with a frontend build). No new business feature was added in this refactor. Existing tests verify behavior rather than repeat type declarations.
