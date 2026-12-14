import { useI18n } from '../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { enablePresentation, disablePresentation } from '../shared/pwa-registration.ts';

export function PwaAccess(): ReactNode {
  const t = useI18n();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const current = useRef(true);
  useEffect(() => {
    current.current = true;
    return () => {
      current.current = false;
    };
  }, []);
  const supported = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  return (
    <details className="mobile-access">
      <summary>{t('移动端与主屏幕访问')}</summary>
      <p>
        {t(
          '界面可在手机宽度使用。需要浏览器连接同一个已授权服务；仅绑定本机的服务不能直接从另一台手机访问。添加主屏幕不会扩大网络或券商权限。',
        )}
      </p>
      <p className="fine-print">
        {t(
          '启用后只缓存界面静态文件，不缓存聊天、账户、审批或认证响应。离线时不能读取最新账户、运行研究或确认订单；重新连接后仍需有效会话。',
        )}
      </p>
      <button
        type="button"
        disabled={!supported || busy}
        onClick={() => {
          setBusy(true);
          setNotice(t('正在准备静态界面…'));
          void enablePresentation(navigator.serviceWorker, location.origin)
            .then(() => {
              if (current.current)
                setNotice(
                  t(
                    '已注册主屏幕支持。请用浏览器菜单“安装应用”或“添加到主屏幕”；是否提供安装入口由浏览器决定。首次启用后刷新以使用静态缓存。',
                  ),
                );
            })
            .catch(() => {
              if (current.current)
                setNotice(
                  t(
                    '未能启用主屏幕支持。请使用已构建的本地服务或HTTPS，并检查浏览器支持；开发预览不提供该功能。',
                  ),
                );
            })
            .finally(() => {
              if (current.current) setBusy(false);
            });
        }}
      >
        {t('启用主屏幕访问')}
      </button>
      <button
        type="button"
        disabled={!supported || busy}
        onClick={() => {
          setBusy(true);
          void disablePresentation(navigator.serviceWorker, caches, location.origin)
            .then(() => {
              if (current.current)
                setNotice(
                  t(
                    '已取消本应用的主屏幕注册并清除静态缓存；请刷新以结束当前页面的离线控制。聊天、账户和审计记录未删除。',
                  ),
                );
            })
            .catch((error: unknown) => {
              if (current.current)
                setNotice(
                  error instanceof Error
                    ? error.message
                    : t('未能完整关闭主屏幕访问，请刷新后重试。'),
                );
            })
            .finally(() => {
              if (current.current) setBusy(false);
            });
        }}
      >
        {t('关闭并清除本应用静态缓存')}
      </button>
      {!supported && (
        <p role="status">{t('当前浏览器不支持主屏幕所需的Service Worker，请使用普通网页。')}</p>
      )}
      {notice && <p role="status">{notice}</p>}
    </details>
  );
}
