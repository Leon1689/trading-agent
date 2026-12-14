import type { ReactNode } from 'react';
import { RequestFailure } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';

const explanations: Readonly<Record<string, MessageKey>> = {
  WHEEL_PREVIEW_FEES:
    '预览费用缺少可核对的美元口径，或预计总费用低于预览。请核实后重新生成确认卡。',
  WHEEL_COMMITMENT_CONFLICT:
    '已有 Wheel 义务可能占用本次所需的股份或现金。请核对持仓、挂单、已结算资金与费用。',
  WHEEL_SNAPSHOT_INCOMPLETE: '审核固定快照前，请核对持仓、订单、来源和资金。',
  WHEEL_SNAPSHOT_MISMATCH:
    '请核对快照时点、资源编号、已有义务、股数和已结算现金。人工材料与快照不一致。',
  WHEEL_SNAPSHOT_CHANGED: '请重新读取并核对本账户最新固定快照，旧的确认材料不能继续使用。',
  ORDER_RECEIPT_IDENTITY: '新回执的订单编号不一致，原订单已保留。请核对券商来源后再刷新。',
  ORDER_FILL_REGRESSION: '新回执减少或缺少已知累计成交量，原成交与占用已保留。请人工核对更正来源。',
  ORDER_OBSERVATION_INVALID: '新回执的成交或剩余数量缺失、矛盾，原订单已保留。请核对完整快照。',
};
/** Explain known route codes while retaining the original service message and trace. */
export function OrderObservationErrorNotice({ error }: { error: unknown }): ReactNode {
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
