import { z } from 'zod';
import { ChatAttachmentSchema } from '../../../../../packages/contracts/src/api.ts';
import { encodeUpload } from '../../shared/download.ts';

export type ChatImage = z.infer<typeof ChatAttachmentSchema>;
const maximumCombinedBase64 = 14_000_000;

/** Inline images remain in component memory until the user submits this turn. */
export async function appendImages(
  current: readonly ChatImage[],
  files: readonly File[],
): Promise<ChatImage[]> {
  if (!files.length) return [...current];
  if (current.length + files.length > 4) throw new Error('每轮最多4张图片；请先移除多余附件。');
  const additions: ChatImage[] = [];
  for (const file of files) {
    if (file.name.length > 160) throw new Error('图片文件名不能超过160字符。');
    const value = await encodeUpload(file);
    if (
      value.dataBase64 === undefined ||
      !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(value.mimeType)
    ) {
      throw new Error('对话图片当前支持 PNG、JPEG、WebP、GIF；文档请通过资料库导入。');
    }
    additions.push(ChatAttachmentSchema.parse(value));
  }
  const images = [...current, ...additions];
  if (images.reduce((size, image) => size + image.dataBase64.length, 0) > maximumCombinedBase64) {
    throw new Error('本轮图片总大小超出上传限制，请减少图片或使用更小的图片。');
  }
  return images;
}

export function chatTurnBody(
  message: string,
  scopes: readonly string[],
  images: readonly ChatImage[],
): { message: string; allowedScopes: string[]; attachments: ChatImage[] } {
  if (images.length && !scopes.includes('files'))
    throw new Error('发送图片前，请在本轮权限中单独勾选“导入资料”。');
  return {
    message: message.trim(),
    allowedScopes: [...scopes],
    attachments: images.map((image) => ({ ...image })),
  };
}
