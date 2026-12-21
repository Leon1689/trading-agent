import { useState, type ReactNode } from 'react';
import { useI18n } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import { studyInstruments } from './order-study-input.ts';
import type { OrderStudySpec } from '../../../../../packages/contracts/src/order-study.ts';

export const ruleLabels = {
  STOP_LIMIT: '止损限价',
  TAKE_PROFIT_LIMIT: '止盈限价',
  OCO: 'OCO 触发即互斥',
  PRICE_CONDITION: '参考股票触发',
  COMBO: '多腿净价组合',
} as const;
export function StudyInput({
  name,
  label,
  integer,
  example,
}: {
  name: string;
  label: MessageKey;
  integer?: boolean;
  example?: string;
}): ReactNode {
  const t = useI18n();
  return (
    <label>
      {t(label)}
      <input
        name={name}
        type="text"
        inputMode={integer ? 'numeric' : undefined}
        pattern={integer ? '[1-9][0-9]*' : undefined}
        placeholder={example}
        required
      />
    </label>
  );
}
function LegFields({
  index,
  combo,
  close,
}: {
  index: number;
  combo: boolean;
  close: boolean;
}): ReactNode {
  const t = useI18n();
  const prefix = 'leg' + index + '-';
  const [asset, setAsset] = useState('STOCK');
  return (
    <fieldset>
      <legend>{t('第 {n} 腿', { n: index + 1 })}</legend>
      <div className="form-grid">
        <label>
          {t('品种')}
          <select
            name={prefix + 'assetClass'}
            value={asset}
            onChange={(e) => setAsset(e.target.value)}
          >
            <option value="STOCK">{t('股票')}</option>
            <option value="OPTION">{t('期权')}</option>
          </select>
        </label>
        <StudyInput name={prefix + 'symbol'} label="标的代码" />
        <StudyInput name={prefix + 'conid'} label="合约 conid" integer />
        {combo && <StudyInput name={prefix + 'ratio'} label="每组份数或张数" integer />}
        <label>
          {t('方向')}
          <select name={prefix + 'side'} defaultValue="" required>
            <option disabled value="">
              {t('请选择')}
            </option>
            <option value="SELL">{t('卖出')}</option>
            <option value="BUY">{t('买入')}</option>
          </select>
        </label>
        <label>
          {t('开平仓')}
          <select name={prefix + 'positionEffect'} defaultValue={close ? 'CLOSE' : ''} required>
            {!close && (
              <>
                <option disabled value="">
                  {t('请选择')}
                </option>
                <option value="OPEN">{t('开仓')}</option>
              </>
            )}
            <option value="CLOSE">{t('平仓')}</option>
          </select>
        </label>
        {asset === 'OPTION' && (
          <>
            <label>
              {t('期权方向')}
              <select name={prefix + 'right'} defaultValue="" required>
                <option disabled value="">
                  {t('请选择')}
                </option>
                <option>CALL</option>
                <option>PUT</option>
              </select>
            </label>
            <StudyInput name={prefix + 'strike'} label="行权价" />
            <StudyInput name={prefix + 'multiplier'} label="每张乘数" integer />
            <label>
              {t('到期日')}
              <input type="date" name={prefix + 'expiration'} required />
            </label>
          </>
        )}
      </div>
    </fieldset>
  );
}
export function StudyFields(): ReactNode {
  const t = useI18n();
  const [kind, setKind] = useState('OCO');
  const [count, setCount] = useState(2);
  const combo = kind === 'COMBO';
  return (
    <>
      <div className="form-grid">
        <label>
          {t('规则类型')}
          <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
            {Object.entries(ruleLabels).map(([k, v]) => (
              <option key={k} value={k}>
                {t(v)}
              </option>
            ))}
          </select>
        </label>
        <StudyInput name="name" label="演练名称" />
        <StudyInput name="units" label={combo ? '组合组数' : '总股数或张数'} integer />
        <StudyInput name="fees" label="全部费用合计 / USD" />
        <label>
          {t('拟定有效期')}
          <select name="timeInForce">
            <option>DAY</option>
            <option>GTC</option>
          </select>
        </label>
        <StudyInput name="maxAgeSeconds" label="允许的报价时差 / 秒" integer />
        <StudyInput name="startsAt" label="演练开始时间" example="2026-12-11T14:30:00Z" />
        <StudyInput name="expiresAt" label="演练截止时间" example="2026-12-11T21:00:00Z" />
      </div>
      <p className="fine-print">
        {t(
          '时间须包含时区。仅按填写的演练起止时间和常规时段声明核对，不验证开市日历、持仓或合约。金额最多两位小数。',
        )}
      </p>
      {combo ? (
        <>
          <label>
            {t('组合腿数')}
            <select name="count" value={count} onChange={(e) => setCount(Number(e.target.value))}>
              {Array.from({ length: 7 }, (_, i) => (
                <option key={i}>{i + 2}</option>
              ))}
            </select>
          </label>
          <div className="form-grid">
            <label>
              {t('组合净价方向')}
              <select name="netSide" required defaultValue="">
                <option disabled value="">
                  {t('请选择')}
                </option>
                <option value="MAX_DEBIT">{t('最多净付')}</option>
                <option value="MIN_CREDIT">{t('最少净收')}</option>
              </select>
            </label>
            <StudyInput name="netLimit" label="每组净额限制 / USD（不含费）" />
          </div>
          <p>{t('买入按卖价，卖出按买价。组合须整组满足净额限制，不能分腿成交。')}</p>
        </>
      ) : kind === 'PRICE_CONDITION' ? (
        <p>{t('参考股票的最新价决定是否触发。触发后用交易合约的报价核对限价。')}</p>
      ) : (
        <p>
          {t(
            '买入止损看最新价达到或高于阈值，止盈看达到或低于阈值。卖出相反。OCO 任一分支触发就停止另一分支，即使限价未满足。',
          )}
        </p>
      )}
      <div key={kind}>
        {Array.from({ length: combo ? count : 1 }, (_, index) => (
          <LegFields key={index} index={index} combo={combo} close={kind === 'OCO'} />
        ))}
        <div className="form-grid">
          {(kind === 'OCO' || kind === 'STOP_LIMIT') && (
            <>
              <StudyInput name="stopTrigger" label="止损触发价" />
              <StudyInput name="stopLimit" label="止损限价" />
            </>
          )}
          {(kind === 'OCO' || kind === 'TAKE_PROFIT_LIMIT') && (
            <>
              <StudyInput name="profitTrigger" label="止盈触发价" />
              <StudyInput name="profitLimit" label="止盈限价" />
            </>
          )}
          {kind === 'PRICE_CONDITION' && (
            <>
              <StudyInput name="referenceSymbol" label="参考股票代码" />
              <StudyInput name="referenceConid" label="参考股票 conid" integer />
              <label>
                {t('参考股票最新价')}
                <select name="operator">
                  <option value="GTE">≥</option>
                  <option value="LTE">≤</option>
                </select>
              </label>
              <StudyInput name="threshold" label="参考价阈值" />
              <StudyInput name="limit" label="触发后限价" />
            </>
          )}
        </div>
      </div>
    </>
  );
}
export function QuoteFields({ spec }: { spec: OrderStudySpec }): ReactNode {
  const t = useI18n();
  return (
    <>
      <div className="form-grid">
        <label>
          {t('报价性质')}
          <select name="authority" defaultValue="" required>
            <option disabled value="">
              {t('请选择')}
            </option>
            <option value="SYNTHETIC">{t('合成报价')}</option>
            <option value="USER_REPORTED_UNVERIFIED">{t('本人提供，未经验证')}</option>
          </select>
        </label>
        <StudyInput name="source" label="报价来源" />
        <StudyInput name="asOf" label="整批报价时间" example="2026-12-11T16:00:00Z" />
      </div>
      {studyInstruments(spec).map((l) => (
        <fieldset key={l.conid}>
          <legend>
            {l.symbol} · {l.conid} ·{' '}
            {l.assetClass === 'STOCK' ? t('每股美元') : t('每标的单位美元')}
          </legend>
          <div className="form-grid">
            <StudyInput name={'bid-' + l.conid} label="买价" />
            <StudyInput name={'ask-' + l.conid} label="卖价" />
            <StudyInput name={'last-' + l.conid} label="最新价" />
          </div>
        </fieldset>
      ))}
    </>
  );
}
