import { useI18n } from '../shared/i18n.tsx';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { BrokerConnectionCatalog } from '../../../../packages/contracts/src/broker-connections.ts';
import { PersonalCapabilitiesSchema } from '../../../../packages/contracts/src/personal-capabilities.ts';
import type { ApiClient } from '../shared/api.ts';
import { ErrorNotice } from '../shared/ui.tsx';
export function BrokerConnections({ items }: { items: BrokerConnectionCatalog }): ReactNode {
  const t = useI18n();
  return (
    <section aria-label={t('多券商接入与支持范围')}>
      <h3>{t('多券商接入与支持范围')}</h3>
      <p>
        {t(
          '这是当前配置和适配范围，不是实时连接检查。未连接保留 BLOCKED；配置存在仍需验证。合成输入不代表连接券商。',
        )}
      </p>
      <p>
        {t(
          '持仓与现金读取在持仓简报中显式授权；连接与断开在设置中统一管理。以下说明不授予交易权限。',
        )}
      </p>
      {items.map((row) => (
        <article key={row.id} className="broker-capability">
          <h4>
            {row.id} · {row.state === 'BLOCKED' ? t('BLOCKED · 未连接') : t('已配置 · 连接未验证')}
          </h4>
          <p>
            {row.implementation === 'READ_ADAPTER'
              ? t('已有只读适配：账户、持仓、现金。')
              : t('适配规划，尚无可调用接口。')}
          </p>
          <p>{t('以下地区、权限与限制说明保留来源原文。')}</p>
          <dl>
            <dt>{t('地区与账户')}</dt>
            <dd>{row.region}</dd>
            <dt>{t('权限')}</dt>
            <dd>{row.permissions}</dd>
            <dt>{t('限制与待验证项')}</dt>
            <dd>{row.limitation}</dd>
          </dl>
          <p>
            {t('账户环境未验证 · LIVE写入未开放 · 资料核对 {date} · ', { date: row.reviewedOn })}
            <a href={row.documentation} target="_blank" rel="noreferrer">
              {t('官方说明')}
            </a>
          </p>
        </article>
      ))}
    </section>
  );
}
export function BrokerConnectionDiscovery({ client }: { client: ApiClient }): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <section>
      <button
        type="button"
        aria-expanded={open}
        data-feature-target="brokers"
        onClick={() => setOpen(!open)}
      >
        {open ? t('收起多券商支持范围') : t('查看多券商接入与支持范围')}
      </button>
      {open && <LoadBrokerConnections client={client} />}
    </section>
  );
}
function LoadBrokerConnections({ client }: { client: ApiClient }): ReactNode {
  const t = useI18n();
  const [items, setItems] = useState<BrokerConnectionCatalog | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    const controller = new AbortController();
    void client
      .get('/api/capabilities/personal', PersonalCapabilitiesSchema, controller.signal)
      .then((report) => {
        if (!controller.signal.aborted) setItems(report.brokerConnections ?? null);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure);
      });
    return () => controller.abort();
  }, [client]);
  return (
    <>
      <ErrorNotice error={error} />
      {items ? (
        <BrokerConnections items={items} />
      ) : (
        !error && <p role="status">{t('正在读取券商适配说明…')}</p>
      )}
    </>
  );
}
