import { BrokerConnections } from './BrokerConnections.tsx';
import { useI18n } from '../shared/i18n.tsx';
import { IntegrationCapabilities } from './IntegrationCapabilities.tsx';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { PersonalCapabilitiesSchema } from '../../../../packages/contracts/src/personal-capabilities.ts';
import type { PersonalCapabilities as Report } from '../../../../packages/contracts/src/personal-capabilities.ts';
import type { ApiClient } from '../shared/api.ts';
import { ErrorNotice } from '../shared/ui.tsx';

export function PersonalCapabilities({ client }: { client: ApiClient }): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <section aria-label={t('个人版功能与限额')}>
      <button
        type="button"
        aria-expanded={open}
        data-feature-target="capabilities"
        onClick={() => setOpen(!open)}
      >
        {open ? t('收起功能与限额') : t('查看功能与限额')}
      </button>
      {open && <CapabilityReport client={client} />}
    </section>
  );
}
function CapabilityReport({ client }: { client: ApiClient }): ReactNode {
  const t = useI18n();
  const enabled = (value: boolean): string => (value ? t('已启用配置') : t('未启用'));

  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [refresh, setRefresh] = useState(0);
  const [pending, setPending] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    setPending(true);
    setReport(null);
    setError(null);
    void client
      .get('/api/capabilities/personal', PersonalCapabilitiesSchema, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setReport(value);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure);
      })
      .finally(() => {
        if (!controller.signal.aborted) setPending(false);
      });
    return () => controller.abort();
  }, [client, refresh]);
  return (
    <div className="personal-capabilities">
      <h3>{t('个人版 · 无应用付费墙')}</h3>
      <p>
        {t(
          '这里不出售或管理 Pro 订阅。模型 API、行情订阅和券商费用由相应服务商收取，本页不读取其账单或额度。',
        )}
      </p>
      <button type="button" disabled={pending} onClick={() => setRefresh((value) => value + 1)}>
        {t('刷新当前配置')}
      </button>
      {pending && <p role="status">{t('正在读取本地功能配置…')}</p>}
      <ErrorNotice error={error} />
      {report && (
        <>
          <p className="notice">
            {t(
              '以下是当前进程加载的配置，不代表外部连接已通过验证。修改项目配置后需要重启应用，再刷新此页；这里不会修改权限或启动任务。',
            )}
          </p>
          <dl className="capability-limits">
            <div>
              <dt>{t('模型对话')}</dt>
              <dd>
                {enabled(report.model.enabled)}
                {t('；运行器')}
                {report.model.runnerAvailable ? t('已装配') : t('不可用')}
              </dd>
            </div>
            <div>
              <dt>{t('每轮模型 / 工具调用上限')}</dt>
              <dd>
                {report.model.maxModelCalls} / {report.model.maxToolCalls} {t('次')}
              </dd>
            </div>
            <div>
              <dt>{t('单次回复 token 上限')}</dt>
              <dd>
                {report.model.maxTokens}
                {t('（还受模型上限约束）')}
              </dd>
            </div>
            <div>
              <dt>{t('会话消息预算 / 单轮期限')}</dt>
              <dd>
                {report.model.maxMessages} {t('条 /')}
                {report.model.timeoutMs} {t('毫秒；压缩启用时由原生压缩处理历史')}
              </dd>
            </div>
            <div>
              <dt>{t('交易任务与原生工具')}</dt>
              <dd>
                {report.tradingTaskCount}{' '}
                {t('个交易任务；read / bash / edit / write 等按独立权限另计，实际清单见每轮对话')}
              </dd>
            </div>
            <div>
              <dt>{t('策略监控')}</dt>
              <dd>
                {enabled(report.monitoring.enabled)}
                {t('；最多')}
                {report.monitoring.maxActiveMonitors} {t('个并行监控；检查周期')}
                {report.monitoring.pollMs} {t('毫秒')}
              </dd>
            </div>
            <div>
              <dt>{t('后台提醒')}</dt>
              <dd>{enabled(report.remindersEnabled)}</dd>
            </div>
            <div>
              <dt>{t('上传限制')}</dt>
              <dd>
                {t('请求')}
                {report.uploads.requestBytes} {t('字节；单份文本')}
                {report.uploads.textFileBytes} {t('字节；单张图片')}
                {report.uploads.imageBytes} {t('字节。实际还受文件类型及会话总量约束。')}
              </dd>
            </div>
            <div>
              <dt>{t('交易环境')}</dt>
              <dd>
                {report.execution}
                {t('；任何下单仍须逐笔 Human in the loop，LIVE 未授权')}
              </dd>
            </div>
          </dl>
          <h4>{t('数据源配置（未经本页连接验证）')}</h4>
          <p>
            {t('来源模式：')}
            {report.dataSources.mode === 'synthetic' ? t('合成样本') : t('外部数据')}
            {t('。配置存在不代表凭据有效、行情已订阅或账户可用。')}
          </p>
          <ul>
            <li>FMP：{enabled(report.dataSources.fmp)}</li>
            <li>Alpaca：{enabled(report.dataSources.alpaca)}</li>
            <li>
              {t('IBKR 只读：')}
              {enabled(report.dataSources.ibkrRead)}
            </li>
            <li>
              {t('预测研究：')}
              {enabled(report.dataSources.prediction)}
            </li>
          </ul>
          <IntegrationCapabilities items={report.integrations} />
          {report.brokerConnections && <BrokerConnections items={report.brokerConnections} />}
          <h4>{t('BOBBY Pro 功能的个人版对照')}</h4>
          <ul>
            <li>
              {t('并行策略：个人版配置最多')}
              {report.monitoring.maxActiveMonitors}{' '}
              {t(
                '个监控；可在 strategyMonitoring.maxActiveMonitors 配置至少10个。并行监控不等于自动下单。',
              )}
            </li>
            <li>
              {t('跨策略权重与定期再平衡：完整流程尚未完成，不能将现有单次研究当作持续调仓。')}
            </li>
            <li>
              {t(
                '跨会话习惯：对话中的“管理跨会话偏好”支持来源、版本和删除，提供模型需要逐轮选择；真实模型效果尚待验证。',
              )}
            </li>
            <li>
              {t(
                '跨策略统一仓位、止损及频率约束：完整全策略执行验收尚未完成；现有逐策略限制不构成自动审批。',
              )}
            </li>
          </ul>
        </>
      )}
    </div>
  );
}
