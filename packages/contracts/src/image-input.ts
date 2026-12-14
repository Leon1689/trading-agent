import { z } from 'zod';
import { imageMimeTypes, decodeImageBytes } from './image-bytes.ts';
const fields = { mimeType: z.enum(imageMimeTypes), dataBase64: z.string().min(1).max(11184812) };
const valid = (value: { dataBase64: string; mimeType: string }): boolean =>
  decodeImageBytes(value.dataBase64, value.mimeType, 8 * 1024 * 1024) !== null;
export const InlineImageSchema = z.object(fields).refine(valid, '图片内容、类型或大小无效。');
export const ChatImageSchema = z
  .strictObject({
    name: z
      .string()
      .min(1)
      .max(160)
      .refine((value) => !/[\\/\x00]/.test(value), '文件名不能包含路径。'),
    ...fields,
  })
  .refine(valid, '图片内容、类型或大小无效。');
