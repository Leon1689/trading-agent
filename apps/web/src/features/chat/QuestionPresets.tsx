import { useI18n } from '../../shared/i18n.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { QUESTION_PRESETS } from './question-presets.ts';
import type { MessageKey } from '../../shared/messages.ts';
import type { QuestionPreset } from './question-presets.ts';

export function QuestionPresets({
  disabled,
  draftPresent,
  onSelect,
}: {
  disabled: boolean;
  draftPresent: boolean;
  onSelect: (preset: QuestionPreset) => boolean;
}): ReactNode {
  const t = useI18n();
  const [selected, setSelected] = useState<MessageKey | ''>('');
  return (
    <section className="question-presets" aria-label={t('研究问题起点')}>
      <h3>{t('从一个问题开始')}</h3>
      <p className="fine-print">
        {t('选择后加入下方草稿，你可以修改条件，再点击发送。已有文字会保留。')}
      </p>
      <div className="question-grid">
        {QUESTION_PRESETS.map((preset) => (
          <button
            type="button"
            key={preset.id}
            data-feature-target={
              preset.id === 'compare' || preset.id === 'screen' ? preset.id : undefined
            }
            disabled={disabled}
            aria-label={t('起草问题：{title}', { title: t(preset.title) })}
            onClick={() => {
              if (
                onSelect({
                  ...preset,
                  title: t(preset.title),
                  description: t(preset.description),
                  question: t(preset.question),
                })
              )
                setSelected(preset.title);
            }}
          >
            <strong>{t(preset.title)}</strong>
            <span>{t(preset.description)}</span>
          </button>
        ))}
      </div>
      {selected && draftPresent && (
        <p role="status">
          {t('已选择“{title}”；请检查下方草稿，尚未发送。', { title: t(selected) })}
        </p>
      )}
    </section>
  );
}
