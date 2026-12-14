import { useI18n } from '../shared/i18n.tsx';
import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { z } from 'zod';
import type { ApiClient } from '../shared/api.ts';
import { ErrorNotice } from '../shared/ui.tsx';

const profileSchema = z.object({
  revision: z.number().int().nonnegative(),
  displayName: z.string(),
  bio: z.string(),
});
export function ProfileSettings({ client }: { client: ApiClient }): ReactNode {
  const t = useI18n();
  const [profile, setProfile] = useState<z.infer<typeof profileSchema> | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void client
      .get('/api/profile', profileSchema, controller.signal)
      .then(setProfile)
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure);
      });
    return () => controller.abort();
  }, [client]);
  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!profile) return;
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      setProfile(
        await client.write(
          '/api/profile',
          {
            revision: profile.revision,
            displayName: String(form.get('displayName') ?? '').trim(),
            bio: String(form.get('bio') ?? '').trim(),
          },
          profileSchema,
          'PATCH',
        ),
      );
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <h3 data-feature-target="profile" tabIndex={-1}>
        {t('本地个人资料')}
      </h3>
      <ErrorNotice error={error} />
      {profile && (
        <form
          key={profile.revision}
          onSubmit={(event) => {
            void save(event);
          }}
        >
          <label>
            {t('显示名称')}
            <input name="displayName" defaultValue={profile.displayName} required maxLength={80} />
          </label>
          <label>
            {t('研究简介')}
            <textarea name="bio" defaultValue={profile.bio} maxLength={500} />
          </label>
          <button type="submit" disabled={busy}>
            {t('保存本地资料')}
          </button>
          <p className="fine-print">{t('只存储在本地单用户工作台，不是公开主页。')}</p>
        </form>
      )}
    </section>
  );
}
