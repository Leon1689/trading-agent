# 共享读取期限与取消验收

## S194：共享读取期限与取消（2026-12-12）

共享ApiClient的GET读取现在覆盖响应头和JSON正文的30000ms期限，超时抛本地ReadTimeoutFailure/READ_TIMEOUT；外部AbortSignal即使遇到不合作运输也能结束等待。所有结束路径移除监听器与计时器，不自动重试。启动连接和bootstrap读取随effect清理取消，响应头/正文迟到时先检查取消，不能安装旧CSRF或让迟到401撤销新连接。写命令与SSE没有套用这项GET期限或新增自动重试，订单未知结果仍需查询核对。

本地超时错误按类型渲染简体/繁体/English，字典1609条；同码同文的服务器错误仍保留原文与trace，不按文本猜测翻译。8个新增测试覆盖忽略信号的运输、挂起原生Response正文、预取消与进行中取消、超时/取消的连接令牌、迟到401、计时清理和写命令不受GET期限影响。74专项、1848全量通过；先build:web，专项与全量顺序执行。

实际独立Pi/Hono/React应用仅把首个收件箱读取延迟40秒。首轮服务端于29996ms观察取消、40000ms才返回，旧结果未覆盖超时提示；英文390px界面宽390，截图已检查。首轮手动刷新后采集过早、仍处于Loading，不能单凭错误消失证明恢复完成，因此完整重跑超时后手动刷新，等待最终空态和所有Loading消失才记录恢复证据。两轮均无自动重试，手动刷新各新增一次读取；第二轮迟到旧结果同样不影响恢复的界面。退出清理私人界面，测试服务停止；账本、订单不变，供应商/真实网络/模型调用0。

该结果证明本地共享读取边界，不代表外部来源已联调或底层不合作运输物理终止；浏览器后台节流可能推迟期限回调。E06其余DTO/时区和完整契约、F31真实OS/远端与F43其他界面继续。66 VERIFIED、45 IN_PROGRESS、3 IMPLEMENTED，48项未完整；114原验收、29追溯、70BOBBY、独立权限与人工逐笔确认保持。

专项：node --test --test-concurrency=4 apps/web/test/client.test.js apps/web/test/language*.test.js apps/web/test/stream.test.js apps/web/test/turn-projection.test.js apps/web/test/desktop-delivery.test.js，74通过。全量既有11组node --test --test-concurrency=4，1848通过；先build:web再全量，专项与全量不并行。
