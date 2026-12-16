import { useI18n } from '../shared/i18n.tsx';
import type { ReactNode } from 'react';
import type { IntegrationCapability } from '../../../../packages/contracts/src/integration-capabilities.ts';

export function IntegrationCapabilities({ items }: { items: IntegrationCapability[] }): ReactNode {
  const t = useI18n();
  const names: Record<IntegrationCapability['id'], string> = {
    fmp: t('FMP · 行情、财报与事件'),
    sec: t('SEC · 公开申报与财务事实'),
    federalreserve: t('美联储 · 政策公告'),
    alphavantage: t('Alpha Vantage · 美股历史期权'),
    taifex: t('台湾期货交易所 · 期权日表'),
    twse: t('台湾证券交易所 · 盘后日数据'),
    treasury: t('美国财政部 · 平价收益率'),
    alpaca: t('Alpaca · 期权行情'),
    'ibkr-read': t('IBKR · 账户只读'),
    kalshi: t('Kalshi · 预测研究'),
    polymarket: t('Polymarket · 预测研究'),
    'ibkr-paper': t('IBKR · 模拟执行'),
  };
  const operations: Record<IntegrationCapability['operations'][number], string> = {
    'market.quote': t('报价'),
    'market.overview': t('市场总览'),
    'market.history': t('历史价格'),
    'market.news': t('新闻事件'),
    'market.profile': t('公司资料'),
    'market.financials': t('财务报表'),
    'market.filings': t('SEC 申报核对'),
    'market.companyBrief': t('最近一期公开财报'),
    'market.disclosures': t('公司事件与修订申报'),
    'market.policy': t('宏观与银行业政策公告'),
    'market.alphaOptions': t('历史期权与供应商指标'),
    'market.taifexOptions': t('台指与台积电标准期权'),
    'market.twseStocks': t('上市股票盘后榜单'),
    'market.twseIndex': t('台湾加权指数'),
    'market.parCurve': t('美国国债平价收益率'),
    'market.analysts': t('分析师资料'),
    'market.screen': t('市场榜单'),
    'market.earnings': t('财报日历'),
    'market.options': t('期权链与指标'),
    'broker.accounts': t('账户列表'),
    'broker.snapshot': t('固定账户快照'),
    'predict.markets': t('事件列表'),
    'predict.detail': t('结算详情'),
    'predict.orderbook': t('结果盘口'),
    'paper.session': t('核验模拟会话'),
    'paper.search': t('合约查询'),
    'paper.options': t('期权合约核对'),
    'paper.preview': t('未提交订单预览'),
    'paper.find': t('订单状态只读查询'),
    'paper.submit': t('人工确认提交'),
    'paper.cancel': t('人工确认撤单'),
    'paper.reply': t('人工确认券商警告'),
    'paper.modify': t('修改券商挂单'),
    'paper.fx': t('换汇'),
    'paper.funds': t('资金划转'),
    'paper.conditional': t('券商原生价格条件与止盈止损'),
    'paper.oco': t('券商OCO条件单'),
    'paper.multileg': t('券商多腿订单'),
  };

  return (
    <section aria-label={t('数据源与模拟执行能力')}>
      <h4>{t('已接入的能力与未实现的操作')}</h4>
      <p>
        {t(
          '此页只显示适配范围和当前配置，不验证连接或授予权限。外部行情模式不授予实盘（LIVE）交易权限。',
        )}
      </p>
      {items.map((item) => (
        <details key={item.id}>
          <summary>
            {names[item.id]} · {item.configured ? t('有配置，连接未验收') : t('未配置')} ·{' '}
            {item.mode === 'SYNTHETIC'
              ? t('合成样本')
              : item.mode === 'PAPER'
                ? t('券商模拟')
                : t('外部只读')}
          </summary>
          <p>
            {item.access === 'READ_ONLY'
              ? t('只读；不能改变账户或订单。')
              : t('仅指定DU模拟账户；每笔写入操作需要界面 Human in the loop。')}
          </p>
          <dl>
            <dt>{t('已实现的适配操作（配置不保证可用）')}</dt>
            <dd>
              {item.operations.map((name) => operations[name]).join('、') ||
                t('没有配置相应样本操作。')}
            </dd>
            {item.mode === 'PAPER' && (
              <>
                <dt>{t('需独立启用的模拟操作')}</dt>
                <dd>
                  {t('原单改价和换汇都按账户单独启用。请在收件箱核对当前账户的范围。')}
                  {item.unavailable
                    .filter((x) => x === 'paper.modify' || x === 'paper.fx')
                    .map((key) => (
                      <p key={key}>
                        {operations[key]} · {t('未配置')}
                      </p>
                    ))}
                </dd>
              </>
            )}
            <dt>{item.mode === 'SYNTHETIC' ? t('未配置的样本操作') : t('本应用未接入的操作')}</dt>
            <dd>
              {item.unavailable
                .filter((key) => key !== 'paper.modify' && key !== 'paper.fx')
                .map((name) => operations[name])
                .join('、') || t('该适配范围没有额外声明；不代表服务商全部功能已实现。')}
            </dd>
          </dl>
          <ul>
            {item.constraints.map((constraint) => (
              <li key={constraint}>{constraint}</li>
            ))}
          </ul>
        </details>
      ))}
    </section>
  );
}
