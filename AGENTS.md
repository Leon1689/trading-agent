# trading agent

本目录是个人交易Agent应用，不是父目录的DeepSeek Harness源码仓库。用户于2026-11-21明确要求以PI AGENT开源框架为基础，替换此前Harness为宿主的实现。

- 主运行时必须是官方`@earendil-works/pi-coding-agent` SDK及其AgentSession/SessionManager；默认启动`npm start`，不得让主应用依赖Harness profile、Cordis、ModuleLoader或DSH_HOME。祖先Harness-only启动约定在本独立项目中由上述明确用户要求覆盖。
- 旧Harness插件仅作兼容入口，不是主要Agent。复用原账本和确定性计算，不改变个人Wheel规则、成本定义或真实数据。
- 依用户2026-11-23明确要求，保留官方read/bash/edit/write并叠加领域工具；文件读取、文件修改与Shell授权分开，独立于券商只读。官方工具经workspace与进程沙箱执行；不擅自删减。按用户2026-11-23最新要求，保留全部Pi原生能力及配置入口；Web可发现授权文本资源，完整扩展/MCP/TUI/RPC走隔离的官方原生入口。不得再固定禁用资源发现、压缩、重试或擅自裁剪能力；新增默认限制须明确说明。资源、文件、Shell、网络和券商权限分别管理，不自动继承全局券商凭据。原有券商数据接口保持只读；依用户2026-11-23最新确认，新增独立IBKR券商模拟执行，提交前须由用户本人确认。模型只可提取需求、准备预览和查询状态；不得提供模型提交工具。仅PAPER及DU白名单，实盘尚未授权启用。本地模拟不伪装券商Paper。
- 真实账户、模型、行情订阅稍后配置；开发和验收使用独立数据目录和明确合成输入，不发送实际订单或读取用户密钥。
- 所有网络输入、工具JSON、导入文件和持久化边界校验；敏感结果明确scope；金额精确分值；来源/时点/缺失显式记录。
- 修改架构时同步README、docs/architecture.md、docs/technical-design.md、覆盖表和知识库；保留历史快照与追加日志。
- 验证运行`npm test`、`npm run check`，并用独立Pi应用做浏览器验收。不要把mock模型或本地模拟测试写成实盘验收。

## 产品命名（2026-11-25）

- 用户指定产品正式名称为 `trading agent`；仓库名为 `trading-agent`。公开首页、界面、标题和介绍使用该名称，突出用户设计的交易流程与功能，不将框架名用作产品品牌。
- 保留真实依赖、第三方版权和许可证；不宣称第三方运行时为自研。命名调整不删减功能或更改交易授权边界。
- 当前发布维护目录为本目录；GitHub 为 https://github.com/Leon1689/trading-agent 。

## 开发需求与持续验收（2026-12-06）

每次开发、修复、重构或验收任务必须先读取 [agent.md](agent.md)、[agent设计](docs/agent-design.md) 和 [117项验收矩阵](docs/agent-requirements.json)，开始与收尾运行 `npm run check:design`，逐项核对全部要求。局部完成后继续推进授权范围内的缺项；只有实际验收全部通过且 `npm run check:complete` 返回0，才可宣布整体改造完成。该检查只核验声明和证据完整性，不能替代行为测试；未知、缺凭据和未联调项必须如实保留。

目标迁移使用 TypeScript + Hono + zod、React + Vite、单向依赖和约10个任务工具，保留原生能力、既有数据及独立权限。订单确认仅由人在界面点击【Human in the loop】，不得提供模型确认/提交工具或通过Shell/网络/后台任务绕过审批。当前运行实现与目标设计分开陈述，不将文档或检查器交付写成应用重写完成。
