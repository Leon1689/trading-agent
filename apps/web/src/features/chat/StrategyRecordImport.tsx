import { parseWireJson } from '../../../../../packages/contracts/src/wire-json.ts';
import { StrategyFlowDetails } from './StrategyFlowDetails.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import type { MessageKey } from '../../shared/messages.ts';
import { useState, useRef, useEffect } from 'react';
import type { ReactNode } from 'react';
import {
  exactStrategyNumber,
  StrategyRecordSchema,
  StrategyRecordImportResultSchema,
} from '../../../../../packages/contracts/src/strategy-records.ts';
import type { StrategyRecord } from '../../../../../packages/contracts/src/strategy-records.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';

export function previewStrategyRecord(text: string): StrategyRecord {
  try {
    return StrategyRecordSchema.parse(parseWireJson(text, exactStrategyNumber));
  } catch (error) {
    throw new UiInputError(
      error instanceof RangeError
        ? '无法保留 JSON 中的数字精度，请核对原始金额和数量。尚未保存。'
        : '记录格式不完整，请按格式说明核对 JSON；尚未保存。',
    );
  }
}

export function StrategyRecordImport({
  client,
  scopes,
  onImported,
}: {
  client: ApiClient;
  scopes: readonly string[];
  onImported: (kind: 'SIMULATION' | 'ACTUAL') => void;
}): ReactNode {
  const t = useI18n();
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<StrategyRecord | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState<MessageKey | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  function inspect(): void {
    setError(null);
    setPreview(null);
    setSaved(null);
    try {
      setPreview(previewStrategyRecord(text));
    } catch (failure) {
      setError(failure);
    }
  }
  async function save(): Promise<void> {
    if (!preview || pending) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError(null);
    try {
      const result = await client.write(
        '/api/strategy-research/import',
        { allowedScopes: scopes, record: preview },
        StrategyRecordImportResultSchema,
        'POST',
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setSaved(
        result.deduplicated
          ? '相同记录已保存，未重复写入。'
          : '已保存固定记录。请刷新所选分类查看详情。',
      );
      setPreview(null);
      setText('');
      onImported(result.kind);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }
  return (
    <details className="strategy-record-import">
      <summary>{t('导入仿真或实际记录')}</summary>
      <p>
        {t(
          '粘贴已核对的记录 JSON。导入后标记为本人提供的记录，来源真实性、策略归属和完整性仍由你核对；不会连接券商或创建订单。',
        )}
      </p>
      <p>
        {t(
          '单一币种与完整 UTC 日终估值。股票、ETF 和期权组合须提供逐笔核对材料。实际记录还需要允许券商数据范围。',
        )}
      </p>
      <details>
        <summary>{t('记录格式说明')}</summary>
        <p>
          {t(
            'schemaVersion 为 1；kind 为 SIMULATION（仿真）或 ACTUAL（实际）。versionId 指向固定策略版本，sourceId 是不可覆盖的来源版本编号。sourceLabel、accountLabel、asOf（ISO 时点）、currency 均必填。asOf 必须晚于最后一个完整 UTC 日终。',
          )}
        </p>
        <p>
          {t(
            'cashFlows 为 NONE_CONFIRMED（已核对无外部出入金）、PRESENT（存在外部现金流）或 UNCONFIRMED（未核对）。PRESENT 仅在附有完整 cashFlowAdjustment 时计算调整收益；其余未知情形只展示原始记录。',
          )}
        </p>
        <p>
          {t(
            'cashFlowAdjustment 需 timing: BEFORE_END_VALUATION、complete: true、sourceRef，以及 flows 数组；每笔包含唯一 id、date、非零整数分 amountCents。日期须有序并落在首日之后的精确估值日，仅适用于已核对的区间末出入金。',
          )}
        </p>
        <p>
          {t(
            'points 至少两项：date、valueCents、cashCents、positions。每个持仓包含 symbol、quantity 和 marketValueCents。trades 为数组，每笔包含 executionId、date、symbol、quantity、feeCents、reason。所有 Cents 金额为整数分；数量正数为买入，负数为卖出。日期有序，不补估值或成交。',
          )}
        </p>
        <p>
          {t(
            '可选 settlement 用于核对。填 complete 为 true，重复同一 versionId、accountLabel，提供 sourceRef、instruments、executions 与 otherCash。首日收盘以后逐笔匹配价格和数量。',
          )}
        </p>
        <p>
          {t(
            'instruments 每项包含 symbol 和 assetClass（STOCK、ETF 或 OPTION）。期权另填 underlying、right、expiration、两位小数字符串 strike、整数 multiplier 和 standardDeliverableVerified 为 true。',
          )}
        </p>
        <p>
          {t(
            'executions 按 executionId 填每股或每份报价的整数分 priceCents。otherCash 每项含 id、date、kind 和有符号整数分 amountCents，类别为 DIVIDEND、INTEREST、TAX 或 FEE。无其他收支请填空数组。',
          )}
        </p>
      </details>
      <label>
        {t('记录 JSON')}
        <textarea
          aria-label={t('策略执行记录 JSON')}
          rows={10}
          maxLength={1000000}
          disabled={pending}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setPreview(null);
            setSaved(null);
            setError(null);
          }}
        />
      </label>
      <button type="button" disabled={pending || !text.trim()} onClick={inspect}>
        {t('预览记录')}
      </button>
      {preview && (
        <section aria-label={t('待保存策略记录')}>
          <p>
            {preview.kind === 'SIMULATION'
              ? t('仿真记录')
              : t('实际记录（本人导入，未由券商接口验证）')}{' '}
            · {preview.sourceLabel} · {preview.accountLabel}
          </p>
          <p>
            {t('版本')} {preview.versionId}
            {t('· 来源编号')}
            {preview.sourceId} · {preview.points[0]?.date}
            {t('至')} {preview.points.at(-1)?.date} · {preview.points.length}
            {t('个估值 /')}
            {preview.trades.length} {t('笔交易 ·')}
            {preview.currency} · {preview.cashFlows}
          </p>
          {preview.settlement && (
            <p>
              {t('将核对逐笔收支与持仓')} · {preview.settlement.sourceRef} ·{' '}
              {preview.settlement.instruments.map((i) => i.symbol + ' ' + i.assetClass).join(' / ')}
            </p>
          )}
          {preview.cashFlowAdjustment && (
            <StrategyFlowDetails
              key={text}
              adjustment={preview.cashFlowAdjustment}
              currency={preview.currency}
            />
          )}
          <button type="button" disabled={pending} onClick={() => void save()}>
            {t('确认保存已核对记录')}
          </button>
        </section>
      )}
      {saved && <p role="status">{t(saved)}</p>}
      <ErrorNotice error={error} />
    </details>
  );
}
