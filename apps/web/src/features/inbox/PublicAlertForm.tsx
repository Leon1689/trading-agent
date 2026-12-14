import { useState } from 'react';
import type { ReactNode } from 'react';
import { useI18n } from '../../shared/i18n.tsx';
import './public-alerts.css';

export function PublicAlertForm({
  busy,
  save,
}: {
  busy: boolean;
  save: (form: FormData, done: () => void) => Promise<void>;
}): ReactNode {
  const t = useI18n();
  const [kind, setKind] = useState('');
  const [saved, setSaved] = useState(false);
  const stock = kind === 'TWSE_CLOSE';
  const book = kind === 'CLOB';
  const events = ['MACRO', 'INDUSTRY', 'COMPANY'].includes(kind);
  return (
    <details className="public-alerts">
      <summary>{t('新增公开数据提醒')}</summary>
      <form
        aria-label={t('公开数据提醒')}
        onChange={() => setSaved(false)}
        onSubmit={(e) => {
          e.preventDefault();
          if (saved || busy) return;
          void save(new FormData(e.currentTarget), () => setSaved(true));
        }}
      >
        <fieldset disabled={busy}>
          <div className="form-grid">
            <label>
              {t('选择来源')}
              <select
                name="publicKind"
                required
                value={kind}
                onChange={(e) => setKind(e.currentTarget.value)}
              >
                <option value="">{t('请明确选择')}</option>
                <option value="TWSE_CLOSE">{t('TWSE · 股票收盘价')}</option>
                <option value="MACRO">{t('宏观 · 货币政策')}</option>
                <option value="INDUSTRY">{t('行业 · 银行监管')}</option>
                <option value="COMPANY">{t('公司 · 8-K 申报')}</option>
                <option value="CLOB">{t('Polymarket · 盘口价格')}</option>
              </select>
            </label>
            <label>
              {t('提醒名称')}
              <input name="name" maxLength={300} required />
            </label>
          </div>
          {kind && (
            <div key={kind}>
              {stock && (
                <>
                  <div className="form-grid">
                    <label>
                      {t('股票代码（四位）')}
                      <input
                        name="code"
                        inputMode="numeric"
                        pattern="[0-9]{4}"
                        maxLength={4}
                        required
                      />
                    </label>
                    <label>
                      {t('交易日最多相隔几天（0–31）')}
                      <input name="maxLagDays" inputMode="numeric" required />
                    </label>
                  </div>
                  <p className="fine-print">
                    {t(
                      '按台北日历日核对收盘价与成交记录。另核对本次读取的时间。发布时间和延迟未知。',
                    )}
                  </p>
                </>
              )}
              {events && (
                <>
                  <div className="form-grid">
                    {kind === 'COMPANY' && (
                      <>
                        <label>
                          {t('公司股票代码')}
                          <input name="symbol" required maxLength={24} />
                        </label>
                        <label>
                          {t('十位 CIK')}
                          <input
                            name="cik"
                            required
                            pattern="[0-9]{10}"
                            inputMode="numeric"
                            maxLength={10}
                          />
                        </label>
                      </>
                    )}
                    <label>
                      {t('原文关键词或申报条目（可选）')}
                      <input name="keyword" maxLength={100} />
                    </label>
                    <label>
                      {t('最早发布或受理时间（含时区）')}
                      <input name="since" placeholder="2026-01-01T00:00:00Z" required />
                    </label>
                    <label>
                      {t('滚动窗口（1–8760 小时）')}
                      <input name="lookback" inputMode="numeric" required />
                    </label>
                  </div>
                  <p className="fine-print">
                    {t(
                      '只统计近期索引中未提醒过的发布或受理记录。公告按原文链接去重，申报按编号去重，修订单独计算。',
                    )}
                  </p>
                </>
              )}
              {book && (
                <>
                  <div className="form-grid">
                    <label>
                      {t('Polymarket 市场数字 ID')}
                      <input name="marketId" inputMode="numeric" required maxLength={30} />
                    </label>
                    <label>
                      {t('结果序号（从 0 开始）')}
                      <input name="outcomeIndex" inputMode="numeric" required />
                    </label>
                    <label>
                      {t('结果原文')}
                      <input name="outcomeLabel" maxLength={500} required />
                    </label>
                    <label>
                      {t('观察价格')}
                      <select name="side" defaultValue="" required>
                        <option value="">{t('请明确选择')}</option>
                        <option value="bid">{t('盘口最佳买价')}</option>
                        <option value="ask">{t('盘口最佳卖价')}</option>
                      </select>
                    </label>
                  </div>
                  <p className="fine-print">
                    {t(
                      '仅使用有时间戳的所选盘口。首次有效检查后固定市场条件与结果标识。缺价、身份改变或已结束时停止判断。',
                    )}
                  </p>
                </>
              )}
              <div className="form-grid">
                {!events && (
                  <label>
                    {t('比较方向')}
                    <select name="comparator" required defaultValue="">
                      <option value="">{t('请明确选择')}</option>
                      <option value="gte">{t('价格达到或高于')}</option>
                      <option value="lte">{t('价格达到或低于')}</option>
                    </select>
                  </label>
                )}
                <label>
                  {events
                    ? t('最少新增记录数')
                    : stock
                      ? t('收盘价阈值（TWD）')
                      : t('阈值（USD/每1 USD兑付，0至1）')}
                  <input
                    name="threshold"
                    inputMode={events ? 'numeric' : 'decimal'}
                    required
                    maxLength={32}
                  />
                </label>
                <label>
                  {t('显示时区（IANA）')}
                  <input
                    name="timezone"
                    required
                    maxLength={100}
                    placeholder={t('例如 Asia/Shanghai')}
                  />
                </label>
                <label>
                  {t('检查间隔（分钟）')}
                  <input name="interval" inputMode="decimal" required maxLength={12} />
                </label>
                <label>
                  {book ? t('盘口与读取最长间隔（分钟）') : t('允许接收数据的最长间隔（分钟）')}
                  <input name="maxAge" required inputMode="decimal" maxLength={12} />
                </label>
              </div>
              <label className="check">
                <input name="once" type="checkbox" />
                {t('仅触发一次')}
              </label>
              <p className="fine-print">
                {t(
                  '首次满足价格条件时提醒，连续满足不重复投递。再次触发前须先离开阈值范围。事件按每批新增记录判断。',
                )}
              </p>
              <p className="fine-print">
                {t('只写入本地收件箱。停用调度时可手动检查。应用退出后停止检查。')}
              </p>
            </div>
          )}
          <button type="submit" disabled={!kind || saved}>
            {t('保存公开提醒')}
          </button>
          {saved && <p role="status">{t('提醒已保存，可在下方检查、暂停或恢复。')}</p>}
        </fieldset>
      </form>
    </details>
  );
}
