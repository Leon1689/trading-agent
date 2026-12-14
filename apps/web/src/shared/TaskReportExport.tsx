import { UiInputError } from './input-error.ts';
import type { MessageKey } from './messages.ts';
import type { MessageValues } from './i18n.tsx';
import { useI18n } from './i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { TaskResult } from '../../../../packages/contracts/src/trading-tasks.ts';
import type { TaskReportFormat } from '../../../../packages/contracts/src/task-report.ts';
import {
  exportTaskReport,
  readTaskReport,
  sameTaskReport,
} from '../../../../packages/contracts/src/task-report-codec.ts';
import { downloadBlob } from './download.ts';
import { ErrorNotice } from './ui.tsx';
export function TaskReportExport({
  result,
  hidden = false,
}: {
  result: TaskResult;
  hidden?: boolean;
}): ReactNode {
  const t = useI18n();
  const [error, setError] = useState<unknown>(null);
  const [message, setMessage] = useState<{ key: MessageKey; values?: MessageValues } | null>(null);
  const generation = useRef(0);
  useEffect(() => {
    generation.current++;
    setError(null);
    setMessage(null);
    return () => {
      generation.current++;
    };
  }, [result, hidden]);
  function download(format: TaskReportFormat): void {
    if (hidden) return;
    generation.current++;
    setError(null);
    setMessage(null);
    try {
      const artifact = exportTaskReport(result, format);
      downloadBlob(new Blob([artifact.content], { type: artifact.mimeType }), artifact.name);
      setMessage({ key: '{format} 已通过回读一致性检查并交给浏览器下载。', values: { format } });
    } catch (failure) {
      setError(failure);
    }
  }
  async function verify(file: File | undefined): Promise<void> {
    if (!file || hidden) return;
    const current = ++generation.current;
    setError(null);
    setMessage({ key: '正在核对所选文件…' });
    try {
      if (!file.size || file.size > 8 * 1024 * 1024)
        throw new UiInputError('请选择非空任务报告文件，最大8 MiB。');
      const extension = file.name.split('.').at(-1)?.toLowerCase();
      const format: TaskReportFormat | undefined =
        extension === 'json'
          ? 'JSON'
          : extension === 'csv'
            ? 'CSV'
            : extension === 'md'
              ? 'MARKDOWN'
              : undefined;
      if (!format) throw new UiInputError('仅核对本应用导出的任务JSON、CSV或Markdown。');
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      if (current !== generation.current) return;
      const saved = readTaskReport(text, format);
      setMessage({
        key: sameTaskReport(saved, result)
          ? '文件与当前任务结果完全一致。没有导入或修改记录。'
          : '文件与当前任务结果不一致。请核对任务、来源时点、数据和版本；没有修改记录。',
      });
    } catch (failure) {
      if (current === generation.current) {
        setMessage(null);
        setError(failure);
      }
    }
  }
  return (
    <section aria-label={t('任务报告导出与核对')} className="task-report-export">
      <div className="actions">
        {(['JSON', 'CSV', 'MARKDOWN'] as const).map((format) => (
          <button
            key={format}
            type="button"
            className="text-button"
            onClick={() => download(format)}
            disabled={hidden}
          >
            {t('导出结果')} {format === 'MARKDOWN' ? 'Markdown' : format}
          </button>
        ))}
      </div>
      {!hidden && (
        <details>
          <summary>{t('导出内容与文件核对')}</summary>
          <p>
            {t(
              '文件包含当前已授权结果中的账户、金额、来源与缺项，保存前请核对敏感内容。这里只触发浏览器下载或读取你选中的文件，不授予Agent文件/Shell权限，也不会公开分享或执行交易。',
            )}
          </p>
          <p>
            {t(
              'CSV按字段保存JSON值以保留原始结构和单位；Markdown保留可阅读的完整记录。表格里的显示四舍五入不会改变文件数值。',
            )}
          </p>
          {!!result.delivery?.omittedPaths.length && (
            <p>{t('当前结果已省略部分字段。导出保留这些省略记录，不补造完整数据。')}</p>
          )}
          <label>
            {t('核对已导出的任务报告')}
            <input
              type="file"
              accept=".json,.csv,.md"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                void verify(file);
              }}
            />
          </label>
        </details>
      )}
      {!hidden && <ErrorNotice error={error} />}
      {!hidden && message && <p role="status">{t(message.key, message.values)}</p>}
    </section>
  );
}
