import type { ReactNode } from 'react';
import { useModal } from '../../app/useModal.ts';
import type { ApiClient } from '../../shared/api.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { PhoneAlerts } from './PhoneAlerts.tsx';

export function PhonePairDialog({
  client,
  onClose,
  onInbox,
}: {
  client: ApiClient;
  onClose: () => void;
  onInbox: () => void;
}): ReactNode {
  const t = useI18n();
  const dialog = useModal();
  return (
    <dialog
      className="phone-pair-dialog"
      ref={dialog}
      aria-labelledby="phone-pair-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="phone-pair-title">
        <h2 id="phone-pair-title">{t('扫码绑定手机')}</h2>
        <button type="button" className="plain" aria-label={t('关闭手机配对')} onClick={onClose}>
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 20 20"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M5 5l10 10M5 15L15 5" />
          </svg>
        </button>
      </div>
      <PhoneAlerts client={client} onInbox={onInbox} />
    </dialog>
  );
}
