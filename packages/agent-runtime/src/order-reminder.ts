import { responseLanguageReminder } from './response-language.ts';
import { TaskResultSchema } from '../../contracts/src/trading-tasks.ts';
import { requestedOrderStatus } from '../../application/src/order-question.ts';

export function orderReminder(active: boolean, message: string): string {
  if (!active) return '';
  const lookup = requestedOrderStatus(message);
  const chinese = /[\u3400-\u9fff]/u.test(message);
  if (lookup) {
    const copy = JSON.stringify(lookup);
    return chinese
      ? '用户只要求查询已有订单。只调用一次 draft_order。必须只传下面这个 JSON 对象，逐字保留三个字段，禁止添加任何其他参数。不能传 intent、expectedRevision、contractQuery 或 prepare。不得新建或修改草案。' +
          copy
      : 'For the requested existing order lookup, call draft_order once with only these three exact arguments. Never add intent, expectedRevision, contractQuery or prepare. Never create or update a draft. ' +
          copy;
  }
  if (
    !/(?:股票|正股|\bstock\b|\bshares?\b)/i.test(message) ||
    !/(?:拟|擬|草案|草稿|限价单|限價單|预览|預覽|\bdraft\b|\bpreview\b)/i.test(message) ||
    /期权|期權|\boption[s]?\b/i.test(message)
  )
    return '';
  return chinese
    ? '只有当用户明确要新拟股票订单时才使用 draft_order。新单的参数只能有 accountId、intent、prepare，禁止填写 draftId、expectedRevision、contractQuery、refreshExisting。intent 内只能传用户明确给出的以下字段：symbol、assetClass、side、positionEffect、quantity、type、limitPrice、currency、timeInForce、session、conid。股票禁止传 expiration、right、strike、multiplier，不能传空字符串。limitPrice 用原始十进制字符串，数量和编号用整数。缺项省略并追问，绝不补造，不能代替人确认。'
    : 'Only for an explicit request to draft a new stock order, use draft_order with just accountId, intent and prepare. Omit draftId, expectedRevision, contractQuery and refreshExisting. In intent copy explicitly given symbol, assetClass, side, positionEffect, quantity, type, limitPrice, currency, timeInForce, session and conid only. Omit all option fields. Never supply empty strings. Keep limitPrice as decimal text. Omit and ask about missing terms. Never approve.';
}
/** Interpret only the validated, delivered task text. Never copy free-form provider or user text into a system message. */
function orderObservation(
  content: unknown,
): 'STALE' | 'STATUS' | 'PREVIEW' | 'INCOMPLETE' | 'OTHER' {
  if (!Array.isArray(content) || content.length !== 1) return 'OTHER';
  const part: unknown = content[0];
  if (
    !part ||
    typeof part !== 'object' ||
    !('type' in part) ||
    part.type !== 'text' ||
    !('text' in part) ||
    typeof part.text !== 'string' ||
    part.text.length > 65536
  )
    return 'OTHER';
  try {
    const result = TaskResultSchema.safeParse(JSON.parse(part.text));
    if (
      !result.success ||
      result.data.task !== 'draft_order' ||
      result.data.delivery ||
      result.data.status === 'BLOCKED'
    )
      return 'OTHER';
    const data = result.data.data;
    if (!data?.draft) return 'OTHER';
    if (data.activity === 'STATUS')
      return data.draft.reconciliation === 'NOT_FOUND_NOT_PROOF_OF_FAILURE' ? 'STALE' : 'STATUS';
    if (data.activity === 'DRAFT')
      return data.draft.status === 'PREVIEWED' ? 'PREVIEW' : 'INCOMPLETE';
    return 'OTHER';
  } catch {
    return 'OTHER';
  }
}
export function orderResultReminder(
  active: boolean,
  last: { role: string; toolName?: string; isError?: boolean; content?: unknown } | undefined,
  question = '',
  language?: unknown,
): string {
  if (!active || last?.role !== 'toolResult' || last.toolName !== 'draft_order') return '';
  const mode = last.isError ? 'OTHER' : orderObservation(last.content);
  const cn = /[\u3400-\u9fff]/u.test(question);
  const help = {
    STATUS: cn
      ? '查单完成。只报告既有订单的状态、累计成交与剩余数量。原订单的状态以 draft.state.kind 与 receipt 为准。只读查询本身没有新发单。忽略任务的 submitted 和 requiresHumanConfirmation 标志，不要把原单说成待审批或尚未提交。禁止重复提交。'
      : 'This is a read of an existing order. Report its state.kind and receipt quantities only. The flags submitted and requiresHumanConfirmation describe this read-only task. Do not state that the existing order awaits approval or submission. Never resubmit.',
    STALE: cn
      ? '本次未查到记录。请说明现有数据仅代表上次记录，当前情况未知。建议先去券商核对，避免重复提交。禁止根据旧数据推断成败。'
      : 'No matching order in this lookup. Explicitly label any previous receipt as historical. Current outcome unknown. Check the broker and avoid duplicate submission.',
    PREVIEW: cn
      ? '仅生成未提交的预览。核对预览返回的完整条件，提示本人前往收件箱复核。只有本人可点击 Human in the loop。绝无提交或成交。'
      : 'Only a preview was prepared. Report its terms and refer the user to the inbox for personal Human in the loop review. No submission or fill.',
    INCOMPLETE: cn
      ? '只保存了草案，未获得可确认的预览。根据 missing 追问缺少的内容，不得自动补值，不能声称已提交。'
      : 'Only a draft is available. No actionable preview or submission. Ask for missing terms, never fill them in.',
    OTHER: cn
      ? '本次订单结果未通过核对。按原样解释缺项，不得推断已经拟单、提交或成交。请勿重试或索取密钥。'
      : 'Report the order tool error or missing data. Do not infer an order or fill and do not retry automatically.',
  };
  return [
    responseLanguageReminder(language, question),
    help[mode],
    cn ? '请直接回答，不要再调用工具。' : 'Answer directly without another tool call.',
  ]
    .filter(Boolean)
    .join('\n');
}
