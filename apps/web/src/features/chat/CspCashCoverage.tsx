import { useI18n } from '../../shared/i18n.tsx';
import type { ReactNode } from 'react';
import { document, documents, localizedDisplay } from '../../shared/models.ts';
import { NumberGrid } from '../../shared/valuation.tsx';

export function CspCashCoverage({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const cash = document(value);
  const known = typeof cash.shortfall === 'string';
  const shortage = known && cash.shortfall !== '0';
  return (
    <section aria-label={t('CSP现金覆盖明细')} className="result-section">
      <h4>
        {t('现金覆盖明细 ·')}
        {localizedDisplay(cash.currency, t)}
      </h4>
      <p className={shortage ? 'notice error' : 'fine-print'}>
        {known ? (
          <>
            {t('资金缺口：')}
            {localizedDisplay(cash.shortfall, t)} {localizedDisplay(cash.currency, t)}
          </>
        ) : (
          t('资金缺口未知：请核对现金、全部义务、交割物、费用和缓冲。')
        )}
      </p>
      <p className="fine-print">
        {t('现金口径：')}
        {cash.basis === 'GROSS_SETTLED'
          ? t('已结算总现金（扣义务预留前）')
          : cash.basis === 'AVAILABLE'
            ? cash.requiredFromProvidedCash !== null && cash.requiredFromProvidedCash !== undefined
              ? t('可用已结算现金（逐项扣除已经计入的预留）')
              : t('可用现金；预留范围未确认，暂不计算覆盖余额')
            : t('未核实')}{' '}
        · {cash.confirmed === true ? t('情景金额已核对') : t('现金未确认')}
      </p>
      <NumberGrid
        value={cash}
        fields={[
          ['cash', t('已提供现金')],
          ['existingAssignmentDemand', t('全部已有 Put 义务')],
          ['proposedAssignmentDemand', t('本批新增 Put 义务')],
          ['assignmentDemand', t('指派义务合计')],
          ['buffer', t('一次现金缓冲')],
          ['fees', t('预计总费用')],
          ['requiredCash', t('所需总现金')],
          ['deductedExistingReserves', t('可用现金中已扣的已有义务预留')],
          ['requiredFromProvidedCash', t('仍需由所填现金覆盖')],
          ['remaining', t('覆盖后余额')],
        ]}
      />
      <p className="fine-print">
        {t(
          '所需总现金 = 已有义务 + 新增义务 + 一次缓冲 + 总费用。每项义务按张数 × 已核验乘数 × 行权价计算；跨币种不相加，不将未来权利金计入现金。 可用现金只减去逐项核对、且不超过该义务的已扣预留；费用与缓冲仍各计一次。',
        )}
      </p>
      {documents(cash.obligations).length > 0 && (
        <div
          className="table-scroll"
          role="region"
          aria-label={t('现金义务明细，可横向滚动')}
          tabIndex={0}
        >
          <table>
            <caption>{t('现金义务明细')}</caption>
            <thead>
              <tr>
                <th>{t('合约引用')}</th>
                <th>{t('范围')}</th>
                <th>{t('标的')}</th>
                <th>{t('币种')}</th>
                <th>{t('指派现金')}</th>
                <th>{t('已扣预留')}</th>
              </tr>
            </thead>
            <tbody>
              {documents(cash.obligations).map((row) => (
                <tr key={String(row.id)}>
                  <td>{localizedDisplay(row.id, t)}</td>
                  <td>{row.source === 'EXISTING' ? t('已有') : t('新增')}</td>
                  <td>{localizedDisplay(row.symbol, t)}</td>
                  <td>{localizedDisplay(row.currency, t)}</td>
                  <td>{localizedDisplay(row.assignmentDemand, t)}</td>
                  <td>{localizedDisplay(row.deductedReserve, t)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="fine-print">
        {t(
          '缺口为零只表示这组已核对输入的现金覆盖，不代表其他风险通过或下单获批。实际账户仍需独立核对，提交只能由人在界面确认。',
        )}
      </p>
    </section>
  );
}
