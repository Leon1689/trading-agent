# S177 validation: Webull read adapter

## Webull只读接入与签名边界（S177，2026-12-11）

v138继续F56：新增Webull官方REST账户/持仓/余额三个固定GET适配，与IBKR/moomoo共用账户白名单路由和持久只读门控。明确PRODUCTION/SANDBOX配置及WEBULL-P-/WEBULL-S-账户命名空间，环境前缀不作为已验证PAPER/LIVE证明。App Key/Secret及可选2FA令牌仅通过环境变量引用；签名在排队结束后生成新UTC时点与nonce，HMAC-SHA256与官方公开示例逐字节比对通过，App Secret不发送。官方端点模板和专门认证文档存在App Secret请求头/旧算法冲突，遵循专门认证文档并保留冲突。未执行账户申请、授权、换取/刷新令牌、真实券商请求或订单。

原始账户ID限制1–31位字母数字/连字符，不截断、猜首个账户或跨环境回退。账户/持仓ID及币种重复拒绝，展示截断仍标不完整；精确字符串科学计数法展开后最多32整数位/24小数位，缺失为空而不是0。协议版本1.0等公共头不参与凭据脱敏匹配，防止误改金额，凭据回显仍脱敏。单股票数量可显示，期权/组合腿保留来源观测而不猜股数/乘数；逐仓市值、估值时点、跨券商合约身份、CSP可用现金与FX时点保持未知。来源持仓均不使用价格乘数量制造市值；分币种现金与汇总字段分离，不自动过账。

配置指纹加入Webull端点、账户与凭据引用，断开覆盖全部broker读取；原PAPER授权与Pi10任务不变。原生沙箱增加单个依赖契约的literal读取许可，无目录/网络/密钥授权扩张。四券商能力视图将Webull从规划改为已有只读适配，配置只显示CONFIGURED_UNVERIFIED，实际地区/权限/环境未验证。RockFlow仍规划；F56保持IN_PROGRESS，其余状态不升级。

76专项/1755全量、13新增测试通过；覆盖官方签名向量、固定GET/秘密不发送、排队后签名/取消、生产沙箱隔离、2FA缺省与401无重试、科学计数法/空值/异常、组合腿、重复身份/截断、三券商路由与部分失败、持久门控、实际Hono与React。首轮全量1735通过/20失败定位为新契约未加入原生沙箱精确依赖清单，补齐两个宿主入口后1755全部通过；失败日志保留。构建在全量测试之前完成。

独立Hono/React应用使用正式Webull适配代码和明确合成HTTP，mode=live仅表示走外部适配代码路径，不证明真实连接或LIVE账户。浏览器显示AAPL10.5、原始成本180.125、USD现金1050/HKD1560，市值/来源时点未提供、环境UNKNOWN、汇总不可用。撤销读取许可清除结果；全局断开后返回BROKER_READ_DISCONNECTED，人工重连核对白名单并保存版本2，退出清除私人DOM。390px页面和券商卡均无横向溢出，持仓表区域326/内容560可独立滚动，截图已检视。0真实外部/模型/订单、1快照、账本不变，测试服务停止。最终合成GET次数见浏览器证据。

114原验收、29追溯、70BOBBY保持，65 VERIFIED /46 IN_PROGRESS /3 IMPLEMENTED /0 TODO，49未完整。真实连接/逐家地区权限、RockFlow及其他原验收继续；局部只读适配不能替代完整外部验收。


Executed targeted Node tests for Webull/moomoo/providers/transport/accounts/gate/Hono/React/language; full repository list at concurrency 4. No skipped/cancelled tests. Public signature vector only, no order I/O. Synthetic HTTP browser evidence and initial regression failures retained in knowledge-base archive.
