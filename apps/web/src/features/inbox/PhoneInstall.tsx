import { PhoneQr } from '../../shared/PhoneQr.tsx';
import { useState, type ReactNode } from 'react';
import { useI18n } from '../../shared/i18n.tsx';
import './phone-install.css';

import { publicPhoneURL as publicURL } from '../../shared/phone-link.ts';
export function PhoneInstall(): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <div className="phone-install">
      <button
        type="button"
        className="plain"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {t('在 iPhone 上打开')}
      </button>
      {open && (
        <div className="phone-install-body">
          <PhoneQr value={publicURL} label={t('公开手机版二维码')} side={480} />
          <div>
            <p>{t('用相机扫码，在 Safari 点「共享」→「添加到主屏幕」。')}</p>
            <p>{t('已添加？在主屏幕下滑，搜索 trading。')}</p>
            <a
              href={publicURL}
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
            >
              {publicURL}
            </a>
          </div>
        </div>
      )}
    </div>
  );
}

export function LatestPhone(): ReactNode {
  const t = useI18n();
  return (
    <section className="pair-code phone-update">
      <span>{t('在 iPhone 上打开')}</span>
      <PhoneQr value={publicURL + '?update=244'} label={t('公开手机版二维码')} side={492} />
      <p>{t('用相机扫码，在 Safari 点「共享」→「添加到主屏幕」。')}</p>
    </section>
  );
}
