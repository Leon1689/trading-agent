import { useI18n } from '../../shared/i18n.tsx';
import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type {
  AllocationConfiguration,
  AllocationPlan,
} from '../../../../../packages/contracts/src/strategy-allocation.ts';
import { allocationConfiguration, allocationMoney } from './allocation-input.ts';
export interface StrategyChoice {
  id: string;
  versionId: string;
  name: string;
}
export function AllocationPlanForm({
  initial,
  strategies,
  busy,
  onSave,
  onError,
}: {
  initial?: AllocationPlan;
  strategies: StrategyChoice[];
  busy: boolean;
  onSave(configuration: AllocationConfiguration): Promise<void>;
  onError(error: unknown): void;
}): ReactNode {
  const t = useI18n();
  const [count, setCount] = useState(initial?.sleeves.length ?? 1);
  const [daily, setDaily] = useState(!!initial?.schedule);
  const [frequency, setFrequency] = useState<string>(initial?.schedule?.kind ?? 'DAILY');
  const [review, setReview] = useState(0);
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    try {
      await onSave(allocationConfiguration(new FormData(event.currentTarget), count));
    } catch (error) {
      onError(error);
    }
  }
  return (
    <form
      aria-label={t('跨策略资金配置')}
      onChange={(event) => {
        if (!(event.target instanceof HTMLInputElement && event.target.name === 'acknowledged'))
          setReview((v) => v + 1);
      }}
      onSubmit={(event) => {
        void submit(event);
      }}
    >
      <fieldset disabled={busy}>
        <legend>{initial ? t('修改统一资金计划') : t('创建统一资金计划')}</legend>
        <div className="form-grid">
          <label>
            {t('计划名称')}
            <input name="name" required maxLength={100} defaultValue={initial?.name} />
          </label>
          <label>
            {t('IBKR Paper 账户')}
            <input
              name="accountId"
              required
              readOnly={!!initial}
              defaultValue={initial?.accountId}
              placeholder={t('已配置的 DU 账户')}
            />
          </label>
          {(
            [
              ['capitalMinor', t('计划总资金（USD）')],
              ['pauseBelowNavMinor', t('低于此快照净值暂停（USD）')],
              ['cashReserveMinor', t('保留现金（USD）')],
              ['feePerOrderMinor', t('每笔预计费用（USD）')],
              ['minimumTradeMinor', t('最小调整金额（USD）')],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                name={key}
                inputMode="decimal"
                required
                defaultValue={initial ? allocationMoney(initial[key]) : ''}
              />
            </label>
          ))}
          <label>
            {t('快照最长有效秒数')}
            <input
              name="maxSnapshotAgeSeconds"
              type="number"
              min={1}
              max={86400}
              required
              defaultValue={initial?.maxSnapshotAgeSeconds}
            />
          </label>
        </div>
        <p>{t('股票可省略类别。ETF 和期权必须注明类别，期权多头权重按权利金市值计算。')}</p>
        {Array.from({ length: count }, (_, index) => {
          const old = initial?.sleeves[index];
          return (
            <fieldset key={index}>
              <legend>{t('策略资金分配 {index}', { index: index + 1 })}</legend>
              <label>
                {t('固定策略版本')}
                <select
                  name={`strategy-${index}`}
                  required
                  defaultValue={old?.strategyVersionId ?? ''}
                >
                  <option value="">{t('请选择已保存版本')}</option>
                  {old && !strategies.some((row) => row.versionId === old.strategyVersionId) && (
                    <option value={old.strategyVersionId}>
                      {old.strategyVersionId}
                      {t('（原固定版本）')}
                    </option>
                  )}
                  {strategies.map((row) => (
                    <option key={row.versionId} value={row.versionId}>
                      {row.name} · {row.versionId}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t('占总资金百分比')}
                <input
                  name={`weight-${index}`}
                  required
                  inputMode="decimal"
                  defaultValue={old ? (old.weightBps / 100).toFixed(2) : ''}
                />
              </label>
              <label>
                {t('每行填写代码,目标百分比，可追加 STOCK、ETF 或 OPTION。')}
                <textarea
                  name={`targets-${index}`}
                  required
                  rows={3}
                  maxLength={10000}
                  defaultValue={old?.targets
                    .map(
                      (row) =>
                        `${row.symbol},${(row.weightBps / 100).toFixed(2)}${row.assetClass ? ',' + row.assetClass : ''}`,
                    )
                    .join('\n')}
                />
              </label>
            </fieldset>
          );
        })}
        <button
          type="button"
          disabled={count >= 20}
          onClick={() => {
            setCount((value) => value + 1);
            setReview((v) => v + 1);
          }}
        >
          {t('添加策略分配')}
        </button>
        {count > 1 && (
          <button
            type="button"
            onClick={() => {
              setCount((value) => value - 1);
              setReview((v) => v + 1);
            }}
          >
            {t('移除末项分配')}
          </button>
        )}
        <label className="check">
          <input
            name="daily"
            type="checkbox"
            checked={daily}
            onChange={(event) => setDaily(event.target.checked)}
          />
          {t('按日历定期生成待核对清单')}
        </label>
        {daily && (
          <div className="form-grid">
            <label>
              {t('再平衡频率')}
              <select
                name="frequency"
                value={frequency}
                onChange={(e) => setFrequency(e.target.value)}
              >
                <option value="DAILY">{t('每日')}</option>
                <option value="WEEKLY">{t('每周')}</option>
                <option value="MONTHLY">{t('每月')}</option>
              </select>
            </label>
            {frequency === 'WEEKLY' && (
              <label>
                {t('周几（周一为 1，周日为 7）')}
                <input
                  name="weekday"
                  type="number"
                  min={1}
                  max={7}
                  required
                  defaultValue={
                    initial?.schedule?.kind === 'WEEKLY' ? initial.schedule.weekday : ''
                  }
                />
              </label>
            )}
            {frequency === 'MONTHLY' && (
              <label>
                {t('每月几号（没有此日则跳过）')}
                <input
                  name="monthDay"
                  type="number"
                  min={1}
                  max={31}
                  required
                  defaultValue={
                    initial?.schedule?.kind === 'MONTHLY' ? initial.schedule.monthDay : ''
                  }
                />
              </label>
            )}
            <label>
              {t('IANA 时区')}
              <input
                name="timeZone"
                required
                placeholder="America/New_York"
                defaultValue={initial?.schedule?.timeZone}
              />
            </label>
            <label>
              {t('当地时间')}
              <input
                name="localTime"
                type="time"
                required
                defaultValue={initial?.schedule?.localTime}
              />
            </label>
          </div>
        )}
        <p>
          {t(
            '每个账户一个统一计划；两层权重分别合计不超过100%，余量保留现金。资金分配是研究覆盖层，不修改原策略参数或已有订单。保存会暂停计划，需重新提供快照再恢复。',
          )}
        </p>
        <label className="check">
          <input key={review} name="acknowledged" type="checkbox" required />
          {t(
            '已核对 USD 资金和目标。未列为目标的股票、ETF 和期权多头按零目标计算，期权空头仅保留担保。清单不自动下单。',
          )}
        </label>
        <button type="submit">{t('保存资金配置并暂停')}</button>
      </fieldset>
    </form>
  );
}
