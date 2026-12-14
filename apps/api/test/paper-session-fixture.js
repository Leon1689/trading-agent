import assert from 'node:assert/strict';
import { createTradingApi } from '../src/app.ts';
import { createApiPorts } from '../composition.js';
export async function browserSession(runtime, shared) {
  const origin = 'http://127.0.0.1:3100';
  const token = 'isolated-account-activity-test-token';
  const app =
    shared ??
    createTradingApi({
      ports: createApiPorts(runtime),
      security: { origin, launchToken: token },
    });
  const request = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const auth = await request('/auth?token=' + token);
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await request('/api/session', { headers: { cookie } })).json()).data
    .csrfToken;
  const post = (path, data, method = 'POST', headers = {}) =>
    request(path, {
      method,
      headers: {
        cookie,
        origin,
        'content-type': 'application/json',
        'x-trading-csrf': csrf,
        ...headers,
      },
      body: JSON.stringify(data),
    });
  const get = (path) => request(path, { headers: { cookie } });
  const ok = async (response) => {
    if (!response.ok) assert.fail(JSON.stringify((await response.json()).error));
    return (await response.json()).data;
  };
  return { post, get, ok, request, app };
}
