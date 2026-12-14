# Market overview and source times

2026-12-08 · S124 · design v86

本批实现F63市场总览的只读接入和React入口，通过原有research_market任务组合查询，模型可见交易任务仍为10个。原版Pi能力、三主导航、独立权限和界面Human in the loop保持。

输入契约明确NASDAQ/NYSE、1至4个去重指数（^GSPC/^DJI/^IXIC/^VIX）以及可选、先后有序的最多90个日期利率区间。适配器只使用FMP固定GET路径/quote、/exchange-market-hours、/treasury-rates，采用原凭据引用/固定主机/响应限额/取消/节流；请求参数不能设置主机或密钥。组件独立失败时保留其余可核验数据，错误只显示公共代码，不回显来源错误正文或凭据；校验指数/交易所身份、重复和越界日期、数值/时区以及请求与结果范围一致性。

数据时点、日期、获取时间和订阅延迟分别保存。FMP响应未证实的延迟保持未知；没有用HTTP获取时间填行情时间，也没有根据本机时钟推算节假日或当前开市。显式来源延迟900秒时显示900秒，并与观测至获取的间隔分开；未来时点提示核对时钟。国债接口只给出的日期不补造日内时间或时区，利率原始单位尚未独立核验，原值展示，不除以100或代入Greeks/无风险利率计算。此边界待真实来源授权与单位核验后完善。

界面默认折叠，不自动请求；市场scope单独启用，显式刷新才查询。改变条件、关闭、切换会话或撤回市场权限会清除结果并取消在途等待；过期响应不能重新显示。市场数据卡也用于模型调用research_market后的结果，可导出JSON；不持有下单或审批端口。非法日期/重复指数拒绝，错误提示为用户可读中文。浏览器检查合成时段/指数/利率展开、900秒与未知延迟、导出、390px布局、条件改变清旧结果、撤权和未配置源；没有访问真实市场账户或付费API。

9项新行为与渲染测试及1304项全量通过；类型、分层、lint、格式和构建通过后安装，完整出版与安装目录检查另行留证。F63由TODO升为IMPLEMENTED，真实FMP账户权限、指数可用性、行情延迟与利率单位尚未验收；当前48 VERIFIED /58 IN_PROGRESS /3 IMPLEMENTED /5 TODO，66项仍未完整验收。114验收/29条追溯原文和70项BOBBY清单不变，未启用LIVE、未提交真实订单、未进行Git推送。

实现依据为2026-12-08读取的FMP官方接口说明和索引数据页，保存的是整理者摘要与已读范围，不是完整网页原文：
- https://site.financialmodelingprep.com/developer/docs/stable/exchange-market-hours ：交易所市场时段接口；主文档响应示例包含exchange/openingHour/closingHour/timezone/isMarketOpen，没有生效时点。
- https://site.financialmodelingprep.com/developer/docs/stable/treasury-rates ：国债期限利率接口；主文档示例是date与期限字段，90日区间约束。数值单位不因示例看似百分数而自动认定。
- https://site.financialmodelingprep.com/datasets/indexes ：指数数据入口，明确/quote?symbol=^GSPC示例。
- https://site.financialmodelingprep.com/developer/docs ：仅阅读上述相关接口参数/响应片段；并未通读整个网站。营销说明中的实时主张不作为本部署的数据授权证明。

Reproduce: `node --test packages/trading/test/market-overview.test.js apps/web/test/market-overview.test.js`, `npm test`, `npm run check`, `npm run build:web`. Browser tests use explicit synthetic provider fixtures or an unconfigured FMP source; no real account or credential is used.
