import { useI18n } from './i18n.tsx';
import type { ReactNode } from 'react';
import {
  RulePlanDraftSchema,
  STRATEGY_TEMPLATES,
} from '../../../../packages/contracts/src/strategy-rules.ts';
import { localizedDisplay } from './models.ts';
import { Metric } from './ui.tsx';

/** Render the saved rules; an absent value must not become an investment default. */
export function StrategyRuleSummary({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const optional = (value: unknown): string =>
    value === null ? t('已明确不设置') : localizedDisplay(value, t);
  const parsed = RulePlanDraftSchema.safeParse(value);
  if (!parsed.success)
    return <p role="alert">{t('策略规则无法核验，请查看原始版本；未添加任何默认值。')}</p>;
  const rule = parsed.data;
  const template = STRATEGY_TEMPLATES.find((item) => item.id === rule.templateId);
  const entry =
    rule.templateId === 'BREAKOUT_HIGH'
      ? t('突破前 {sessions} 个交易日高点', {
          sessions: localizedDisplay(rule.lookbackSessions, t),
        })
      : rule.templateId === 'INVERSE_SMA_BREAKDOWN'
        ? t('跌破 {sessions} 个交易日均线与反向ETF', {
            sessions: localizedDisplay(rule.lookbackSessions, t),
          })
        : template
          ? t(template.title)
          : t('尚未确认');
  return (
    <section aria-label={t('已保存的参数化策略规则')}>
      <p>
        {t('入场模板：')}
        {entry}
        {t('；观察')}
        {localizedDisplay(rule.symbol, t)}
        {t('，交易')}
        {localizedDisplay(rule.tradeSymbol, t)}
        {t('，方向')} {localizedDisplay(rule.direction, t)}。
      </p>
      <dl className="metrics">
        <Metric label={t('每次入场金额')} value={rule.positionNotional} />
        <Metric label={t('最大持仓金额')} value={rule.maxPositionNotional} />
        {rule.lookbackSessions !== undefined && (
          <Metric label={t('实际回看交易日数')} value={rule.lookbackSessions} />
        )}
        {rule.rsiPeriod !== undefined && <Metric label={t('RSI交易日数')} value={rule.rsiPeriod} />}
        {rule.rsiThreshold !== undefined && (
          <Metric label={t('RSI上穿阈值')} value={rule.rsiThreshold} />
        )}
        {rule.minimumSurpriseFraction !== undefined && (
          <Metric label={t('业绩超预期最小比例')} value={rule.minimumSurpriseFraction} />
        )}
      </dl>
      {rule.actor && (
        <p>
          {t('发言人：')}
          {rule.actor}
          {t('；政策主题：')}
          {localizedDisplay(rule.topic, t)}。
        </p>
      )}
      {rule.dropFractions && (
        <p>
          {t('分批跌幅：')}
          {rule.dropFractions.join(' / ')}
          {t('；基准')}
          {localizedDisplay(rule.dipReference, t)}
          {t('；重置')} {localizedDisplay(rule.dipReset, t)}。
        </p>
      )}
      <p>
        {t('日历')}
        {localizedDisplay(rule.schedule?.calendar, t)} ·{' '}
        {localizedDisplay(rule.schedule?.timezone, t)}；
        {rule.schedule?.frequency === 'WEEKLY'
          ? t('每周纽约星期{weekday}收盘（休市跳过）', {
              weekday: localizedDisplay(rule.schedule.weekday, t),
            })
          : rule.schedule?.frequency === 'DAILY'
            ? t('每日收盘信号')
            : t('频率未确认')}{' '}
        →
        {rule.schedule?.executeAt === 'NEXT_SESSION_CLOSE'
          ? t('下一交易日收盘入场')
          : rule.schedule?.executeAt === 'NEXT_SESSION_OPEN'
            ? t('下一交易日开盘09:30入场')
            : t('入场时点未确认')}
        {t('。风险每日检查，退出遵循原风险规则。缺少数据：')}
        {localizedDisplay(rule.missingData, t)}。
      </p>
      {rule.risk ? (
        <>
          <dl className="metrics">
            <Metric label={t('止盈比例')} value={optional(rule.risk.takeProfitFraction)} />
            <Metric label={t('止损比例')} value={optional(rule.risk.stopLossFraction)} />
            <Metric label={t('最多持有交易日')} value={optional(rule.risk.maxHoldingSessions)} />
            <Metric label={t('回撤暂停线')} value={optional(rule.risk.pauseDrawdownFraction)} />
            <Metric label={t('财报排除交易日数')} value={rule.risk.earningsExclusionSessions} />
          </dl>
          <p>
            {t('退出判定')}
            {rule.risk.exitAt}
            {t('；同根K线次序')}
            {optional(rule.risk.intrabarPolicy)}
            {t('；暂停处理')} {rule.risk.pauseAction}
            {t('；恢复必须人工操作。')}
          </p>
        </>
      ) : (
        <p>{t('退出与风险规则尚未确认。')}</p>
      )}
      {rule.short && (
        <p>
          {t('年化借券费')}
          {rule.short.annualBorrowRate}
          {t('；初始/维持保证金')} {rule.short.initialMarginFraction} /{' '}
          {rule.short.maintenanceMarginFraction}。
        </p>
      )}
      <p className="fine-print">
        {t('以上为此版本的研究规则与比例，保存不启动监控，也不授权下单。')}
      </p>
    </section>
  );
}
