import { useState, useRef, useLayoutEffect } from 'react';
import type { ReactNode, KeyboardEvent } from 'react';
import { useI18n } from '../shared/i18n.tsx';
import { useModal } from './useModal.ts';
import { findFeatures, workspaceNames, destinations } from './feature-directory.ts';
import type { FeatureLink, Workspace } from './feature-directory.ts';

const filters = ['all', 'chat', 'positions', 'inbox'] as const;
export function FeatureFinder({
  onClose,
  onChoose,
}: {
  onClose: () => void;
  onChoose: (item: FeatureLink) => void;
}): ReactNode {
  const t = useI18n();
  const dialog = useModal();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState('');
  const [area, setArea] = useState<Workspace | 'all'>('all');
  const results = findFeatures(query, area, t);
  useLayoutEffect(() => {
    input.current?.focus();
  }, []);
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [area, query]);
  function keys(event: KeyboardEvent, from: number): void {
    if (
      event.nativeEvent.isComposing ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    // A populated search input otherwise consumes Escape and leaves the dialog open.
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (from === -1 && event.key === 'Enter' && results.length === 1 && results[0]) {
      event.preventDefault();
      onChoose(results[0]);
      return;
    }
    const delta = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!delta || !results.length) return;
    event.preventDefault();
    if (from === 0 && delta < 0) {
      input.current?.focus();
      return;
    }
    const index =
      from === -1 && delta < 0 ? results.length - 1 : Math.min(results.length - 1, from + delta);
    list.current?.querySelectorAll('button')[index]?.focus();
  }
  return (
    <dialog
      className="feature-finder"
      aria-labelledby="feature-finder-title"
      ref={dialog}
      onCancel={onClose}
    >
      <div className="finder-head">
        <header className="section-heading">
          <h2 id="feature-finder-title">{t('查找功能')}</h2>
          <button aria-label={t('关闭功能查找')} type="button" onClick={onClose}>
            ×
          </button>
        </header>
        <label className="finder-query">
          <span className="visually-hidden">{t('输入功能名称')}</span>
          <input
            type="search"
            ref={input}
            autoComplete="off"
            maxLength={120}
            placeholder={t('例如 期权、回测、通知')}
            aria-controls="feature-results"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => keys(e, -1)}
          />
        </label>
        <div className="finder-filters" role="group" aria-label={t('筛选功能入口')}>
          {filters.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={area === value}
              onClick={() => setArea(value)}
            >
              {value === 'all' ? t('全部功能') : t(workspaceNames[value])}
            </button>
          ))}
        </div>
        <p className="finder-count" role="status" aria-atomic="true">
          {t('找到 {count} 个入口', { count: results.length })}
        </p>
      </div>
      <ul className="finder-results" aria-label={t('查找结果')} ref={list} id="feature-results">
        {results.map((item, index) => (
          <li key={item.id}>
            <button
              type="button"
              data-capability={item.id}
              onClick={() => onChoose(item)}
              onKeyDown={(e) => keys(e, index)}
              aria-labelledby={'name-' + item.id + ' area-' + item.id}
              aria-describedby={'hint-' + item.id}
            >
              <span>
                <strong id={'name-' + item.id}>{t(item.name)}</strong>
                <small id={'area-' + item.id}>{t(workspaceNames[item.area])}</small>
              </span>
              <span className="finder-hint" id={'hint-' + item.id}>
                {t(item.hint ?? destinations[item.target].hint)}
              </span>
            </button>
          </li>
        ))}
        {!results.length && (
          <li className="finder-empty">
            <p>{t('没有匹配的功能，请换个关键词或清除筛选。')}</p>
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setArea('all');
                input.current?.focus();
              }}
            >
              {t('清除筛选')}
            </button>
          </li>
        )}
      </ul>
      <p className="finder-tip">{t('只定位入口。切换工作区前请保留未提交的输入。')}</p>
    </dialog>
  );
}
