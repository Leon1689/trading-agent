import type { MessageKey } from '../shared/messages.ts';
import type { Translate } from '../shared/i18n.tsx';

export type Workspace = 'chat' | 'positions' | 'inbox';
export const workspaceNames = {
  chat: '对话',
  positions: '持仓简报',
  inbox: '收件箱',
} as const satisfies Record<Workspace, MessageKey>;

/** Navigation data only. No API, model, broker or account data is needed to search. */
export const destinations = {
  compare: { view: 'chat', hint: '选择一个问题，先编辑草稿。' },
  opportunities: { view: 'chat', hint: '打开线索，选择新闻或榜单，再进入研究或策略草稿。' },
  screen: { view: 'chat', hint: '选择一个问题，先编辑草稿。' },
  'task-research': { view: 'chat', hint: '在证券研究中填写标的，展开研究范围选择报表或历史价格。' },
  calendar: { view: 'chat', hint: '打开日历，选择日期、标的和时区。' },
  account: { view: 'positions', hint: '先选择账户，再核对快照与只读权限。' },
  exposure: { view: 'positions', hint: '打开敞口研究，按来源提供持仓与汇率。' },
  options: { view: 'chat', hint: '打开供应商查询，填写合约与筛选条件。' },
  'task-wheel': { view: 'chat', hint: '选择任务后核对输入和单位，手动运行。' },
  'task-csp': { view: 'chat', hint: '选择任务后核对输入和单位，手动运行。' },
  'task-valuation': { view: 'chat', hint: '选择任务后核对输入和单位，手动运行。' },
  library: { view: 'chat', hint: '打开资料与研究记录，选择文件、组合、策略版本或回测。' },
  'task-strategy': { view: 'chat', hint: '选择策略与组合设计，先预览，再决定是否保存。' },
  'task-backtest': { view: 'chat', hint: '选择任务后核对输入和单位，手动运行。' },
  compound: { view: 'chat', hint: '展开复利与现金流核对，填写计算条件。' },
  'task-prediction': { view: 'chat', hint: '选择预测市场任务，填写平台和事件条件。' },
  watchlist: { view: 'chat', hint: '打开研究收藏，核对平台和事件编号。' },
  monitor: { view: 'inbox', hint: '展开提醒与只读监控，选择提醒类型。' },
  notices: { view: 'inbox', hint: '在通知中心筛选或标读，保留设置单独预览。' },
  'task-order': { view: 'chat', hint: '先拟定订单，确认需到收件箱逐笔操作。' },
  orders: { view: 'inbox', hint: '在订单列表选择已有草案或订单，查看对应操作。' },
  simulation: { view: 'positions', hint: '展开本地模拟，在模拟账户中查看条件单。' },
  message: { view: 'chat', hint: '在输入区编辑问题，发送前核对授权。' },
  history: { view: 'chat', hint: '先选会话，再使用会话或消息中的对应操作。' },
  rename: { view: 'chat', hint: '先选会话，再使用会话或消息中的对应操作。' },
  search: { view: 'search', hint: '在统一搜索中输入关键词。私人历史需单独授权。' },
  pin: { view: 'chat', hint: '先选会话，再使用会话或消息中的对应操作。' },
  actions: { view: 'chat', hint: '先选会话，再使用会话或消息中的对应操作。' },
  attachment: { view: 'chat', hint: '输入区可附图。PDF、CSV 和文本从资料库导入。' },
  language: { view: 'settings', hint: '在个人设置中查看和修改，保存前核对范围。' },
  capabilities: { view: 'settings', hint: '在个人设置中查看和修改，保存前核对范围。' },
  profile: { view: 'settings', hint: '在个人设置中查看和修改，保存前核对范围。' },
  voice: { view: 'chat', hint: '输入区可听写，已有消息可朗读。移动访问说明在设置中。' },
  templates: { view: 'chat', hint: '展开模板，选择规则并逐项核对提议参数。' },
  strategies: { view: 'chat', hint: '先选会话，再使用会话或消息中的对应操作。' },
  brokers: { view: 'positions', hint: '查看券商支持范围。只读连接在设置中管理。' },
  consolidate: { view: 'positions', hint: '选择已保存的账户快照，核对币种和时点。' },
  privacy: { view: 'positions', hint: '核对当前金额显示状态，持仓可逐项展开。' },
  arena: { view: 'chat', hint: '打开本机榜单，筛选期间后可看详情或关注。' },
  overview: { view: 'chat', hint: '打开市场总览，手动选择范围并刷新。' },
  allocation: { view: 'positions', hint: '打开跨策略资金计划。监控状态在各策略详情中查看。' },
  memory: { view: 'chat', hint: '先选会话，再使用会话或消息中的对应操作。' },
  budget: { view: 'inbox', hint: '展开共享交易额度，先核对账户与资金单位。' },
} as const satisfies Record<string, { view: Workspace | 'search' | 'settings'; hint: MessageKey }>;
export type FeatureTarget = keyof typeof destinations;
export interface FeatureLink {
  id: string;
  area: Workspace;
  target: FeatureTarget;
  name: MessageKey;
  hint?: MessageKey;
}

// The area is the design's primary entry. A shortcut can go directly to a related workspace.
export const featureLinks: readonly FeatureLink[] = [
  { id: 'F01', area: 'chat', target: 'compare', name: '研究问题与对话起点' },
  { id: 'F02', area: 'chat', target: 'opportunities', name: '市场事件与机会卡' },
  { id: 'F03', area: 'chat', target: 'screen', name: '预置选股、热点与比较问题' },
  {
    id: 'F04',
    hint: '在证券研究中输入多个标的，核对报告期、币种和来源。',
    area: 'chat',
    target: 'task-research',
    name: '多只股票的财务与估值比较',
  },
  { id: 'F05', area: 'chat', target: 'task-research', name: '财报与基本面分析' },
  {
    id: 'F06',
    hint: '在证券研究中选择历史价格，查看图表及对应数据表。',
    area: 'chat',
    target: 'task-research',
    name: '证券图表与指标数据表',
  },
  {
    id: 'F07',
    hint: '打开线索，选择榜单和排序依据，再核对数据时间。',
    area: 'chat',
    target: 'opportunities',
    name: '活跃榜、涨幅榜与跌幅榜',
  },
  { id: 'F08', area: 'chat', target: 'task-research', name: '个股分析详情' },
  {
    id: 'F09',
    hint: '打开线索，按事件类别和关键词查找新闻，核对来源。',
    area: 'chat',
    target: 'opportunities',
    name: '公司、行业与宏观事件研究',
  },
  { id: 'F10', area: 'chat', target: 'calendar', name: '财报日历与时区' },
  {
    id: 'F11',
    hint: '选择账户和快照，查看简报。定期提醒在收件箱配置。',
    area: 'positions',
    target: 'account',
    name: '每日持仓简报与收益贡献',
  },
  { id: 'F12', area: 'positions', target: 'exposure', name: '持仓集中度与重复敞口' },
  { id: 'F13', area: 'positions', target: 'account', name: '现金、余额、持仓与成交' },
  {
    id: 'F14',
    hint: '展开期权查询，选择方向与到期范围。流动性筛选另需计算权限。',
    area: 'chat',
    target: 'options',
    name: '期权候选与到期查询',
  },
  {
    id: 'F15',
    hint: '展开期权查询，核对行情权限、来源时间和指标单位。',
    area: 'chat',
    target: 'options',
    name: '期权 IV、Greeks 与 OI',
  },
  {
    id: 'F16',
    hint: '选择 Wheel 任务。也可在持仓简报核对账户和账本归属。',
    area: 'chat',
    target: 'task-wheel',
    name: 'Wheel 个人成本与净 Delta',
  },
  { id: 'F17', area: 'chat', target: 'task-csp', name: '现金担保 Put 与 CSP 资金缺口' },
  { id: 'F18', area: 'chat', target: 'task-valuation', name: '期权理论价与 Black–Scholes' },
  {
    id: 'F19',
    hint: '打开资料库，导入并核对事件文件。核对不会写入账本。',
    area: 'chat',
    target: 'library',
    name: '导入事件、去重与净现金流',
  },
  {
    id: 'F20',
    hint: '资料库中可以回看文件。导出与回读报告请使用对应任务结果卡。',
    area: 'chat',
    target: 'library',
    name: '文件、报告导出与回读',
  },
  { id: 'F21', area: 'chat', target: 'task-strategy', name: '投资组合权重与预算' },
  { id: 'F22', area: 'chat', target: 'task-backtest', name: '多资产月度再平衡回测' },
  { id: 'F23', area: 'chat', target: 'compound', name: '复利、现金流与纠错' },
  {
    id: 'F24',
    hint: '在资料库选择研究组合，核对分享范围或预览跟踪差异。',
    area: 'chat',
    target: 'library',
    name: '组合分享与按比例跟踪',
  },
  { id: 'F25', area: 'chat', target: 'task-prediction', name: '预测市场研究' },
  { id: 'F26', area: 'chat', target: 'task-prediction', name: 'Polymarket 与 Kalshi 平台筛选' },
  { id: 'F27', area: 'chat', target: 'task-prediction', name: '预测事件、概率与结算条件' },
  { id: 'F28', area: 'chat', target: 'task-prediction', name: '结果价格、盘口与流动性' },
  { id: 'F29', area: 'chat', target: 'watchlist', name: '预测事件自选与刷新' },
  { id: 'F30', area: 'inbox', target: 'monitor', name: '价格、事件与预测提醒' },
  { id: 'F31', area: 'inbox', target: 'notices', name: '通知筛选、标读与保留' },
  { id: 'F32', area: 'chat', target: 'task-order', name: '订单拟定、预览与人工确认' },
  {
    id: 'F33',
    hint: '前往收件箱选择待确认草案，修改后须重新预览。',
    area: 'chat',
    target: 'orders',
    name: '修改待确认草案与核对差异',
  },
  {
    id: 'F34',
    hint: '前往持仓简报展开本地模拟。条件单能力受执行环境限制。',
    area: 'chat',
    target: 'simulation',
    name: '本地止盈止损、条件单与 OCO',
  },
  {
    id: 'F35',
    hint: '在收件箱选择订单，先核对最新状态和可用操作。',
    area: 'inbox',
    target: 'orders',
    name: '订单状态、撤单与替换跟踪',
  },
  { id: 'F36', area: 'chat', target: 'message', name: '多轮对话与追问' },
  { id: 'F37', area: 'chat', target: 'history', name: '历史轮次、重启与恢复' },
  { id: 'F38', area: 'chat', target: 'rename', name: '重命名会话' },
  { id: 'F39', area: 'chat', target: 'search', name: '搜索会话、策略与通知' },
  { id: 'F40', area: 'chat', target: 'pin', name: '置顶、归档或恢复会话' },
  { id: 'F41', area: 'chat', target: 'actions', name: '复制、编辑、反馈与分享消息' },
  { id: 'F42', area: 'chat', target: 'attachment', name: '上传图片与导入 PDF、CSV、文本' },
  { id: 'F43', area: 'chat', target: 'language', name: '界面语言、回复偏好与时区' },
  { id: 'F44', area: 'chat', target: 'capabilities', name: '个人版功能、配置与限额' },
  { id: 'F45', area: 'chat', target: 'profile', name: '个人资料、券商连接与数据维护' },
  { id: 'F46', area: 'chat', target: 'voice', name: '移动访问、语音输入与朗读' },
  {
    id: 'F47',
    hint: '选择策略与组合设计，描述需求，补齐缺少的参数。',
    area: 'chat',
    target: 'task-strategy',
    name: '策略需求与缺参澄清',
  },
  { id: 'F48', area: 'chat', target: 'task-strategy', name: '策略卡、保存与规则版本' },
  { id: 'F49', area: 'chat', target: 'templates', name: '四类事件与技术策略模板' },
  { id: 'F50', area: 'chat', target: 'templates', name: '信号频率、日历与执行时点' },
  { id: 'F51', area: 'chat', target: 'templates', name: '仓位上限、回撤暂停与恢复' },
  {
    id: 'F52',
    hint: '在资料库选择策略版本，查看监控状态与配额。监控不授权下单。',
    area: 'chat',
    target: 'library',
    name: '模拟监控、暂停与配额',
  },
  {
    id: 'F53',
    hint: '在资料库选择策略版本，核对回测条件或查看已有记录。',
    area: 'chat',
    target: 'library',
    name: '单策略历史回测与交易明细',
  },
  {
    id: 'F54',
    hint: '在资料库筛选活动或已归档策略，打开版本后核对修订。',
    area: 'chat',
    target: 'library',
    name: '策略修订、版本与归档',
  },
  { id: 'F55', area: 'chat', target: 'strategies', name: '当前会话关联策略' },
  {
    id: 'F56',
    area: 'positions',
    target: 'brokers',
    name: 'IBKR、RockFlow、moomoo、Webull 支持范围',
  },
  { id: 'F57', area: 'positions', target: 'account', name: '选择账户与核对环境' },
  { id: 'F58', area: 'positions', target: 'consolidate', name: '跨账户固定快照合并' },
  { id: 'F59', area: 'positions', target: 'privacy', name: '金额隐私与持仓展开' },
  { id: 'F60', area: 'chat', target: 'arena', name: '个人策略榜单与分页' },
  { id: 'F61', area: 'chat', target: 'arena', name: '策略详情、期间与回撤' },
  { id: 'F62', area: 'chat', target: 'arena', name: '关注与取消关注策略' },
  { id: 'F63', area: 'chat', target: 'overview', name: '市场时段、指数、利率与延迟' },
  { id: 'F64', area: 'chat', target: 'task-prediction', name: '预测成交热度与 24 小时异动' },
  { id: 'F65', area: 'chat', target: 'opportunities', name: '从事件或市场观点起草策略' },
  { id: 'F66', area: 'positions', target: 'allocation', name: '策略资金与暂停线' },
  {
    id: 'F67',
    hint: '在资金计划核对关联策略。监控额度可在设置的功能与限额中查看。',
    area: 'positions',
    target: 'allocation',
    name: '并行策略与监控额度',
  },
  { id: 'F68', area: 'positions', target: 'allocation', name: '跨策略权重与再平衡计划' },
  { id: 'F69', area: 'chat', target: 'memory', name: '跨会话偏好记忆管理' },
  {
    id: 'F70',
    hint: '前往收件箱展开共享交易额度。额度内的订单仍需逐笔确认。',
    area: 'positions',
    target: 'budget',
    name: '全策略资金、频率与执行限额',
  },
];
export const conversationTargets = new Set<FeatureTarget>([
  'history',
  'rename',
  'actions',
  'pin',
  'strategies',
  'memory',
]);
function plain(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s.,，、_·–—-]+/gu, '');
}
export function findFeatures(
  query: string,
  area: Workspace | 'all',
  t: Translate,
): readonly FeatureLink[] {
  const terms = query.trim().split(/\s+/u).map(plain).filter(Boolean);
  return featureLinks.filter((item) => {
    if (area !== 'all' && area !== item.area) return false;
    const d = destinations[item.target];
    const fields = [
      item.id,
      item.name,
      t(item.name),
      t(workspaceNames[item.area]),
      t(item.hint ?? d.hint),
    ].map(plain);
    return terms.every((term) => fields.some((field) => field.includes(term)));
  });
}
