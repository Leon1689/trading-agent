import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { PhoneQr } from '../../shared/PhoneQr.tsx';
import './phone-install.css';
import type { ApiClient } from '../../shared/api.ts';
import { useI18n } from '../../shared/i18n.tsx';
import {
  PhoneAdminSchema,
  type PhoneAdmin,
} from '../../../../../packages/contracts/src/private-mobile.ts';
type Props = { client: ApiClient; accountId: string; selectionRevision: number };
function AccessPanel({ client, accountId, selectionRevision }: Props): ReactNode {
  const t = useI18n();
  const [status, setStatus] = useState<PhoneAdmin | null>(null);
  const [error, setError] = useState<'load' | 'review' | null>(null);
  const [showOrigin, setShowOrigin] = useState(false);
  const [research, setResearch] = useState(false);
  const [costs, setCosts] = useState(false);
  const [code, setCode] = useState('');
  const [hours, setHours] = useState('4');
  const [questions, setQuestions] = useState('12');
  const [busy, setBusy] = useState(false);
  const action = useRef(false);
  const current = useRef<AbortController | null>(null);
  const clear = useCallback(() => {
    setShowOrigin(false);
    setCode('');
    setCosts(false);
    setResearch(false);
  }, []);
  const load = useCallback(async () => {
    if (action.current || current.current || document.hidden) return;
    const ctl = new AbortController();
    current.current = ctl;
    try {
      const view = await client.get('/api/human/mobile', PhoneAdminSchema, ctl.signal);
      if (!ctl.signal.aborted) {
        setError((old) => (old === 'review' && view.pending ? old : null));
        setStatus(view);
      }
    } catch {
      if (!ctl.signal.aborted) {
        setError('load');
        setStatus(null);
      }
    } finally {
      if (current.current === ctl) current.current = null;
    }
  }, [client]);
  useEffect(() => {
    void load();
    const tick = window.setInterval(() => void load(), 5000);
    const hide = (): void => {
      current.current?.abort();
      current.current = null;
      setStatus(null);
      clear();
    };
    const resume = (): void => {
      void load();
    };
    const visibility = (): void => {
      if (document.hidden) hide();
      else resume();
    };
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      current.current?.abort();
      window.clearInterval(tick);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', resume);
    };
  }, [load, clear]);
  useEffect(() => {
    clear();
  }, [status?.revision, clear]);
  async function commit(revoke: boolean): Promise<void> {
    if (action.current || !status) return;
    action.current = true;
    current.current?.abort();
    const ctl = new AbortController();
    current.current = ctl;
    setBusy(true);
    setError(null);
    const input = revoke
      ? { revision: status.revision }
      : {
          code,
          permissions: { research, costs },
          hours: Number(hours),
          questions: Number(questions),
          selection: { accountId: accountId || null, revision: selectionRevision },
        };
    clear();
    try {
      const view = await client.write(
        revoke ? '/api/human/mobile/revoke' : '/api/human/mobile/link',
        input,
        PhoneAdminSchema,
        'POST',
        ctl.signal,
      );
      if (!ctl.signal.aborted) setStatus(view);
    } catch {
      if (!ctl.signal.aborted) {
        setError('review');
        setStatus(null);
      }
    } finally {
      if (current.current === ctl) current.current = null;
      action.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      {error === 'load' && <p role="alert">{t('暂时无法核对手机连接。')}</p>}
      {error === 'review' && <p role="alert">{t('请核对手机显示的数字、权限和有效时间。')}</p>}
      {status && !status.enabled && (
        <p>{t('手机入口默认关闭。请用 Hub 的私人访问选项启动，勿转发本机工作台或 IBKR。')}</p>
      )}
      {status?.enabled && (
        <>
          <p>{t('配对不会允许手机确认交易。切换账户、退出或重启后需重新申请。')}</p>
          {status.linked ? (
            <>
              <strong>{t('设备已配对')}</strong>
              <p>
                {t('配对有效至')} {status.expiresAt && new Date(status.expiresAt).toLocaleString()}
              </p>
              {status.permissions?.research && (
                <p>{t('本次还可提问 {count} 次', { count: status.remaining })}</p>
              )}
              {status.permissions?.costs && <p>{t('个人账本 · 已授权手机')}</p>}
            </>
          ) : (
            <>
              {!status.pending && status.origin && (
                <div className="phone-install">
                  <button
                    type="button"
                    className="plain"
                    aria-expanded={showOrigin}
                    onClick={() => setShowOrigin((value) => !value)}
                  >
                    {t('扫码打开私人页')}
                  </button>
                  {showOrigin && (
                    <div className="phone-install-body">
                      <PhoneQr value={status.origin} label={t('私人手机页二维码')} side={222} />
                      <div>
                        <p>{t('用已连接 Tailscale 的手机扫码并申请连接。')}</p>
                        <code>{status.origin}</code>
                      </div>
                    </div>
                  )}
                </div>
              )}
              {status.pending && (
                <fieldset disabled={busy}>
                  <legend>{t('已收到配对申请')}</legend>
                  <label>
                    {t('手机显示的 8 位数字')}
                    <input
                      type="text"
                      autoComplete="off"
                      inputMode="numeric"
                      maxLength={8}
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                    />
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      disabled={!status.model}
                      checked={research}
                      onChange={(e) => setResearch(e.target.checked)}
                    />
                    {t('允许研究对话和公开工具，按模型用量计费')}
                  </label>
                  {research && (
                    <label>
                      {t('可提问次数')}
                      <input
                        type="number"
                        min="1"
                        max="100"
                        step="1"
                        value={questions}
                        onChange={(e) => setQuestions(e.target.value)}
                      />
                    </label>
                  )}
                  <label className="check">
                    <input
                      type="checkbox"
                      disabled={!status.ledger}
                      checked={costs}
                      onChange={(e) => setCosts(e.target.checked)}
                    />
                    {t('允许手机查看当前范围的个人持股成本')}
                  </label>
                  <label>
                    {t('授权时长（小时）')}
                    <select value={hours} onChange={(e) => setHours(e.target.value)}>
                      <option>1</option>
                      <option>4</option>
                      <option>8</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => void commit(false)}
                    disabled={
                      busy ||
                      (!research && !costs) ||
                      code.length !== 8 ||
                      !/^(?:[1-9]\d?|100)$/.test(questions)
                    }
                  >
                    {t('只连接这部手机')}
                  </button>
                </fieldset>
              )}
            </>
          )}
          {(status.linked || status.pending) && (
            <button type="button" disabled={busy} onClick={() => void commit(true)}>
              {t('撤销手机连接')}
            </button>
          )}
        </>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setError(null);
          void load();
        }}
      >
        {t('核对连接状态')}
      </button>
    </>
  );
}
export function PhoneAccess(props: Props): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <details className="mobile-access" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{t('手机与电脑配对')}</summary>
      {open && <AccessPanel {...props} key={props.selectionRevision} />}
    </details>
  );
}
