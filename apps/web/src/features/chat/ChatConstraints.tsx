import type { ReactNode } from 'react';
import { useI18n } from '../../shared/i18n.tsx';
import type { Chat } from '../../shared/models.ts';
import { ConfirmedTextSchema } from '../../../../../packages/contracts/src/chat-context.ts';
export type Choice = 'PIN' | 'RELEASE' | '';
/** Evaluate grants as explicit inputs even when a previous chat had no sensitive history. */
export function missingHistoryLabels(
  history: unknown,
  granted: readonly string[],
  labels: readonly [string, string][],
): string[] {
  if (!Array.isArray(history)) return [];
  return labels
    .filter(([key]) => history.includes(key) && !granted.includes(key))
    .map(([, label]) => label);
}
export function contextForChat(
  chat: Chat | null,
  accountId: string,
): { mismatch: boolean; pinned: { text: string; turn: number } | null } {
  const users = chat?.messages.filter((m) => m.role === 'user') ?? [];
  const last = users.findLastIndex((m) => !!m.constraint);
  const mismatch =
    (chat?.boundAccountId !== undefined && (chat.boundAccountId ?? '') !== accountId) ||
    users.some((row) => (row.selection?.accountId ?? '') !== accountId);
  const pinned =
    !mismatch && last >= 0 && users[last]?.constraint === 'PIN'
      ? { text: users[last].content, turn: last + 1 }
      : null;
  return { mismatch, pinned };
}
export function canPin(message: string, withFiles: boolean): boolean {
  return !withFiles && ConfirmedTextSchema.safeParse(message).success;
}
export function ChatConstraints({
  context,
  value,
  onChange,
  disabled,
  available,
  broker,
}: {
  context: ReturnType<typeof contextForChat>;
  value: Choice;
  onChange: (change: Choice) => void;
  disabled: boolean;
  available: boolean;
  broker: boolean;
}): ReactNode {
  const t = useI18n();
  if (context.mismatch)
    return (
      <p role="alert" className="notice">
        {t('账户范围和原会话不同。请切回原范围或新建会话。')}
      </p>
    );
  const pin = context.pinned;
  return (
    <details className="chat-constraints">
      <summary>
        {pin ? t('沿用第 {n} 次提问的研究约束', { n: String(pin.turn) }) : t('固定研究约束')}
      </summary>
      {pin && (
        <p className="notice" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {pin.text}
        </p>
      )}
      <p className="fine-print">
        {t(
          '仅在本会话后续提问时附上最近固定的原文。最多 1400 字符，无图片或附带资料。当前明确要求优先。解除不会删除历史。',
        )}
      </p>
      <p className="fine-print">
        {broker
          ? t('已允许券商只读。固定约束会附上所选账户和本轮权限，不授予交易权限。')
          : t('未授予券商读取。本轮不会自动附上账户编号。')}
      </p>
      <label className="check">
        <input
          name="pinResearch"
          type="checkbox"
          disabled={disabled || !available}
          checked={value === 'PIN'}
          onChange={(e) => onChange(e.target.checked ? 'PIN' : '')}
        />
        {pin ? t('发送时用本次文字替换约束') : t('发送时将本次文字固定为约束')}
      </label>
      {pin && (
        <label className="check">
          <input
            name="releaseResearch"
            type="checkbox"
            disabled={disabled}
            checked={value === 'RELEASE'}
            onChange={(e) => onChange(e.target.checked ? 'RELEASE' : '')}
          />
          {t('从本次发送起解除固定')}
        </label>
      )}
    </details>
  );
}
export function ConstraintChange({
  value,
  remove,
}: {
  value: Choice;
  remove: () => void;
}): ReactNode {
  const t = useI18n();
  if (!value) return null;
  return (
    <aside className="review-attachment constraint-change">
      <span>{value === 'PIN' ? t('待发送并固定下面的文字') : t('待发送并解除原约束')}</span>
      <button type="button" onClick={remove}>
        {t('取消约束变更')}
      </button>
    </aside>
  );
}

export interface ConstraintReceiptData {
  turn: number;
  text: string | null;
  accountId?: string;
}
/** Historical selection and pin transitions come from the user's retained
 * turns. Do not infer them from the generated reply or a later pin. */
export function constraintReceipts(
  messages: Chat['messages'],
  activeAccount: string,
  broker: boolean,
): Map<number, ConstraintReceiptData> {
  const result = new Map<number, ConstraintReceiptData>();
  let turn = 0;
  let pinned: ConstraintReceiptData | null = null;
  for (const [index, m] of messages.entries()) {
    if (m.role !== 'user') continue;
    turn += 1;
    if ((m.selection?.accountId ?? '') !== activeAccount) return new Map();
    if (m.constraint === 'PIN') pinned = { turn, text: m.content };
    if (m.constraint === 'RELEASE') pinned = { turn, text: null };
    if (pinned && messages[index + 1]?.role === 'assistant') {
      const show =
        broker &&
        activeAccount &&
        Array.isArray(m.allowedScopes) &&
        m.allowedScopes.includes('broker');
      result.set(index + 1, { ...pinned, ...(show ? { accountId: activeAccount } : {}) });
    }
  }
  return result;
}
export function ConstraintReceipt({ record }: { record?: ConstraintReceiptData }): ReactNode {
  const t = useI18n();
  if (!record) return null;
  return (
    <aside className="notice constraint-receipt">
      <strong>
        {record.text === null
          ? t('本轮应用记录沿用第 {n} 问的解除决定，未固定约束', { n: String(record.turn) })
          : t('本轮应用记录使用第 {n} 问固定的约束', { n: String(record.turn) })}
      </strong>
      {record.accountId && <p>{t('本轮所选账户 {id}', { id: record.accountId })}</p>}
      {record.text !== null && (
        <details>
          <summary>{t('核对本轮固定的原文')}</summary>
          <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{record.text}</p>
        </details>
      )}
    </aside>
  );
}
