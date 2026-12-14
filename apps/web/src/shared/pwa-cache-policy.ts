const shell = new Set(['/', '/index.html', '/manifest.webmanifest', '/icon.svg']);
/** Explicit static paths only; auth/API, query-bearing URLs and non-GET requests never enter cache. */
export function cacheablePresentation(
  input: { url: string; method: string },
  origin: string,
): boolean {
  try {
    const url = new URL(input.url);
    return (
      input.method === 'GET' &&
      url.origin === origin &&
      !url.search &&
      !url.hash &&
      (shell.has(url.pathname) || /^\/assets\/[a-zA-Z0-9_-]+\.(?:js|css)$/.test(url.pathname))
    );
  } catch {
    return false;
  }
}
export const PRESENTATION_CACHE = 'trading-agent-react-presentation-v1';
export const STATIC_SHELL = ['/index.html', '/manifest.webmanifest', '/icon.svg'];
