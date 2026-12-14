import { useI18n } from '../shared/i18n.tsx';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
export function ConnectionStatus(): ReactNode {
  const t = useI18n();
  const [online, setOnline] = useState(
    () => typeof navigator === 'undefined' || navigator.onLine !== false,
  );
  useEffect(() => {
    const update = (): void => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online ? null : (
    <p role="status" className="notice">
      {t(
        '浏览器已离线。当前显示可能是旧数据，不能刷新账户或提交订单。恢复连接后请重新核对；操作不会排队自动提交。',
      )}
    </p>
  );
}
