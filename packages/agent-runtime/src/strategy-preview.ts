/** Never interpolate free text. Only the authenticated host can choose this
 * preview path. It leaves the ten tool schemas and invocation checks intact. */
export function strategyPreviewReminder(active: boolean, question: string): string {
  if (!active) return '';
  return /[\u3400-\u9fff]/u.test(question)
    ? '本轮是只读文字策略预览。工具会从真实的用户提问中提取参数，已指定合并时会读取上一轮。请先调用一次 design_strategy。函数参数只需一个字段 intent，其他所有字段全部省略。不要传 answers 或任何模板、示例、来源、版本字段。必须等待工具结果，再按用户提问简洁回答，未接受的提议不生效。严格按此格式调用：{"intent":"提取用户原文，检查缺项"}'
    : 'For this text strategy preview, design_strategy reads the supplied user message itself and the previous turn only when requested. Use it once with only the intent key. Omit all optional fields including answers, sources, template fields and identifiers. Read the tool result before answering. Proposals remain inactive. Use exactly this argument structure: {"intent":"extract the user brief and ask about missing inputs"}';
}

/** Only fixed vocabulary is added after a strategy tool response, never text
 * returned by the tool. Invalid tool results do not trigger additional calls. */
export function strategyResultReminder(
  active: boolean,
  last: { role: string; toolName?: string; isError?: boolean } | undefined,
  question: string,
): string {
  if (!active || last?.role !== 'toolResult' || last.toolName !== 'design_strategy') return '';
  if (last.isError)
    return 'Report the tool failure. Ask the user to check the source text. No repeated calls or saved version claims.';
  return /[\u3400-\u9fff]/u.test(question)
    ? '请直接回答最新问题。沿用策略表单的风险名称：CONSERVATIVE 为保守，MODERATE 为适中，AGGRESSIVE 为进取。若缺失就追问，切勿替用户选择。若数据已齐，逐项列出预算与原币种、期限（horizonMonths 的单位是月）、风险偏好、单仓上限、每项权重与对应金额。沿用工具的精确值。未接受的提议需要用户本人核对，不是保存或执行许可。请勿再调用工具。'
    : 'Answer the latest user request. Use the original risk label (conservative, moderate, aggressive). Ask about missing inputs, never pick an option. When complete, list budget with currency, horizon in months, risk, position limit, and each weight and amount exactly as returned. Proposed values require personal review. Do not call more tools or imply authorization.';
}
