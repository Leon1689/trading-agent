# 桌面提醒读取超时与停止验收

## S193：桌面提醒读取超时与停止（2026-12-12）

按F31逐句复核通知未读/标读/筛选/保留/隐私及投递边界，发现桌面身份feed不返回时会无限等待，状态停在STARTING或ACTIVE、无法安排后续轮询。DesktopDelivery现为基线和每次轮询设置30000ms读取期限；超时中止信号、停止并关闭现存通知句柄，显示READ_TIMEOUT，不自动重试、补发或转用其他通道。停止同样能结束忽略取消信号的运输等待；迟到成功/失败仍被观察并按代次隔离，不覆盖后续手动启用状态。成功、失败和停止均清理期限计时器，正常轮询频率仍30秒。

React三语说明区分读取失败与超时，提示先核对收件箱/连接再手动启用，并披露后台节流可能延迟超时提示。新增2个文案键、总1608；不把显示尝试当OS送达，不增加自动权限、后台推送、订单或模型端口。OS权限请求本身仍等用户选择，不以读取期限自动处理浏览器权限。

38专项/1840全量通过，新增4个行为测试：忽略AbortSignal的基线超时、轮询超时/关闭句柄/不重试、立即停止/迟到结果、所有完成分支计时清理。既有只读feed隐私/权限、保留事务、归档恢复与多语言检查通过；先build:web再全量，专项与全量顺序执行。

浏览器证据分开：隔离夹具运行实际DesktopDelivery与NotificationDelivery组件，虚拟权限/身份源/显示端口，真实浏览器计时30004ms后进入READ_TIMEOUT；手动恢复不追发旧结果，只对后续新身份记录1次合成展示，再停止取消挂起轮询并关闭句柄。繁体390px无横向溢出，截图已检查。该夹具不申请OS权限、不发送真实系统通知或网络请求，不冒充系统投递。

独立实际Pi/Hono/React应用使用3条合成通知：隐藏后私人标题正文不在DOM，手动标读1条、保存7天规则、预览后只归档1条旧已读、恢复该条、未读筛选仅余原未读记录。最终3条通知全部保留且未归档，账本和订单不变，真实浏览器权限始终default；未申请OS权限。供应商/真实网络/模型调用0，退出清理私人界面。两测试服务均已停止；Vite夹具收到SIGTERM退出143并核对PID不存在，实际应用正常退出。夹具最初HTML根目录与jsx-dev-runtime解析配置错误已纠正后再验收，没有改动产品配置。

F31仍进行中，真实OS送达与远端推送未验收；E06其余契约/超时与F43其他界面继续。当前66 VERIFIED、45 IN_PROGRESS、3 IMPLEMENTED，48项未完整；114原验收、29追溯、70BOBBY来源/工程状态及独立人工确认保持。

专项：node --test --test-concurrency=4 apps/web/test/desktop-delivery.test.js apps/web/test/language.test.js apps/web/test/display-preferences.test.js apps/api/test/composition.test.js packages/trading/test/notification-retention.test.js，38通过。全量既有11组node --test --test-concurrency=4，1840通过；先build:web再全量，专项与全量不并行。
