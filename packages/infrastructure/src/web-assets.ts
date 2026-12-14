import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

export interface WebAsset {
  readonly route: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly mimeType: string;
}
const mime: Readonly<Record<string, string>> = Object.freeze({
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  webmanifest: 'application/manifest+json',
});

/** Load once at startup. Later frontend builds cannot change this server's retained bytes. */
export async function snapshotWebAssets(root: string): Promise<readonly WebAsset[]> {
  let files;
  try {
    files = await readdir(root, { recursive: true, withFileTypes: true });
  } catch {
    throw new Error('Build the React application first: npm run build:web');
  }
  const assets: WebAsset[] = [];
  for (const file of files.filter((entry) => entry.isFile())) {
    const path = join(file.parentPath, file.name);
    const route = '/' + path.slice(root.length + 1).replaceAll('\\', '/');
    assets.push({
      route,
      bytes: Uint8Array.from(await readFile(path)),
      mimeType: mime[file.name.split('.').at(-1) ?? ''] ?? 'application/octet-stream',
    });
  }
  return assets;
}
