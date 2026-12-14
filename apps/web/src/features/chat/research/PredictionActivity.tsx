import { useI18n } from '../../../shared/i18n.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { PredictionActivityBoardSchema } from '../../../../../../packages/contracts/src/prediction-activity.ts';
import { localizedDisplay } from '../../../shared/models.ts';

export function PredictionActivity({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const [ranking, setRanking] = useState<'volume' | 'movers'>('volume');
  const parsed = PredictionActivityBoardSchema.safeParse(value);
  if (!parsed.success)
    return (
      <p className="muted">{t('这一历史结果未包含可核对的热度统计；重新运行研究可获取新快照。')}</p>
    );
  const board = parsed.data;
  const fixedTradeRead = board.rows.some(
    (row) =>
      row.activity.volume.window ||
      row.activity.missing.some((reason) => reason.startsWith('trade_window_')),
  );
  const order = ranking === 'volume' ? board.volumeOrder : board.moversOrder;
  const rows = order.flatMap((id) => board.rows.filter((row) => row.id === id));
  return (
    <section
      className="result-section"
      aria-label={t('{platform}热度与异动', { platform: board.platform })}
    >
      <h4>{t('预测市场热度与异动')}</h4>
      <div className="actions" role="group" aria-label={t('选择预测统计')}>
        <button
          type="button"
          aria-pressed={ranking === 'volume'}
          onClick={() => setRanking('volume')}
        >
          {t('24小时成交热度')}
        </button>
        <button
          type="button"
          aria-pressed={ranking === 'movers'}
          onClick={() => setRanking('movers')}
        >
          {t('24小时价格异动 · pp')}
        </button>
      </div>
      <p>
        {t('仅对本次返回的{count}个市场排序，不是全市场榜单。平台分别展示，不合并成交单位。', {
          count: board.inputCount,
        })}
      </p>
      <p className="muted">
        {ranking === 'volume' && fixedTradeRead && board.platform === 'polymarket'
          ? t(
              '按固定24小时窗口汇总公开taker成交，每笔至少0.01份。开始时刻不计入，结束时刻计入；已核对分页覆盖该窗口，来源可能延迟收录。',
            )
          : ranking === 'volume' && fixedTradeRead
            ? t(
                '成交量按每行固定24小时窗口汇总，仅在公开成交分页取完后显示。开始时刻不计入，结束时刻计入；来源可能延迟收录成交。',
              )
            : ranking === 'movers' &&
                (fixedTradeRead || board.rows.some((row) => row.activity.change.window))
              ? t(
                  '异动按每行固定的24小时请求窗口计算；实际价格观察时点和聚合精度另列，端点最多相差300秒。未满足身份、时点或数据完整性时不计算。',
                )
              : t(
                  '区间：来源报告的滚动24小时；精确起止时刻未提供。市场元数据更新时间与获取时间都不能替代统计截止时间。',
                )}
      </p>
      <p role="status">
        {t(
          '本视图可比较{count}项，排除{excluded}项（含格式/身份异常{invalid}项）。零值参与排序；缺项不会按零补齐。',
          {
            count: rows.length,
            excluded: board.inputCount - rows.length,
            invalid: board.invalidCount,
          },
        )}
      </p>
      {rows.length === 0 ? (
        <p className="notice">
          {t('尚无结果归属、单位及数值均可核对的统计；原始事件仍在下方保留。')}
        </p>
      ) : (
        <div
          className="table-scroll prediction-activity-table"
          role="region"
          aria-label={t('预测统计明细，可横向滚动')}
          tabIndex={0}
        >
          <table>
            <thead>
              <tr>
                <th>{t('市场 / 结果')}</th>
                <th>{ranking === 'volume' ? t('24小时成交量') : t('24小时变化 · pp')}</th>
                <th>{t('流动性信息')}</th>
                <th>{t('统计窗口')}</th>
                <th>{t('市场元数据更新时间')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    {row.title}
                    <br />
                    {row.id}
                    <br />
                    {ranking === 'movers'
                      ? row.activity.change.outcomeLabel
                      : row.outcomes.join(' / ') || t('结果未提供')}
                  </td>
                  <td>
                    {ranking === 'volume' ? (
                      <>
                        {localizedDisplay(
                          row.activity.volume.window?.quantity ?? row.activity.volume.value,
                          t,
                        )}{' '}
                        · {row.activity.volume.unit === 'SHARES' && <br />}
                        {row.activity.volume.unit === 'CONTRACTS'
                          ? t('合约份数')
                          : row.activity.volume.unit === 'SHARES'
                            ? t('份数 · taker成交≥0.01份')
                            : t('来源单位未明确')}
                      </>
                    ) : (
                      <>
                        {localizedDisplay(row.activity.change.percentagePoints, t)} pp
                        <br />
                        {t('推导值（estimated）')}
                      </>
                    )}
                  </td>
                  <td>
                    {board.platform === 'kalshi' ? (
                      <>
                        {t('YES最佳买/卖数量：{bid} / {ask}份；总流动性未知', {
                          bid: localizedDisplay(row.activity.liquidity.yesBidContracts, t),
                          ask: localizedDisplay(row.activity.liquidity.yesAskContracts, t),
                        })}
                      </>
                    ) : (
                      <>
                        {t('来源流动性：{value}；单位未核实', {
                          value: localizedDisplay(row.activity.liquidity.reportedValue, t),
                        })}
                      </>
                    )}
                  </td>
                  <td>
                    {ranking === 'volume' && row.activity.volume.window ? (
                      <>
                        {row.activity.volume.window.requestedStartAt}
                        <br />
                        {t('至')}
                        {row.activity.volume.window.requestedEndAt}
                        <p>
                          {t(
                            row.activity.volume.window.source === 'POLYMARKET_DATA_V2_TRADES'
                              ? '区间为（开始，结束]；{count}笔符合筛选条件的成交，核对{pages}页。'
                              : '区间为（开始，结束]；{count}笔成交，{pages}页已取完。',
                            {
                              count: row.activity.volume.window.tradeCount,
                              pages: row.activity.volume.window.pages,
                            },
                          )}
                        </p>
                        <p>
                          {t(
                            row.activity.volume.window.source === 'POLYMARKET_DATA_V2_TRADES'
                              ? 'Polymarket公开成交；每页上限{size}，最多{pages}页；获取于{at}。'
                              : 'Kalshi公开成交；每页上限{size}，最多{pages}页；获取于{at}。',
                            {
                              size: row.activity.volume.window.pageSize,
                              pages: row.activity.volume.window.pageLimit,
                              at: row.activity.volume.window.readAt,
                            },
                          )}
                        </p>
                        {row.activity.volume.window.source === 'POLYMARKET_DATA_V2_TRADES' && (
                          <p>
                            {row.activity.volume.window.coverage === 'REACHED_START'
                              ? t('已读至窗口开始或更早；更旧成交未继续读取。')
                              : t('来源已无后续页；全空响应不视为零成交。')}
                          </p>
                        )}
                      </>
                    ) : ranking === 'movers' && row.activity.change.window ? (
                      <>
                        {row.activity.change.window.requestedStartAt}
                        <br />
                        {t('至')}
                        {row.activity.change.window.requestedEndAt}
                        <details>
                          <summary>{t('实际观察时点与精度')}</summary>
                          <p>
                            {t('起点：{at} · 价格{price} · 聚合{seconds}秒', {
                              at: row.activity.change.window.startObservation.at,
                              price: row.activity.change.window.startObservation.price,
                              seconds:
                                row.activity.change.window.startObservation.resolutionSeconds,
                            })}
                          </p>
                          <p>
                            {t('终点：{at} · 价格{price} · 聚合{seconds}秒', {
                              at: row.activity.change.window.endObservation.at,
                              price: row.activity.change.window.endObservation.price,
                              seconds: row.activity.change.window.endObservation.resolutionSeconds,
                            })}
                          </p>
                          <p>
                            {row.activity.change.window.source === 'KALSHI_PUBLIC_TRADES'
                              ? t(
                                  'Kalshi公开成交；使用边界前300秒内最后可确定的YES成交价，获取于{at}。',
                                  { at: row.activity.change.window.readAt },
                                )
                              : t(
                                  '0秒表示精确观察；聚合值观察在所列时点开始的区间内。Polymarket Data API v2，获取于{at}。',
                                  { at: row.activity.change.window.readAt },
                                )}
                          </p>
                        </details>
                      </>
                    ) : (
                      t('来源滚动24小时；精确边界未知')
                    )}
                  </td>
                  <td>{localizedDisplay(row.metadataUpdatedAt, t)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {board.platform === 'kalshi' && (
        <p className="notice">
          {t(
            '每页最多核对10个市场，并受已配置的分页和超时上限约束。未取完、重复成交、身份或时点异常时不汇总；缺少两端新近成交时不计算异动。原始来源滚动统计仍保留在事件资料中。',
          )}
        </p>
      )}
      {board.platform === 'polymarket' && fixedTradeRead && (
        <p className="notice">
          {t(
            '成交仅计taker一侧，包含两个已核对结果，不是美元成交额或全量交易。每页最多核对10个市场；分页超限、重复记录、身份或时间异常时不汇总。',
          )}
        </p>
      )}
      {board.platform === 'polymarket' && (
        <p className="notice">
          {t(
            '来源 oneDayPriceChange 的结果归属与单位未核实，未换算为 pp；异动仅使用核对结果token身份后的历史时点价格。 每页最多核对10个完整身份，超时或缺失不补零。成交量和流动性不冒充美元金额。',
          )}
        </p>
      )}
      <p className="fine-print">
        {t(
          'pp 为百分点，例如 0.40 → 0.45 是 +5 pp，不是股票相对涨幅 +12.5%。数值只用于研究，报价数量不保证可成交；切换只重排当前快照，不刷新来源或下注。',
        )}
      </p>
    </section>
  );
}
