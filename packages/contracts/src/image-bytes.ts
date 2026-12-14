export const imageMimeTypes = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
export type ImageMime = (typeof imageMimeTypes)[number];
const prefix = (bytes: Uint8Array, expected: readonly number[], offset = 0): boolean =>
  expected.every((value, index) => bytes[offset + index] === value);
/** Header checks identify the declared media type; this is not a complete image decoder. */
export function matchesImageSignature(bytes: Uint8Array, mimeType: string): boolean {
  switch (mimeType) {
    case 'image/png':
      return prefix(bytes, [137, 80, 78, 71, 13, 10, 26, 10]);
    case 'image/jpeg':
      return prefix(bytes, [255, 216, 255]);
    case 'image/webp':
      return prefix(bytes, [82, 73, 70, 70]) && prefix(bytes, [87, 69, 66, 80], 8);
    case 'image/gif':
      return prefix(bytes, [71, 73, 70, 56, 55, 97]) || prefix(bytes, [71, 73, 70, 56, 57, 97]);
    default:
      return false;
  }
}
/** Portable bounded decoder shared by browser, HTTP, storage and native runtime. */
export function decodeImageBytes(
  data: string,
  mimeType: string,
  maxBytes: number,
): Uint8Array | null {
  if (
    !data ||
    !Number.isSafeInteger(maxBytes) ||
    maxBytes < 1 ||
    data.length > Math.ceil(maxBytes / 3) * 4 ||
    data.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(data)
  )
    return null;
  try {
    const binary = atob(data);
    if (binary.length > maxBytes || btoa(binary) !== data) return null;
    const bytes = Uint8Array.from(binary, (value) => value.charCodeAt(0));
    return matchesImageSignature(bytes, mimeType) ? bytes : null;
  } catch {
    return null;
  }
}
