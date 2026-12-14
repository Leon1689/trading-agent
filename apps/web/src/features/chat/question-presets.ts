export type QuestionPreset = {
  id: string;
  title: string;
  description: string;
  question: string;
  accountContext?: boolean;
};

/** Questions only: no sample results, accepted financial defaults or execution capabilities. */
export const QUESTION_PRESETS = [
  {
    id: 'compare',
    title: '比较公司',
    description: '同期间的财务、估值与风险',
    question:
      '我想比较几家公司。先询问我证券代码、报告期间和关注点，再按同币种、同报告期间比较财务、估值与风险。列出原始来源、数据时点和缺项；口径不一致时分别呈现，不编造数据。',
  },
  {
    id: 'screen',
    title: '按条件选股',
    description: '先确定范围，再解释筛选依据',
    question:
      '帮我按条件选股。先确认市场、行业、时间范围、流动性和财务条件，再说明可用数据源、排序口径与筛选依据。不替我设置资金或风险上限；来源不支持的条件请明确说明。',
  },
  {
    id: 'events',
    title: '研究市场热点',
    description: '公司、宏观与行业事件',
    question:
      '我想研究市场热点。先确认市场、行业或标的以及日期范围，再区分公司、宏观与行业事件，列出发布时间、发生时间、来源和延迟；区分事实与观点，不把热点直接变成交易指令。',
  },
  {
    id: 'wheel',
    title: '核对 Wheel 持仓',
    description: '个人成本、覆盖与净 Delta',
    question:
      '帮我核对 Wheel 持仓。先确认账户、标的与数据快照，读取已授权账本和持仓，展示 N、P、Q、C=(N−P)/Q、可用覆盖股数和净 Delta，区分个人成本与券商税务成本。数值由确定性工具计算，列出缺项；未确认费用、乘数或投资参数先询问我。',
    accountContext: true,
  },
  {
    id: 'cc',
    title: '研究 CC 滚动',
    description: '比较持有、平仓和滚动',
    question:
      '帮我比较一笔 Covered Call 的持有、平仓与滚动方案。先确认账户、标的、旧合约、候选期限、费用和约束，分别列出回补与新开腿。按已确认成本严格检查 K>C 和股份覆盖，不预扣未来权利金，也不假定两腿同时成交；只研究，不提交订单。',
    accountContext: true,
  },
  {
    id: 'csp',
    title: '核对 CSP 资金',
    description: '现有与新增 Put 义务一起算',
    question:
      '帮我研究现金担保 Put。先确认账户、标的、现金口径、合约乘数、候选条件、费用和我接受的缓冲，合并所有既有及新增 Put 义务，避免重复扣减已预留现金。不用未来权利金、融资或未核实汇率放行；展示缺口与不操作方案，只研究不提交。',
    accountContext: true,
  },
  {
    id: 'strategy',
    title: '梳理策略想法',
    description: '先澄清规则，再形成未运行草案',
    question:
      '我想把一个投资想法整理成策略。先询问标的、入出场条件、预算、日期、交易日历、时区、费用、仓位上限与暂停规则，记录每项参数的来源。未接受的默认值不得生效；先只生成策略预览，不保存、不启动监控、不提交订单。',
  },
] as const satisfies readonly QuestionPreset[];

export function appendQuestionPreset(
  current: string,
  preset: QuestionPreset,
  accountId: string,
  copy?: { accountContext: string; tooLong: string },
): string {
  const context =
    preset.accountContext && accountId
      ? `\n${copy?.accountContext ?? `当前界面所选账户是 ${JSON.stringify(accountId)}；先核对权限和数据，不自动切换账户。`}`
      : '';
  const next = `${current}${current.trim() ? '\n\n' : ''}${preset.question}${context}`;
  if (next.length > 20_000)
    throw new Error(copy?.tooLong ?? '加入问题后超过20000字，请先缩短已有草稿。');
  return next;
}
