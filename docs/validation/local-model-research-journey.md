# 本地真实模型研究链路与同期间比较验收验收记录

## S244 · 本地真实模型研究链路与同期间比较验收（2026-12-13）

2026-12-13 使用 [Apple 官方的可用性属性](https://developer.apple.com/documentation/foundationmodels/systemlanguagemodel/availability-swift.property) 只读检查本机系统模型，返回 appleIntelligenceNotEnabled，未修改系统设置。改用 [Qwen 官方 Qwen3-4B-GGUF](https://huggingface.co/Qwen/Qwen3-4B-GGUF) 的 Q4_K_M 文件，固定版本 bc640142c66e1fdd12af0bd68f40445458f3869b，与 [llama.cpp b13171 官方发行](https://github.com/ggml-org/llama.cpp/releases/tag/b13171) 的 macOS arm64 包。启动参数参照 [llama-server 文档](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md) 并经本地帮助核实。命令行独立验证使用 `node scripts/validate-local-research.mjs <llama-server绝对路径> <本地二进制SHA256> <权重绝对路径>`。命令不会下载依赖、读取个人配置或将本地模型注册到正式目录。模型文件、引擎与临时认证均不进入仓库或知识库。

验证器复用正式宿主的 Pi AgentSession、SessionManager、工具注册、权限和原始执行校验。临时引擎仅监听回环地址，逐次随机认证并禁用管理界面、MCP 转发和远程模型下载。只为本地验证提供固定模型与 20 分钟上限，常规部署仍使用原先的目录和超时。官方 SDK 与服务端执行保留原始严格契约。遇到 [llama.cpp 的语法生成限制](https://github.com/ggml-org/llama.cpp/blob/b13171/grammars/README.md) 时，仅在本地验证请求中把大于 16 的最大长度和元素数写入对应字段的说明，长或非末尾锚定的正则逐工具去重并在说明列出。原始输入、强制字段、字段名及 10 个任务保留。执行端另验超长输入和畸形标识，不能依赖模型自检。

最初大数组和文本规则触发 HTTP 400，随后 6 分钟上限在读取工具说明阶段到期。调整本地验证器后，命令行与页面同时排队又出现一次未收到响应头的 PROVIDER_ERROR。页面只允许查看已存事件，未自行重发请求。保留初次结果和重试记录，改为串行验证。

命令行自然语言样例最初出现 4 次模型请求，记录到的实际工具执行为 0。手动终止后记 CANCELLED。独立样例改为给出完整合成查询参数，只允许一次工具执行和两次模型请求。使用空的首条 system 消息承载固定的 Qwen 工具说明，原有系统策略、用户问题和工具消息按顺序保留在后。[本地前缀复用说明](https://github.com/ggml-org/llama.cpp/blob/b13171/tools/server/README.md) 记录了重复输入的缓存机制和非逐位复现限制。脚本检查工具输出，生成文字另行对照，不把提示中的合成数据写成实际市场估值。

真实模型第一次完整对比两家合成公司，调用一次 research_market，实际读取两份合成财报。六个结果及 BBB 流动比率不足 1 的说明正确，但额外将市盈率解释为 EPS 与股价，本次并未输入这两项。另一轮在浏览器仅附 S243 三份 10-K 回放和同一时点的假设市值，九个指定比率与三个申报编号均能对照。模型仍把 META 的 0.338401 归给负债合计缺项的 AMZN。保留这两次原文及独立失败记录。

任务现在显式提供十项计算式，接收方按原始值复算。附件按发行人列出缺项。旧记录重开后识别九个明确匹配和一个冲突，简体、繁体和 English 均提示 AMZN 缺项与 META 来源，390 像素无横向溢出。初始折叠模型原文，展开逐字一致。复制、朗读仍用原文，界面先作提示。先核对同轮、同一家公司、明确指标代码与六位小数，不自动推断混合行、百分数、近似数和自由文字，也不重新抓取外部数据。

复测先运行双公司样例，原生模型两次请求，执行一次研究任务。六个比值、BBB 流动性风险与 valuation.marketCap / netIncome 公式正确。随后在浏览器开启新会话，GOOGL、META、AMZN 的净利率、假设市盈率、流动比率和三个申报编号分别与独立 Decimal 计算和 S243 原始记录一致。AMZN 缺项与 PaymentsToAcquireProductiveAssets 口径说明正确。核对器起初漏掉加粗公司标题，补入该形式后对同一原文识别九个数值。命令行自启动后约 13 分 39 秒完成，网页首次回答在引擎已加载时约 201 秒。均为单机、单次观测，未验收正式服务延迟。

追加一轮询问市值来源，模型指出用户假设市值和净利润，但没有完整回答能否当作实际报价，又把三家 netMargin 都写成 operatingIncome / revenue。程序定义为 netIncome / revenue。对明确提及上一轮附件且紧邻原问答的输入，增设三语公式差异与可展开计算式。对两轮原始文字复算，第二轮九个引用正确、三处公式冲突。重启后检查两段真实会话，三处公式冲突和早先一处跨发行人错引均显示，未新增推理或数据读取，人工可展开完整原文。核对器只处理支持的明确格式，不评价其余自然语言的正确性。F04 验收以可追溯的比较表、错误标记与上述复测为据，投资判断仍需核查原始披露。

本批 24 次 S243 归档 JSON 读取均与原哈希对应。最终两轮浏览器追问复用同一原生会话，各调用一次真实模型，均未调用任务工具。三组实验前后订单、成交、审批、账户、监控与账本一致。S230–S243 的 15 条近期能力同步更新覆盖表文字，保留历史版本。

新增 9 项本地模型验证和 10 项公式与引用测试。早期并行运行推理和工程回归时，原生四工具与交易计算联合用例超过原有 30 秒。停下推理后单独复测 2.85 秒，第一轮 801 项专项与 2,364 项全量通过。加入核对后 808 项专项与 2,371 项全量通过。最终 811 项专项与 2,374 项全量通过，未改超时，未跳过或取消。版本 v205 的 114 项验收条件、29 条追溯和 70 项参考保持。88 VERIFIED、15 IN_PROGRESS、9 IMPLEMENTED、2 BLOCKED，共 26 项待验收。

G05 补入真实本地模型结果，仍需正式部署模型、获许可行情与各券商连接验收。G08 依赖剩余项和严格完成检查。两项保留 BLOCKED。未读取个人密钥、访问真实账户、提交订单或授权交易。

### 复核命令

```sh
node --test --test-concurrency=4 $(find packages/trading/test apps/api/test apps/web/test apps/trading-agent/test -name '*.test.js' | grep -E '/(chat-|local-research|pi-session-|pi-model|pi-runtime|native-|session-|deployment-config|runtime-|task|strategy-rules|research-memory|computer-|permissions|model-|files|file-|provider-|providers|filing|scopes-|data-|trading-tasks|task-|security-review|integration-capabilities|broker-read|research-|financial-|history-|market-|opportunity-|api\.test|language-|portfolio-|earnings-|technical-|service-composition|prediction-|news-|evidence-|account-risk|option-|sources-|auth|privacy-)')
node --test --test-concurrency=4 packages/ledger/test/*.test.js packages/trading/test/*.test.js apps/trading-agent/test/*.test.js scripts/check-agent-design.test.mjs scripts/check-architecture.test.mjs scripts/check-publication.test.mjs scripts/package-trading.test.mjs apps/api/test/*.test.js apps/web/test/*.test.js scripts/check-runtime-boundaries.test.mjs scripts/check-feature-traces.test.mjs
```
