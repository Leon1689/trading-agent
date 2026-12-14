# Native data inventory and executable isolation evidence

2026-12-07 · S118 · design v80

本次继续复核G03与T06，保留114项验收及29条追溯。发现S117完整备份的已知目录集合漏掉独立原生入口默认使用的home-pi同级目录；Web原生会话的sessions/sessions-resources在主home内，两个入口不能混为一个目录。此前G03依据对默认原生目录覆盖判断过早，本版通过实际prepareNativeLaunch生成目录再备份/恢复的测试补齐，不改写S117原始快照或掩盖该遗漏。

backup自动纳入存在的默认home-pi为native-cli根，包括原生JSONL、settings、auth和其他资源原字节；如果已经用extra根包含该路径则不重复；符号链接、重名或重叠根关闭发布。自定义agentDir仍要求显式extra，不扫描任意目录。恢复仍只到全新data/home和data/native-cli，不改写配置、启动应用或激活认证。完整备份含认证数据，应私有保存；测试与知识库只保存合成夹具和源码/日志。

增加真实官方Pi CLI+stdio MCP+codemode的隔离反例：MCP子进程尝试读写合成私有审批文件、继承BROKER_SECRET和对回环假确认接口POST，均被阻止，文件字节不变、服务端请求计数为0；codemode调用不存在的confirm_order失败，tradeIntent数量保持0。合法的原生文件工具和10交易任务继续运行至正常结束。此用例的network授权为空；没有把它推广为所有显式网络授权组合都已验证。原原生清单用例实际观察17工具（10交易、四基础、MCP、codemode、测试扩展），未删除原生能力。

16项备份/迁移/启动专项及11项官方原生CLI专项通过，共27项；完整1243项回归、类型/分层/闭包/lint/格式/Web构建及实际安装后复验通过。原生测试使用合成模型和本地假目标，不调用真实模型或券商。T05/T06/G02仍IN_PROGRESS，完整跨能力/显式授权攻击面及真实PAPER交互仍待验证，不因这组反例升级整个权限验收。

当前44 VERIFIED /59 IN_PROGRESS /1 IMPLEMENTED /10 TODO，70项未完整验收，严格complete仍退出1。浏览器按既有指示暂缓，S111语音/PWA候选保持未安装；PAPER/DU、逐笔界面Human in the loop、独立文件/Shell/网络授权不变。没有用户真实数据备份、交易、浏览器接管或实际Git暂存/提交/推送。
