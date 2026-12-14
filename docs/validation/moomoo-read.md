# S176 validation: moomoo read and broker support

## moomoo只读接入与多券商能力边界（S176，2026-12-11）

v137推进F56：新增moomoo官方REST只读适配，沿既有broker.accounts/broker.snapshot和账户/简报服务接入，不新增模型工具。固定HTTPS主机与账户列表、持仓、资金三个GET路径；令牌仅通过部署环境变量引用，配置明确原始账户白名单及资金展示币种，不在请求中接受URL/凭据/账户范围覆盖。没有执行OAuth注册、授权、换取/刷新令牌或真实账户查询。JSON uint64账户ID按原始数字文本保留，不经过丢失精度的Number；对外使用MOOMOO-前缀，IBKR既有身份保持，配置交叉冲突拒绝。跨券商列表独立读取、部分来源失败明确标记，快照按确切白名单路由且不回退到其他券商。

账户响应保留证券实体、市场代码及账户类型；环境不按代码/前缀推断。FUTUJP与含子账户的账户暂拒绝快照，待明确资产类别/子账户处理。持仓保留来源代码、原始数量/市值与成本有效性；仅明确LONG且非负的数量/市值进入标准列，SHORT符号未验证保持未知。重复合约身份即使超出展示限额也拒绝，截断标记不完整。原生币种现金和资金展示币种汇总分离，空值不填0，结算现金/CSP可用资金/FX观察时点/期权乘数/估值时点未知。未请求订单/成交、费用或公司行动，不伪装完整对账。

既有持久只读门控覆盖IBKR与moomoo全部broker读取，配置指纹加入moomoo账户/令牌引用/资金币种；保持历史存储键，旧IBKR身份和独立PAPER执行不变。断开拒绝新读取并丢弃过期结果；不是Gateway退出、OAuth撤销、删除历史或撤单。设置提示三语同步。持仓与设置新增四券商能力说明，配置不作为认证证据；IBKR/moomoo已有只读代码，RockFlow/Webull保留PLANNED/BLOCKED，官方地区/权限与用户未验证事项分开。RockFlow官方MCP无独立只读授权且含交易工具，后续须先建立宿主只读白名单和身份契约；Webull签名/完整响应适配仍待，不安装泛化交易MCP绕过边界。

68专项/1742全量、13新增测试通过；覆盖超安全整数身份、精确十进制、固定GET/凭据遮蔽、无授权/非法ID/写路径拒绝、重复身份/缺项/JP拒绝、截断、跨源部分失败、实际Hono配置投影/账户/权限与断开、持久门控及React说明。初次全量1741通过/1失败为旧语言测试仍匹配仅IBKR提示，按多券商文案修正后全部通过。首次390px发现长来源限制代码撑宽至485px，改可读说明与换行后文档宽390。

独立应用以生产moomoo适配器注入明确合成HTTP，界面沿外部适配路径显示mode=live，但不代表真实连接或LIVE账户。浏览器保留18位账户ID，US.AAPL 10.5股、市值2100.00USD、原始成本180.125，HKD1560.00/USD500.00现金及MYR未知；来源时点/环境未知，跨账户总额不计算。撤销许可移除结果，设置断开后账户页显示拒绝，人工重新连接保存版本2，退出清私人DOM。四券商说明可从持仓入口查看，未配置/未实现保持BLOCKED；390px表格区域326px、表宽560px可内部滚动，截图已检视。最终轮8次合成GET，0真实外部/模型/订单，1固定快照，账本不变，测试服务停止。

F56从TODO改为IN_PROGRESS，仅表示已有实际适配与UI路径，RockFlow/Webull实现、逐家真实连接/地区/权限和可信环境仍待。F45/F57/F58及其余验收不自动升级。114原验收、29追溯、70BOBBY、Pi原生与10任务保持：65 VERIFIED /46 IN_PROGRESS /3 IMPLEMENTED /0 TODO，49未完整。


Executed: targeted Node tests for moomoo, providers, transport, accounts, read gate, Hono capabilities and React/language; full repository Node test list at concurrency 4. No skipped or cancelled tests. Build before full tests. Source adapter is exercised with synthetic HTTP only; authenticated real account tests remain unverified. Browser screenshots and safe-state evidence archived in the knowledge base. Initial language assertion and mobile overflow failures are retained with the corrected results.
