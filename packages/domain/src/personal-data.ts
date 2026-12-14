export const personalDataFields = {
  PROFILE: ['displayName', 'bio'],
  DISPLAY: ['language', 'timezone'],
  RESEARCH_MEMORY: ['entries'],
} as const;
export const retainedPersonalData = [
  '实际账本、历史、更正与成交/交割证据',
  '订单、审批、账户快照、风险配置及不可变审计',
  '对话/原生会话、附件、策略、报告、通知和已导出文件',
  '连接配置、凭据、备份和本页未列出的字段',
] as const;
export const personalDataDefaults = {
  PROFILE: { displayName: '个人研究者', bio: '' },
  DISPLAY: { language: 'zh', timezone: 'Asia/Shanghai' },
  RESEARCH_MEMORY: { entries: [] },
} as const;
