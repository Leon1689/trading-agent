# 策略多轮澄清与参数来源验收验收记录

## S247 · 策略多轮澄清与参数来源验收（2026-12-13）

F47 已按原要求验收。在对话的策略与组合设计中可手动带入本人上一问、逐句补充或撤回，核对各项原文、轮次、换算和默认值。支持简体、繁体及英文带字段名的语句，最多 12 轮，每轮 2,000 字符，总共 10,000 字符。单仓上限与权重支持百分比或明确的小数比例，同组混合单位、越限、冲突、未识别的表达需要修订。手动研究未指定时区时只提议 UTC 作为显示选项，定时条件缺少时区须补问。没有投资参数默认值。

模型只在用户明确提出合并、当前范围与上一问一致时读取前一轮用户问题。操作要求与投资条件分开呈现，模型提议和推导值均待本人核对。原生工具保留 10 项，模型没有本人接受字段。服务端核对原文、参数、版本、账户选择版本、会话和权限，修改输入或撤销授权均须重审。只有独立写入权限和本人勾选后才可保存澄清版。保存的版本保留参数依据且未运行。旧版未核对的提议不能仅靠改来源、局部规则补丁或另传权重用于回测或分配资金。未修改账本、券商或审批权限。

兼容回归发现历史测试以待核对的合成策略直接回测，为需要回测的合成前置数据显式提供本人确认的字段，保留拒绝测试。首次全量中同一问题还影响 3 个策略库用例，补足本人确认的合成输入，并单独验证模型写入成功后仍处于待确认状态。修复 SQLite 回读时证据遗漏。390px 独立网页的前四次试验分别发现冗余模型参数导致调用无效、操作指令被当成缺失条件、风险名称偏差及遗漏期限。调整本轮提示、保留提问原文和独立结果卡，模型文字仍可能出错。

最终使用官方 Pi 与本机 Qwen3-4B-Q4_K_M 两轮，每轮恰好一次 design_strategy。先追问风险偏好、单仓上限和标的权重，再核对预算 1,200.50 USD、24 个月、适中、60% 及 AAA 55% 和 BBB 45%，金额 660.28 与 540.22 USD。手动入口共 12 次任务请求，改为 1,500.75 USD 后分配 825.41 和 675.34 USD。验证授权撤回、确认失效、本人保存、刷新回读、时区、单位与三语输入。合成环境仅新增一个未运行策略，订单、审批、成交、监控、账户和账本未变化。服务已关闭。

新增 20 项，1,202 项专项、npm test 2,419 项均通过，无失败、取消或跳过。保留 70 项功能和 245 个具名测试追溯。前端已构建，共用入口约 1.27 MB，仍有包体积告警。

设计 v208 保留 114 项原验收条件、29 条追溯、70 项参考和来源标记。92 VERIFIED、11 IN_PROGRESS、9 IMPLEMENTED、2 BLOCKED，仍有 22 项未验收。G05 仍缺部署模型、许可行情与逐家券商联调。G08 等待其他未验收项与严格完成检查。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(trading-library\.|strategy-|composition\.|research-allocation|library-monitoring|conversation-|personal-workspace|workspace-|account-selection|scope-|chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
