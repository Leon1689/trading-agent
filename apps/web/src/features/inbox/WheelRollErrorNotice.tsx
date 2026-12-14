import type { ReactNode } from 'react';
import { RequestFailure } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';

const explanations: Readonly<Record<string, MessageKey>> = {
  ROLL_ACCESS_DENIED: '滚动核对仅限当前人工选择的 PAPER 白名单账户。',
  ROLL_NOT_FOUND: '当前账户没有该滚动跟踪。',
  REVISION_CONFLICT: '两腿或成本已变化，请重新读取后核对。',
  ROLL_SNAPSHOT_MISMATCH: '固定快照的身份、账户或版本不匹配。',
  ROLL_IDENTITY_CHANGED: '关联合约或数量已变化，请核对原关联。',
  ROLL_SOURCE_ACCOUNT: '关联订单的账户已变化，请核对原订单。',
  ROLL_PAIR_INVALID:
    '须关联同账户、同标的、同数量和乘数的 BUY/CLOSE 旧 Call 与 SELL/OPEN 新 Call。',
  ROLL_FEES_CONFLICT: '已有跟踪保留原始预计费用，不能由重复请求覆盖。',
  ROLL_ALREADY_LINKED: '订单已有关联或跟踪数量达到上限，请先核对已有记录。',
  ROLL_RECORD_INVALID: '滚动来源记录无法通过校验，请保留原记录并核对。',
  ROLL_LIMIT: '滚动跟踪超过读取上限，未截断核对。',
};
/** Explain known route codes while retaining the original service message and trace. */
export function WheelRollErrorNotice({ error }: { error: unknown }): ReactNode {
  const t = useI18n();
  const key = error instanceof RequestFailure ? explanations[error.code] : undefined;
  if (!key || !(error instanceof RequestFailure)) return <ErrorNotice error={error} />;
  return (
    <div className="notice error" role="alert">
      <strong>{t('需要处理')}</strong>
      <p>{t(key)}</p>
      <small>
        {error.code}
        {error.traceId ? ` · ${error.traceId}` : ''}
      </small>
      <details>
        <summary>{t('服务端原始说明')}</summary>
        <p>{error.message}</p>
      </details>
    </div>
  );
}
