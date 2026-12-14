# 预测盘口精度与公开源验收

## 预测盘口精确数值与双平台公开源验收（S187，2026-12-12）

v148继续预测市场需求。盘口价格、数量、排序、最优价、价差及Kalshi二元互补改为明确十进制字符串与28位定点BigInt计算；不先经Number比较。拒绝十六进制、指数形式字符串、空白、负数、超范围/精度、不安全数字身份、精确重复价和交叉盘口。价格限制0–1，数量最多10^12、28位小数；零量剔除不创造报价。输入不原地修改，持久结果与来源使用同一精确边界，页面原样显示规范化十进制。Gamma其他统计量和历史价格窗口仍沿原约束，不宣称全部供应商数值已精确化。

只读传输在固定CLOB /book和Kalshi /orderbook路径保留原JSON数字词法，避免进入适配器前已被IEEE数值舍入；运行环境不能提供词法时拒绝该输入。直接数字输入只在已有数值的有限范围内规范化，不能恢复上游已丢精度。元数据概率严格校验后保留原字符串，包括0.5600；盘口规范化可移除无意义尾零，不改变数值。1e-18价差和接近10^12的28位小数数量由合成回归证明，不冒充真实市场报价精度。

真实公开读取暴露并修复两处问题。Polymarket历史身份/窗口不可用时原先生成window:undefined，严格任务JSON契约把整页拒绝，页面仅显示DATA_UNAVAILABLE；改为真正省略可选字段，保留可用事件和逐项未知，不放宽任务JSON/凭据检查。新增真实适配器→任务入口反例覆盖身份错配、源失败、空历史和过时历史，一条失败不影响另一条合法结果；历史曾存在后失效时也清除旧窗口。Kalshi可能为Yes/No提供相同副标题，新增明确Yes/No前缀并保留源副标题及原始字段；两结果继续按平台/市场ID/索引/标签逐次核对，旧引用不悄悄换结果。

手动预测任务增加明确1–100事件数量输入，仍受部署数据源上限约束；旧无数量输入保持10。盘口每侧10档分页，独立横向滚动、键盘焦点和完整数值不折行，整页不横溢。不增加第11个模型任务或任意URL入口，不添加钱包、签名、下注或账户端口。

官方技术依据经ego-browser读取Kalshi get-market-orderbook/get-markets和Polymarket get-order-book页面，仅保存自写事实摘要和URL。Kalshi返回两结果买盘，卖盘按相反结果的1−价格换算；Polymarket返回所选token的独立买卖盘。旧Polymarket文档链接404后从官方索引找到新路径，失败也保留。CLOB文档只说明timestamp字符串，本次未确认通用单位；现有13位毫秒处理和实际源/本机时钟差仍是限制，不称实时价格保证。

公开读取全部为无凭据、固定主机GET。直接接口采集先取得Polymarket 559651双结果；Kalshi首批组合事件详情404（后续页面重试已可读取，不称持续故障），另以官方mve_filter=exclude作诊断发现普通二元事件，再通过正常适配器读取双边盘口。诊断筛选未悄悄改成应用默认，原列表仍保留组合事件。独立Pi/Hono/React应用用真实公开传输，手动选择Polymarket/Kalshi、返回数量2，分别保留来源和ID；界面经收藏固定引用进入Kalshi普通事件，不伪造数据或绕过来源失败。

真实界面验收：Polymarket Yes取得4档买盘/134档卖盘，卖盘翻至11–20，切No后为134档买盘/4档卖盘，选定引用与盘口一起变化。Kalshi普通事件Yes/No各15档双边盘口，方向前缀不同、数量与互补依据保留，买盘翻至11–15；另一组合事件双边为空时最佳价/价差保持未知，并显示不能推断成交价。每个记录都显示原始事件HTTPS来源链接、数据源和获取时间；Kalshi源盘口时点仍未知。390px页面client/scroll均390，盘口区域326px/内容620px，键盘右移29px且焦点可见；截图已检查。真实导出JSON保存完整15+15档、精确字符串和缺项，未因页面分页截断。

新增9项测试，最终58专项、1814全量通过。首轮精度测试因错误格式触发父级BigInt异常，补父级防护；首轮全量1812中1项因元数据尾零被规范化不符旧约定，改为校验后保留原元数据字符串；真实界面再发现可选字段和同名副标题问题后补回归，最终全量对应最后逻辑版本。构建、完整check与设计审计通过；check:complete仍退出1，不能宣称整体完成。

F26按原acceptance逐句复核后升VERIFIED：显式平台适配切换由两家真实公开GET与浏览器证明；同标题不同平台不合并由既有S138上下文/筛选反例和最终回归证明；未配置、真实源失败/缺项明确且无合成回退由提供者和任务测试、实际采集记录证明。验收只涵盖这一原条件，不把本页筛选称全市场搜索或完整市场分页。F27模型事实/观点质量、F28全部流动性/时点口径、F64统计成交单位和完整窗口继续IN_PROGRESS。

114原验收及29条追溯保持，70BOBBY来源评级保持、仅F26工程状态同步。当前66 VERIFIED /45 IN_PROGRESS /3 IMPLEMENTED /0 TODO，48项未完整。所有运行使用独立目录与空凭据环境，无真实模型、券商请求或订单；公开盘口仅用于技术验收，不构成投资判断。原生Pi与独立人工订单确认保持，实际Git不暂存、提交或推送。

界面关闭选定研究与撤销predict均清除相应卡片；撤销是在公开读取服务停止后进行的本地界面清理，不能当作在途取消的新增证明（已有S138反例继续覆盖）。另启真实适配器但禁用predict配置，页面明确UNCONFIGURED且0网络请求，未展示示例卡片；退出后回到认证提示、卡片与深度均0。四次独立验收服务已停止，账本和订单均与各自开始状态一致；只在隔离研究收藏保存1条及2条固定公共引用。公开UI三轮共38次GET，其中1次未取得响应；直接采集18次，保留404与失败原貌，不将所有请求说成成功。

定向命令：node --test --test-concurrency=4 packages/trading/test/prediction-depth-precision.test.js packages/trading/test/broker-prediction-adapters.test.js packages/trading/test/providers.test.js apps/web/test/prediction-view.test.js packages/trading/test/prediction-context.test.js apps/web/test/prediction-context.test.js apps/web/test/task-input.test.js packages/trading/test/prediction-price-window.test.js。全量既有11组node --test --test-concurrency=4。check、build:web、check:design通过；check:complete退出1。

F26逐句证据：明确切换对应两家固定GET适配与browser-kalshi-switch/browser-polymarket-yes；同名独立对应S138与apps/web/test/prediction-context.test.js；无源显式不可用对应browser-unconfigured和providers.test.js。真实模型质量、完整流动性单位和统计窗口不属于本次通过范围。
