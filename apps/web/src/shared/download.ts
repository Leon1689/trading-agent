import { UiInputError } from './input-error.ts';
export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name.replace(/[\\/\u0000-\u001f]/g, '_').slice(0, 200) || 'download';
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function downloadFile(file: {
  name: string;
  mimeType?: string;
  content?: string;
  dataBase64?: string;
}): void {
  if (file.content !== undefined && file.mimeType !== 'application/pdf') {
    downloadBlob(new Blob([file.content], { type: 'application/octet-stream' }), file.name);
    return;
  }
  if (file.dataBase64 === undefined) throw new UiInputError('文件没有可下载的内容。');
  const bytes = Uint8Array.from(atob(file.dataBase64), (character) => character.charCodeAt(0));
  downloadBlob(new Blob([bytes], { type: 'application/octet-stream' }), file.name);
}

export async function encodeUpload(
  file: File,
): Promise<{ name: string; mimeType: string; dataBase64?: string; content?: string }> {
  if (file.size === 0 || file.size > 8 * 1024 * 1024)
    throw new UiInputError('请选择非空文件，单个文件最大8 MiB。');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const extension = file.name.split('.').at(-1)?.toLowerCase();
  const textTypes: Record<string, string> = {
    md: 'text/markdown',
    txt: 'text/plain',
    csv: 'text/csv',
    json: 'application/json',
    jsonl: 'application/x-ndjson',
    ndjson: 'application/x-ndjson',
  };
  if (extension && textTypes[extension]) {
    let content: string;
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw new UiInputError('文本需要 UTF-8 编码，不能静默替换无法解析的字符。');
    }
    return { name: file.name, mimeType: textTypes[extension], content };
  }
  const imageTypes: Record<string, string> = {
    pdf: 'application/pdf',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
  };
  const mimeType = extension ? imageTypes[extension] : undefined;
  if (!mimeType)
    throw new UiInputError(
      '当前可导入 UTF-8 文本、CSV、JSON 或 PNG/JPEG/WebP/GIF，以及PDF（最多2 MiB）。',
    );
  if (mimeType === 'application/pdf' && bytes.length > 2 * 1024 * 1024)
    throw new UiInputError('PDF文件最大2 MiB。');
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return { name: file.name, mimeType, dataBase64: btoa(binary) };
}
