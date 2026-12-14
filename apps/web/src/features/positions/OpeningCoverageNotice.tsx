import { useI18n } from '../../shared/i18n.tsx';
import type { ReactNode } from 'react';
import type { z } from 'zod';
import type {
  LedgerOpeningCoverageSchema,
  LedgerOpeningAuditSchema,
} from '../../../../../packages/contracts/src/options-ledger.ts';
export function OpeningCoverageNotice({
  coverage,
  audit,
  hidden,
}: {
  coverage?: z.infer<typeof LedgerOpeningCoverageSchema> | null;
  audit?: z.infer<typeof LedgerOpeningAuditSchema>;
  hidden: boolean;
}): ReactNode {
  const t = useI18n();
  if (!coverage || !audit || audit.status === 'LEGACY_UNSPECIFIED')
    return (
      <p role="status">
        {t(
          '期初净权利金覆盖范围未确认。零净额也不代表没有历史现金流；导入历史交易前请核对截止日期与来源，持仓日期不能代替现金流截止。',
        )}
      </p>
    );
  return (
    <div className="notice">
      <p>
        {t('期初覆盖至 {date}（含当日），范围为该标的全部期权现金流；来源：{source}。', {
          date: coverage.throughDate,
          source: hidden ? '••••' : coverage.sourceRef,
        })}
      </p>
      {audit.status === 'RECORDED_OVERLAP' ? (
        <p role="alert">
          {t('发现与期初范围重叠的交易：{trades}。请人工核对，未自动删改或过账。', {
            trades: hidden ? '••••' : audit.overlappingTradeIds.join(', '),
          })}
        </p>
      ) : (
        <p>
          {t(
            '按已记录交易日期未发现重叠。此为用户记录的范围，不证明券商历史完整，旧交易内跨截止日的买回与费用仍需逐笔核对。',
          )}
        </p>
      )}
    </div>
  );
}
