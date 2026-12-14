import { BrokerCheckList } from '../shared/BrokerChecks.tsx';
import { brokerReadChanged } from '../shared/broker-read-events.ts';
import { useI18n } from '../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { BrokerReadStatusSchema } from '../../../../packages/contracts/src/broker-read-connection.ts';
import type { BrokerReadStatus } from '../../../../packages/contracts/src/broker-read-connection.ts';
import type { ApiClient } from '../shared/api.ts';
import { ErrorNotice } from '../shared/ui.tsx';

export function BrokerReadSettings({ client }: { client: ApiClient }): ReactNode {
  const t = useI18n();
  const [allowed, setAllowed] = useState(false);
  const [status, setStatus] = useState<BrokerReadStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [message, setMessage] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function run(action: 'status' | 'connect' | 'disconnect'): Promise<void> {
    if (!allowed || busy || (action !== 'status' && !status)) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    setMessage('');
    try {
      const value = await client.write(
        `/api/human/broker-read/${action}`,
        {
          allowedScopes: ['broker'],
          ...(action === 'status' ? {} : { revision: status!.revision, humanReviewed: true }),
        },
        BrokerReadStatusSchema,
        'POST',
        controller.signal,
      );
      if (action !== 'status') brokerReadChanged();
      if (controller.signal.aborted) return;
      setStatus(value);
      if (action !== 'status')
        setMessage(
          action === 'connect'
            ? value.lastCheck?.checks?.some((row) => row.outcome !== 'ALL_LISTED')
              ? t('部分白名单账户未能核对。只读入口已启用，请逐家查看结果。')
              : t('白名单账户读取核对成功，只读入口已启用。此结果是本次检查记录。')
            : t('只读入口已断开；新的券商读取会被拒绝，在途读取结果会被丢弃。重启后仍保持断开。'),
        );
    } catch (failure) {
      if (!controller.signal.aborted) {
        setError(failure);
        setStatus(null);
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  function confirm(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    if (values.get('reviewed') !== 'on') return;
    void run(values.get('action') === 'disconnect' ? 'disconnect' : 'connect');
  }
  return (
    <details className="broker-read-settings">
      <summary>{t('券商只读连接')}</summary>
      <p>
        {t(
          '统一管理本应用所有已配置券商的只读入口。连接时核对返回的白名单账户；首次配置、Gateway登录或OAuth授权需另行完成。',
        )}
      </p>
      <p>
        {t(
          '断开覆盖IBKR、RockFlow、moomoo和Webull读取，但不退出Gateway、不撤销OAuth令牌、不删除历史数据、不撤单或关闭独立PAPER执行。',
        )}
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={allowed}
          onChange={(event) => {
            request.current?.abort();
            setAllowed(event.target.checked);
            setStatus(null);
            setError(null);
            setMessage('');
            setBusy(false);
          }}
        />
        {t('允许本页查看和管理券商只读连接')}
      </label>
      <button
        type="button"
        disabled={!allowed || busy}
        onClick={() => {
          void run('status');
        }}
      >
        {t('刷新只读连接状态')}
      </button>
      <ErrorNotice error={error} />
      {message && <p role="status">{message}</p>}
      {allowed && status && (
        <section aria-label={t('券商只读连接状态')}>
          <h4>
            {status.status === 'DISCONNECTED'
              ? t('已断开')
              : status.status === 'UNCONFIGURED'
                ? t('尚未配置')
                : t('只读入口已启用')}
          </h4>
          <p>
            {t('数据来源：')}
            {status.mode === 'synthetic' ? t('明确合成输入，非券商联调') : t('券商只读配置')}{' '}
            {t('· 连接版本')}
            {status.revision}
          </p>
          <p>
            {t('配置白名单：')}
            {status.accountIds.length ? status.accountIds.join('、') : t('尚未配置账户')}
          </p>
          {status.lastCheck ? (
            <p>
              {t('上次成功检查：')}
              {status.lastCheck.checkedAt} {t('· 来源')}
              {status.lastCheck.source} {t('· 账户')} {status.lastCheck.accountIds.join('、')}
              {t('。这不是持续在线或执行授权证明。')}
            </p>
          ) : (
            <p>{t('尚无当前配置的成功检查记录；启用状态不表示任何券商已经登录。')}</p>
          )}
          <BrokerCheckList checks={status.lastCheck?.checks} history />
          <form key={status.revision} onSubmit={confirm}>
            <fieldset disabled={busy}>
              <legend>{t('本人确认只读连接操作')}</legend>
              <label>
                {t('操作')}
                <select name="action" defaultValue={status.enabled ? 'disconnect' : 'connect'}>
                  <option
                    value="connect"
                    disabled={!status.configured || !status.accountIds.length}
                  >
                    {t('连接并检查白名单账户')}
                  </option>
                  <option value="disconnect">{t('断开本应用只读入口')}</option>
                </select>
              </label>
              <label className="check">
                <input name="reviewed" type="checkbox" required />
                {t('我已核对只读范围，知道Gateway登录与PAPER执行权限独立管理')}
              </label>
              <button>{busy ? t('正在核对…') : t('人工确认只读连接操作')}</button>
            </fieldset>
          </form>
        </section>
      )}
    </details>
  );
}
