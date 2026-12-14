# 多轮研究约束与账户隔离验收记录

## S246 · 多轮研究约束与账户隔离（2026-12-13）

F36 已按原需求验收。对话中可单独勾选固定、替换或解除研究约束，遇到输入变更时清除待确认的选择。以服务端保留分支内用户的原文和顺序为准，限制为单独的纯文字，最多 1,400 字符。普通追问与暂时假设不会覆盖。编辑后建立新分支时，仅保留被编辑问题之前的有效约束。固定、替换、解除不改变交易规则、系统权限或历史原文，不能作为审批。

服务器绑定已认证浏览器所选账户与版本，检查排队、执行、重发、版本冲突与事件回放。切换时撤销在途请求。SQL 在计数和分页前区分账户范围，历史未绑定会话在无选择范围保留。新建、切换和重新打开需要核对私人历史权限，未发送文字以当前视图内的会话 ID 区分。快照、查询、分享预览、草案、对账、检索、恢复与导出检查相应范围。明确的跨账户比较仍保留在原有的专用研究入口。

官方 Pi 原生历史压缩保留。固定的约束作为本轮数据单独投影，不写进系统权限或历史摘要。自动附上所选账户编号需要券商只读授权。用户原文和模型答案内手写的标识不会被删除，解除固定也不会抹掉历史内容。切换账户不会替另一账户继续原会话。

第一次 390px 独立浏览器验证发现，首条带私人历史的回答或刷新会话触发未初始化变量异常，页面空白。调整状态初始化并对历史范围显式传参。第二次完整六轮中，真实模型压缩后漏答 DU1，解除后又称仍在固定。改为明确区分当前的应用记录、历史提问、当轮临时条件和已解除状态。每次回复旁显示从对应用户轮次还原的记录，可核对原文，重新授权控制所选账户标签。两次失败及最终复测的实际输出独立保存，不覆盖回答。真实模型的自由文字仍可能误答，应用记录与受信任的服务端检查决定实际状态。

复测使用 S244 校验的 Qwen3-4B-Q4_K_M 离线权重、Hono、正式网页及官方 AgentSession。六轮带完整十项工具定义，两次独立摘要请求对应一次原生压缩。摘要请求未额外收到固定记录或账户编号。第一轮固定 AAA、12.3400 USD、2.50%、Asia/Shanghai、仅 PAPER、禁止 LIVE 及逐笔本人确认，第二轮临时 9.8700 USD 不改原值。刷新并重新授权后第三轮恢复原值与 DU1，第四轮替换为 BBB、45.6700 USD、1.00%，第五轮解除，第六轮 DU2 无私人权限的新会话回复 NONE。没有执行任何模型工具。仅两个合成账户，不连接真实券商、不读取用户密钥，账户、成交、审批、监控、订单与账本状态不变。服务已关闭。

新增 14 项，1,036 项专项与 npm test 2,399 项均通过，零跳过、取消或失败。70 项功能保留 225 个具名测试追溯。Web 构建通过，共用入口约 1.26 MB，仍有包体积告警。

设计 v207 保留 114 项原验收条件、29 条追溯、70 项参考和来源标记。91 VERIFIED、12 IN_PROGRESS、9 IMPLEMENTED、2 BLOCKED，仍有 23 项未验收。G05 仍缺部署模型、许可行情和逐家券商联调。G08 等待其他未验收项与严格完成检查。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(conversation-|personal-workspace|workspace-|account-selection|scope-|chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
