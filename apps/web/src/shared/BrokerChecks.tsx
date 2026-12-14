import type { ReactNode } from 'react';
import type { BrokerChecks } from '../../../../packages/contracts/src/broker-probe.ts';
import { useI18n } from './i18n.tsx';
const labels = { ibkr: 'IBKR', moomoo: 'moomoo', rockflow: 'RockFlow', webull: 'Webull' };
export function BrokerCheckList({
  checks,
  history = false,
}: {
  checks?: BrokerChecks;
  history?: boolean;
}): ReactNode {
  const t = useI18n();
  if (!checks?.length) return null;
  const title = history ? t('上次人工核对的券商账户') : t('本次读取的券商账户');
  const status = {
    ALL_LISTED: t('全部匹配'),
    SOME_LISTED: t('部分匹配'),
    NONE_LISTED: t('未找到白名单账户'),
    UNAVAILABLE: t('未能读取'),
  };
  const reasons = {
    AUTHORIZATION: t('请核对授权状态'),
    IDENTITY: t('请核对账户身份和环境'),
    RESPONSE: t('请核对来源格式和工具定义'),
    READ_FAILED: t('请检查连接后重试'),
  };
  return (
    <section
      aria-label={title}
      className="broker-capability"
      data-broker-checks={history ? 'history' : 'current'}
    >
      <strong>{title}</strong>
      <dl>
        {checks.map((row) => (
          <div key={row.broker} data-broker={row.broker}>
            <dt>
              <b>{labels[row.broker]}</b> · {status[row.outcome]}
            </dt>
            <dd>
              {t('已匹配 {matched} 个，白名单共 {total} 个', {
                matched: row.matched,
                total: row.configured,
              })}
              {row.reason && <> · {reasons[row.reason]}</>}
            </dd>
          </div>
        ))}
      </dl>
      <small>{t('只核对账户列表。地区、交易权限和持续在线状态仍待验证。')}</small>
    </section>
  );
}
