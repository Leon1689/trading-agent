# 多语言对话与跨会话偏好实测验收记录

## S245 · 多语言对话与跨会话偏好实测（2026-12-13）

沿用 S244 校验过的离线 Qwen3-4B-Q4_K_M 和回环服务。浏览器访问独立的正式 Web 前端、Hono、Pi AgentSession 与十项工具，使用合成研究样本。实际模型传输经过 SDK，未读取用户密钥、启用券商连接或下单。没有用离线样本代替部署验收。

F43 已按原需求验收。界面设置为简体、繁体和英文，本轮用户明确要求优先；若无配置按提问语言回答。目标语言与原文标识只附在当轮，问题和历史文字不改写。交易模式、方向、数值、时区和截止文案接受跨语言检查。对期权演练，最晚截止可等于到期日 UTC 零点，到了截止时刻禁止触发。覆盖相差一毫秒的边界。时间显示采用已保存的 IANA 时区，保留 ISO 原文并标明偏移。纽约秋季回拨的两个相同钟面时刻可区分。无时区的旧记录保留原文。

首次真实验证时，保存英文仍回答中文且遗漏证券代码，简体输出误译 PAPER、USD 与时区，繁体输出混用简体，临时要求英文也有代码缺失。该轮传输把系统提示合并在开头，早期提取器未能读取合并后的偏好字段。保留这四个失败样本。改为仅在明确支持中途系统消息的本地适配器保留提示位置。再次测试发现直接列出字面值会丢失风险条件，还出现擅自补充评级、繁简混用、遗漏币种等问题。五次中间实验共 16 条回复，均保存其原始文字与版本。补入逐轮语言提醒、交易词汇、缩写和相邻金额与币种保护，工具结果顺序与原生压缩保持。最终独立七次问答使用原有问题。四组语言测试同时保留 AAA、12.3400、USD、Asia/Shanghai、PAPER、LIVE 以及禁用 LIVE 与逐笔本人确认条件。

额外接入原文核对，对明确的转述请求最多取 32 个不同标识或数值，提示部分许可或禁止关系、人工确认要求、无出处评级和字面值差异。保留可查看的模型原文。回放全部 30 条原始答案，11 条触发提示。真实网页抽查四条差异和四条符合样本的回答，三个语言版本在 390px 下可用，旧回复未重写。该检查有词法和文本范围限制，不能保证任意自然语言结论正确或发现全部混写，复制和朗读依然使用模型原文。

F69 已按原需求验收。未单独允许私人研究时不读取偏好库。授权后可看来源、版本、编辑、删除，折叠编辑区后仍能核对并移除一次选择。撤销权限、修改或删除使选择失效。发送前消耗当轮选择，不自动带到新会话。正式推理请求内只有已授权偏好的类别、文字与版本，未含来源备注、条目标识或保存时间。版本 1 返回 FOREST_61，版本 2 按用户当前要求仅回复 BLUE_37，删除到版本 3 后新会话仅回复 EMPTY。旧历史不随偏好删除而改写。无偏好的五次最终模型请求均未携带已保存的标签或来源备注。

具名测试追溯覆盖独立应用测试目录，通过文件与名称校验，保留反例。70 项参考共 211 个具名测试。Vite 构建通过，共用入口约 1.26 MB，保留包体积告警。 新增 11 项回归，986 项专项和 npm test 全部 2,385 项通过，均无跳过或取消。保留最初的时间显示断言失败和修复记录。初始断言依赖偏移和时刻的文字顺序，修正为按当地语言的格式分别核对值与偏移量。

设计 v206 保留原有 114 项验收条件、29 条追溯、全部 70 项参考与来源标记。90 VERIFIED、13 IN_PROGRESS、9 IMPLEMENTED、2 BLOCKED，仍有 24 项未验收。G05 的部署模型、许可行情和逐家券商仍需真实配置。G08 等待其余功能和严格完成检查。
### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(chat-|language|order-study|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-|notification-|preferences|research-memory|configuration|order-|multi-broker-|application-|settings-|turn-|static-|account-|web-)')
npm test
```
