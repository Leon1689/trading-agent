import { z } from 'zod';
import { InlineImageSchema } from '../../contracts/src/image-input.ts';
import type { ImageMime } from '../../contracts/src/image-bytes.ts';
export function nativeImageInputs(
  input: unknown,
  fail: (code: string, message: string) => never,
): Array<{ type: 'image'; data: string; mimeType: ImageMime }> {
  const parsed = z.array(InlineImageSchema).max(5).safeParse(input);
  if (!parsed.success)
    return fail(
      'INVALID_INPUT',
      'At most five bounded images with matching types and canonical base64 are supported',
    );
  return parsed.data.map((image) => ({
    type: 'image',
    data: image.dataBase64,
    mimeType: image.mimeType,
  }));
}
