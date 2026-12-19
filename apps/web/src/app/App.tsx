import { AgentMark } from '../shared/AgentMark.tsx';
import { ChatModelSchema } from '../features/chat/Discussion.tsx';
import type { PersonalRecordRemoval } from '../../../../packages/contracts/src/personal-records.ts';
import { PersonalRecordSettings } from './PersonalRecordSettings.tsx';
import { UiInputError } from '../shared/input-error.ts';
import { useI18n, LanguageProvider, translator } from '../shared/i18n.tsx';
import { useAccountSelection } from './useAccountSelection.ts';
import { ConnectionStatus } from './ConnectionStatus.tsx';
import { PwaAccess } from './PwaAccess.tsx';
import { useDesktopDelivery } from '../features/inbox/useDesktopDelivery.ts';
import { PersonalCapabilities } from './PersonalCapabilities.tsx';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { PhonePanel } from '../features/inbox/PhoneAlerts.tsx';
import { useModal } from './useModal.ts';
import { FeatureFinder } from './FeatureFinder.tsx';
import { FeatureArrival } from './FeatureArrival.tsx';
import { destinations } from './feature-directory.ts';
import type { FeatureLink, Workspace } from './feature-directory.ts';
import type { FormEvent, ReactNode } from 'react';
import type { z } from 'zod';
import { ApiClient } from '../shared/api.ts';
import { BootstrapSchema, DisplaySettingsSchema, display } from '../shared/models.ts';
import { ErrorNotice } from '../shared/ui.tsx';
import { ProfileSettings } from './ProfileSettings.tsx';
import { PersonalDataSettings } from './PersonalDataSettings.tsx';
import { BrokerReadSettings } from './BrokerReadSettings.tsx';
import { UnifiedSearch } from './UnifiedSearch.tsx';
import type { SearchHit } from './UnifiedSearch.tsx';

type View = Workspace;
const ChatFeature = lazy(async () => ({
  default: (await import('../features/chat/ChatFeature.tsx')).ChatFeature,
}));
const PositionsFeature = lazy(async () => ({
  default: (await import('../features/positions/PositionsFeature.tsx')).PositionsFeature,
}));
const PhonePairDialog = lazy(async () => ({
  default: (await import('../features/inbox/PhonePairDialog.tsx')).PhonePairDialog,
}));
const InboxFeature = lazy(async () => ({
  default: (await import('../features/inbox/InboxFeature.tsx')).InboxFeature,
}));
export function Settings({
  client,
  current,
  onClose,
  arrival,
  onRecordRemoved,
  onUpdate,
}: {
  client: ApiClient;
  current: z.infer<typeof DisplaySettingsSchema>;
  arrival?: ReactNode;
  onRecordRemoved?: (row: PersonalRecordRemoval) => void;
  onClose: () => void;
  onUpdate: (value: z.infer<typeof DisplaySettingsSchema>) => void;
}): ReactNode {
  const t = useI18n();
  const dialog = useModal();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [profileVersion, setProfileVersion] = useState(0);
  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    const form = new FormData(event.currentTarget);
    try {
      onUpdate(
        await client.write(
          '/api/settings',
          {
            revision: current.revision,
            language: form.get('language'),
            timezone: form.get('timezone'),
          },
          DisplaySettingsSchema,
          'PATCH',
        ),
      );
      onClose();
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="settings-dialog"
      aria-labelledby="settings-title"
      onCancel={onClose}
    >
      <header className="section-heading">
        <h2 id="settings-title">{t('个人设置')}</h2>
        <button type="button" onClick={onClose} aria-label={t('关闭设置')}>
          ×
        </button>
      </header>
      {arrival}
      <form
        key={current.revision}
        onSubmit={(event) => {
          void save(event);
        }}
      >
        <label>
          {t('语言偏好')}
          <select data-feature-target="language" name="language" defaultValue={current.language}>
            <option value="zh">{t('简体中文')}</option>
            <option value="zh-TW">{t('繁體中文')}</option>
            <option value="en">English</option>
          </select>
        </label>
        <label>
          {t('IANA时区')}
          <input name="timezone" defaultValue={current.timezone} required />
        </label>
        <ErrorNotice error={error} />
        <button className="primary" type="submit" disabled={busy}>
          {busy ? t('保存中…') : t('保存偏好')}
        </button>
      </form>
      <PwaAccess />
      <PersonalCapabilities client={client} />
      <ProfileSettings key={profileVersion} client={client} />
      <BrokerReadSettings client={client} />
      <PersonalRecordSettings client={client} onRemoved={onRecordRemoved} />
      <PersonalDataSettings
        client={client}
        onCleared={async () => {
          setProfileVersion((value) => value + 1);
          onUpdate(await client.get('/api/settings', DisplaySettingsSchema));
        }}
      />
      <details>
        <summary>{t('模型与原生能力')}</summary>
        <p>
          {t(
            '模型、券商连接与文件/Shell权限分别配置。原生会话、资源发现、压缩、终端、扩展和基础工具继续保留；本界面不会隐式扩大它们的权限。',
          )}
        </p>
        <p>{t('使用项目配置文件设置模型和凭据环境变量。请勿把 API Key 写进聊天或订单备注。')}</p>
      </details>
    </dialog>
  );
}

export function App(): ReactNode {
  const [client] = useState(() => new ApiClient());
  const [bootstrap, setBootstrap] = useState<z.infer<typeof BootstrapSchema> | null>(null);
  const [language, setLanguage] = useState<z.infer<typeof DisplaySettingsSchema>['language']>('zh');
  const t = translator(language);
  useEffect(() => {
    document.documentElement.lang =
      language === 'zh' ? 'zh-Hans' : language === 'zh-TW' ? 'zh-Hant' : 'en';
  }, [language]);
  const [view, setView] = useState<View>('chat');
  const accountContext = useAccountSelection(client, bootstrap !== null);
  const accountId = accountContext.selection?.accountId ?? '';
  const accountReady = !accountContext.busy && accountContext.selection !== null;
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const phonePanel = useRef<PhonePanel>(null);
  const [settings, setSettings] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState(false);
  const [finder, setFinder] = useState(false);
  const [landing, setLanding] = useState<FeatureLink | null>(null);
  function locate(item: FeatureLink): void {
    setFinder(false);
    const { view: destination } = destinations[item.target];
    if (destination === 'settings') setSettings(true);
    else if (destination === 'search') setSearch(true);
    else setView(destination);
    setLanding(item);
  }
  const [removedRecord, setRemovedRecord] = useState<PersonalRecordRemoval | null>(null);
  const [searchTarget, setSearchTarget] = useState<SearchHit | null>(null);
  const [searchRevision, setSearchRevision] = useState(accountContext.selection?.revision);
  if (searchRevision !== accountContext.selection?.revision) {
    setPhoneOpen(false);
    setSearchRevision(accountContext.selection?.revision);
    setSearchTarget(null);
    setSearch(false);
  }
  const connected = bootstrap !== null;
  const [signingOut, setSigningOut] = useState(false);
  useEffect(() => {
    if (!connected) return;
    return client.observeSession((reason) => {
      setBootstrap(null);
      setPhoneOpen(false);
      setSettings(false);
      setFinder(false);
      setLanding(null);
      setSearch(false);
      setSearchTarget(null);
      setRemovedRecord(null);
      setView('chat');
      if (reason !== 'logout')
        setError(new UiInputError('会话已失效，请从启动链接重新连接。未完成的写入请先核对结果。'));
    });
  }, [client, connected]);
  const delivery = useDesktopDelivery(client, bootstrap !== null, () => setView('inbox'), t);
  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    setLoading(true);
    setError(null);
    void client
      .connect(controller.signal)
      .then(() => client.get('/api/bootstrap', BootstrapSchema, controller.signal))
      .then((value) => {
        if (current) {
          setBootstrap(value);
          setLanguage(value.settings.language);
        }
      })
      .catch((failure) => {
        if (current) setError(failure);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
      controller.abort();
    };
  }, [client, attempt]);
  const arrival = landing && bootstrap && (
    <FeatureArrival key={landing.id} item={landing} onDone={() => setLanding(null)} />
  );
  async function logout(): Promise<void> {
    if (signingOut) return;
    setSigningOut(true);
    delivery.stop();
    try {
      await client.logout();
      setError(
        new Error(t('已退出本次浏览器会话。本地记录没有删除；再次使用请打开启动认证链接。')),
      );
    } catch {
      setError(new UiInputError('已隐藏本页内容。服务端退出结果未知，请检查连接并核对会话。'));
    } finally {
      setSigningOut(false);
    }
  }
  return (
    <LanguageProvider language={language} timeZone={bootstrap?.settings.timezone ?? 'UTC'}>
      <div className="app-shell" data-screen={view}>
        <a className="skip-link" href="#main">
          {t('跳转到主要内容')}
        </a>
        <header className="app-header">
          <a className="brand" href="/" aria-label={t('trading agent 首页')}>
            <AgentMark />
            <div>trading agent</div>
          </a>
          {bootstrap && (
            <nav className="primary-nav" aria-label={t('主要导航')}>
              <button
                type="button"
                aria-current={view === 'chat' ? 'page' : undefined}
                onClick={() => setView('chat')}
              >
                <svg
                  aria-hidden="true"
                  data-icon="chats"
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  fill="none"
                >
                  <path d="M4 4h16v12H9l-5 4Z M8 8h8M8 12h5" />
                </svg>{' '}
                {t('对话')}
              </button>
              <button
                type="button"
                aria-current={view === 'positions' ? 'page' : undefined}
                onClick={() => setView('positions')}
              >
                <svg
                  aria-hidden="true"
                  data-icon="positions"
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  fill="none"
                >
                  <path d="M11 3a9 9 0 1 0 10 10H11ZM15 3v6h6A8 8 0 0 0 15 3Z" />
                </svg>{' '}
                {t('持仓简报')}
              </button>
              <button
                type="button"
                aria-current={view === 'inbox' ? 'page' : undefined}
                onClick={() => setView('inbox')}
              >
                <svg
                  aria-hidden="true"
                  data-icon="inbox"
                  viewBox="0 0 24 24"
                  width="18"
                  height="18"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  fill="none"
                >
                  <path d="M3 13 6 5h12l3 8v6H3ZM3 13h5l2 2h4l2-2h5" />
                </svg>{' '}
                {t('收件箱')}
              </button>
            </nav>
          )}
          <div className="header-actions">
            <span className="environment">
              {bootstrap ? display(bootstrap.capabilities.execution) : t('本地工作台')}{' '}
              {t('· 人工确认')}
            </span>
            {bootstrap && (
              <>
                <button
                  type="button"
                  className="pair-phone"
                  disabled={!accountReady}
                  aria-label={t('扫码绑定手机')}
                  title={t('扫码绑定手机')}
                  aria-haspopup={view === 'inbox' ? undefined : 'dialog'}
                  onClick={() => {
                    if (phonePanel.current) phonePanel.current.showCode();
                    else setPhoneOpen(true);
                  }}
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    width="19"
                    height="19"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinejoin="round"
                  >
                    <path d="M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM14 13v4h3v4M17 14h4v3M20 21h2M13 21h1" />
                  </svg>
                  <span>{t('扫码绑定手机')}</span>
                </button>
                <button
                  className="find-feature"
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => setFinder(true)}
                >
                  {t('找功能')}
                </button>
                <button type="button" aria-haspopup="dialog" onClick={() => setSearch(true)}>
                  {t('搜索')}
                </button>
                <button type="button" aria-haspopup="dialog" onClick={() => setSettings(true)}>
                  {t('设置')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void logout();
                  }}
                >
                  {t('退出')}
                </button>
              </>
            )}
          </div>
        </header>
        <ConnectionStatus />

        {bootstrap && (
          <aside className="account-context" aria-label={t('当前账户范围')}>
            <p>
              {t('当前账户：')}
              <strong>{accountId || t('未限定账户')}</strong> {t('· 选择版本')}{' '}
              {accountContext.selection?.revision ?? t('待核对')}
            </p>
            <details className="account-info">
              <summary>{t('账户切换说明')}</summary>
              <p className="fine-print">
                {t(
                  '在持仓简报中切换账户会使本浏览器旧确认卡失效，并清除界面授权。已提交订单不会自动撤销；执行状态不明时须刷新对账。',
                )}
              </p>
            </details>
            {accountContext.busy && <p role="status">{t('正在核对服务端账户选择…')}</p>}
            <ErrorNotice error={accountContext.error} />
            {accountContext.error !== null && (
              <button
                type="button"
                onClick={() => {
                  void accountContext.refresh();
                }}
              >
                {t('重新核对账户选择')}
              </button>
            )}
          </aside>
        )}
        <main id="main" tabIndex={-1}>
          {signingOut && <p role="status">{t('正在退出本次会话…')}</p>}
          {loading && (
            <p className="loading" role="status">
              {t('正在连接本地工作台…')}
            </p>
          )}
          {error !== null && (
            <div className="auth-state">
              <ErrorNotice error={error} />
              {!bootstrap && (
                <>
                  <p>
                    {t('请使用本次应用启动时打印的')}
                    <code>/auth?token=…</code> {t('链接认证。认证令牌不会保存进浏览器持久存储。')}
                  </p>
                  <button type="button" onClick={() => setAttempt((value) => value + 1)}>
                    {t('重新检查连接')}
                  </button>
                </>
              )}
            </div>
          )}
          <Suspense fallback={<p role="status">{t('正在加载工作区…')}</p>}>
            {bootstrap && accountReady && view === 'chat' && (
              <ChatFeature
                model={ChatModelSchema.safeParse(bootstrap.capabilities.chat).data}
                selectionRevision={accountContext.selection?.revision ?? 0}
                key={accountContext.selection?.revision}
                client={client}
                accountId={accountId}
                onOrder={() => setView('inbox')}
                searchTarget={searchTarget}
                removedRecord={removedRecord}
              />
            )}
            {bootstrap && accountReady && view === 'positions' && (
              <PositionsFeature
                key={accountContext.selection?.revision}
                client={client}
                accountId={accountId}
                selectionRevision={accountContext.selection?.revision ?? 0}
                onAccount={(value) => {
                  void accountContext.select(value);
                }}
              />
            )}
            {bootstrap && accountReady && view === 'inbox' && (
              <InboxFeature
                phonePanelRef={phonePanel}
                selectionRevision={accountContext.selection?.revision ?? 0}
                key={accountContext.selection?.revision}
                client={client}
                accountId={accountId}
                delivery={delivery}
                highlightId={searchTarget?.kind === 'NOTIFICATION' ? searchTarget.id : undefined}
              />
            )}
          </Suspense>
        </main>
        <footer className="app-footer">
          <span>{t('研究与计算不等于执行授权')}</span>
          <span>{t('IBKR PAPER 需逐笔人工确认 · LIVE 未启用')}</span>
        </footer>
        {phoneOpen && bootstrap && accountReady && (
          <Suspense fallback={<p role="status">{t('正在加载工作区…')}</p>}>
            <PhonePairDialog
              client={client}
              onClose={() => setPhoneOpen(false)}
              onInbox={() => {
                setPhoneOpen(false);
                setView('inbox');
              }}
            />
          </Suspense>
        )}
        {finder && bootstrap && (
          <FeatureFinder onClose={() => setFinder(false)} onChoose={locate} />
        )}
        {!settings && !search && arrival}
        {settings && bootstrap && (
          <Settings
            arrival={arrival}
            client={client}
            current={bootstrap.settings}
            onRecordRemoved={(row) => {
              setSearchTarget(null);
              setRemovedRecord(row);
            }}
            onClose={() => {
              setSettings(false);
              setLanding(null);
            }}
            onUpdate={(value) => {
              setBootstrap((current) => current && { ...current, settings: value });
              setLanguage(value.language);
            }}
          />
        )}
        {search && bootstrap && accountReady && (
          <UnifiedSearch
            arrival={arrival}
            client={client}
            onClose={() => {
              setSearch(false);
              setLanding(null);
            }}
            onOpen={(hit) => {
              setSearchTarget(hit);
              setView(hit.kind === 'NOTIFICATION' ? 'inbox' : 'chat');
            }}
          />
        )}
      </div>
    </LanguageProvider>
  );
}
