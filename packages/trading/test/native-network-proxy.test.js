import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { connect, createServer as createTcpServer } from 'node:net';
import { once } from 'node:events';
import { createNativeNetworkProxy } from '../pi-network-proxy.js';

async function listen(server, t) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return server.address().port;
}

function authorization(proxy) {
  const url = new URL(proxy.url);
  return 'Basic ' + Buffer.from(url.username + ':' + url.password).toString('base64');
}

async function proxyFor(t, port, host = 'fixture.invalid') {
  const proxy = await createNativeNetworkProxy([{ host, address: '127.0.0.1', port }]);
  t.after(() => proxy.close());
  return proxy;
}

function send(
  proxy,
  path,
  { auth = authorization(proxy), method = 'GET', body = '', headers = {} } = {},
) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: proxy.port,
        path,
        method,
        headers: { ...headers, ...(auth === null ? {} : { 'proxy-authorization': auth }) },
        agent: false,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('error', reject);
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString(),
          }),
        );
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

async function tunnel(proxy, authority, { auth = authorization(proxy), head = '' } = {}) {
  const socket = connect({ host: '127.0.0.1', port: proxy.port });
  await once(socket, 'connect');
  let buffer = Buffer.alloc(0);
  const response = new Promise((resolve, reject) => {
    function received(chunk) {
      buffer = Buffer.concat([buffer, chunk]);
      const end = buffer.indexOf('\r\n\r\n');
      if (end < 0) return;
      socket.removeListener('data', received);
      socket.removeListener('error', reject);
      socket.pause();
      const remainder = buffer.subarray(end + 4);
      if (remainder.length) socket.unshift(remainder);
      resolve({ socket, status: Number(buffer.toString('ascii', 0, end).split(' ')[1]) });
    }
    socket.on('data', received);
    socket.once('error', reject);
  });
  socket.write(
    `CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n${auth === null ? '' : 'Proxy-Authorization: ' + auth + '\r\n'}\r\n${head}`,
  );
  return await response;
}

function readBytes(socket, size) {
  return new Promise((resolve, reject) => {
    let data = Buffer.alloc(0);
    function received(chunk) {
      data = Buffer.concat([data, chunk]);
      if (data.length < size) return;
      socket.removeListener('data', received);
      socket.removeListener('error', reject);
      resolve(data.toString('utf8'));
    }
    socket.on('data', received);
    socket.once('error', reject);
    socket.resume();
  });
}

test('native proxy validates grants before listening and keeps an independent resolved grant list', async (t) => {
  for (const input of [
    null,
    {},
    [null],
    [{ host: 'a', address: 'localhost', port: 80 }],
    [{ host: 'a', address: '999.1.1.1', port: 80 }],
    [{ host: 'a', address: '127.0.0.1', port: '80' }],
    [{ host: 'a', address: '127.0.0.1', port: 0 }],
    [{ host: 'a/b', address: '127.0.0.1', port: 80 }],
    [{ host: 'a', address: '127.0.0.1', port: 80, secret: 'must-not-echo' }],
  ]) {
    await assert.rejects(createNativeNetworkProxy(input), {
      message: 'Invalid native network grants',
    });
  }
  const port = await listen(
    createServer((_req, res) => res.end('pinned')),
    t,
  );
  const grants = [{ host: 'fixture.invalid', address: '127.0.0.1', port }];
  const proxy = await createNativeNetworkProxy(grants);
  t.after(() => proxy.close());
  grants[0].host = 'changed.invalid';
  grants[0].address = '127.0.0.2';
  grants.push({ host: 'new.invalid', address: '127.0.0.1', port });
  assert.equal((await send(proxy, `http://fixture.invalid:${port}/`)).body, 'pinned');
  assert.equal((await send(proxy, `http://changed.invalid:${port}/`)).status, 403);
  assert.equal((await send(proxy, `http://new.invalid:${port}/`)).status, 403);
});

test('native HTTP proxy preserves streaming method/path/payload and removes its own credential', async (t) => {
  let observed;
  const port = await listen(
    createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      observed = {
        method: req.method,
        path: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString(),
      };
      res.writeHead(201, { 'content-type': 'text/plain' });
      res.write('中文');
      res.end(' result');
    }),
    t,
  );
  const proxy = await proxyFor(t, port);
  const reply = await send(proxy, `http://fixture.invalid:${port}/model/chat?q=1`, {
    method: 'POST',
    body: '合成请求',
    headers: {
      host: 'wrong.invalid',
      authorization: 'Bearer synthetic-model-key',
      'proxy-connection': 'keep-alive',
    },
  });
  assert.equal(reply.status, 201);
  assert.equal(reply.body, '中文 result');
  assert.equal(observed.method, 'POST');
  assert.equal(observed.path, '/model/chat?q=1');
  assert.equal(observed.body, '合成请求');
  assert.equal(observed.headers.host, `fixture.invalid:${port}`);
  assert.equal(observed.headers.authorization, 'Bearer synthetic-model-key');
  assert.equal(observed.headers['proxy-authorization'], undefined);
  assert.equal(observed.headers['proxy-connection'], undefined);
});

test('native HTTP proxy denies missing/wrong auth, malformed requests, alternate destinations and schemes', async (t) => {
  let hits = 0;
  const port = await listen(
    createServer((_req, res) => {
      hits++;
      res.end('unexpected');
    }),
    t,
  );
  const proxy = await proxyFor(t, port);
  const path = `http://fixture.invalid:${port}/`;
  const valid = authorization(proxy);
  const corrupted = valid.slice(0, -1) + (valid.endsWith('x') ? 'y' : 'x');
  assert.notEqual(corrupted, valid);
  for (const auth of [null, 'Basic wrong', corrupted]) {
    assert.equal((await send(proxy, path, { auth })).status, 407);
  }
  assert.equal((await send(proxy, '/relative')).status, 400);
  for (const denied of [
    `http://else.invalid:${port}/`,
    `http://fixture.invalid:1/`,
    `https://fixture.invalid:${port}/`,
    `http://user:password@fixture.invalid:${port}/`,
  ]) {
    assert.equal((await send(proxy, denied)).status, 403);
  }
  assert.equal(hits, 0);
});

test('native CONNECT retains initial bytes and bidirectional streaming only for granted host/port', async (t) => {
  let hits = 0;
  const port = await listen(
    createTcpServer((socket) => {
      hits++;
      socket.pipe(socket);
    }),
    t,
  );
  const proxy = await proxyFor(t, port);
  for (const [authority, auth, status] of [
    [`fixture.invalid:${port}`, null, 407],
    [`else.invalid:${port}`, authorization(proxy), 403],
    ['fixture.invalid:1', authorization(proxy), 403],
    ['fixture.invalid:abc', authorization(proxy), 403],
  ]) {
    const denied = await tunnel(proxy, authority, { auth });
    assert.equal(denied.status, status);
    denied.socket.destroy();
  }
  assert.equal(hits, 0);
  const result = await tunnel(proxy, `fixture.invalid:${port}`, { head: 'initial' });
  assert.equal(result.status, 200);
  assert.equal(await readBytes(result.socket, 7), 'initial');
  const later = readBytes(result.socket, Buffer.byteLength('后续'));
  result.socket.write('后续');
  assert.equal(await later, '后续');
  result.socket.destroy();
  assert.equal(hits, 1);
});

test('native proxy forwards redirects without following and closes pending HTTP and CONNECT upstreams', async (t) => {
  let releaseHttp;
  const received = new Promise((resolve) => {
    releaseHttp = resolve;
  });
  let closedHttp;
  const httpClosed = new Promise((resolve) => {
    closedHttp = resolve;
  });
  const port = await listen(
    createServer((req, res) => {
      if (req.url === '/redirect') {
        res.writeHead(302, { location: 'http://ungranted.invalid/' });
        res.end();
        return;
      }
      req.socket.once('close', closedHttp);
      releaseHttp();
    }),
    t,
  );
  let closedTcp;
  const tcpClosed = new Promise((resolve) => {
    closedTcp = resolve;
  });
  const tcpPort = await listen(
    createTcpServer((socket) => {
      socket.once('close', closedTcp);
      socket.resume();
    }),
    t,
  );
  const proxy = await createNativeNetworkProxy([
    { host: 'fixture.invalid', address: '127.0.0.1', port },
    { host: 'tunnel.invalid', address: '127.0.0.1', port: tcpPort },
  ]);
  t.after(() => proxy.close());
  const redirected = await send(proxy, `http://fixture.invalid:${port}/redirect`);
  assert.equal(redirected.status, 302);
  assert.equal(redirected.headers.location, 'http://ungranted.invalid/');
  const waiting = send(proxy, `http://fixture.invalid:${port}/pending`).catch((error) => error);
  await received;
  const connection = await tunnel(proxy, `tunnel.invalid:${tcpPort}`);
  const clientClosed = once(connection.socket, 'close');
  connection.socket.resume();
  const firstClose = proxy.close();
  assert.equal(proxy.close(), firstClose);
  await firstClose;
  await Promise.all([httpClosed, tcpClosed, clientClosed]);
  assert.ok((await waiting) instanceof Error);
  await proxy.close();
});

test('native HTTP upstream failure is a generic gateway failure without destination details', async (t) => {
  const probe = createTcpServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  const proxy = await proxyFor(t, port);
  const reply = await send(proxy, `http://fixture.invalid:${port}/secret-path`);
  assert.equal(reply.status, 502);
  assert.equal(reply.body, '');
});

test('active human listener reservations block HTTP and CONNECT even on an already granted model destination', async (t) => {
  const { protectHumanListener } = await import('../../permissions/src/local-transport.ts');
  let requests = 0;
  const server = createServer((_req, res) => {
    requests++;
    res.end('fixture');
  });
  const port = await listen(server, t);
  const proxy = await proxyFor(t, port);
  const destination = 'fixture.invalid:' + port;
  assert.equal((await send(proxy, 'http://' + destination + '/test')).status, 200);
  const release = protectHumanListener(port);
  t.after(release);
  assert.equal(
    (await send(proxy, 'http://' + destination + '/api/fixture', { method: 'POST', body: '{}' }))
      .status,
    403,
  );
  assert.equal((await send(proxy, 'http://127.0.0.1:' + port + '/test')).status, 403);
  const blocked = await tunnel(proxy, destination);
  blocked.socket.destroy();
  assert.equal(blocked.status, 403);
  assert.equal(requests, 1);
  release();
  assert.equal((await send(proxy, 'http://' + destination + '/test')).status, 200);
  assert.equal(requests, 2);
});
test('known broker hosts remain denied in proxy policy even when a synthetic grant is supplied directly', async (t) => {
  let calls = 0;
  const port = await listen(
    createServer((_req, res) => {
      calls++;
      res.end('fixture');
    }),
    t,
  );
  const host = 'api.ibkr.com';
  const proxy = await proxyFor(t, port, host);
  assert.equal((await send(proxy, 'http://' + host + ':' + port + '/test')).status, 403);
  const blocked = await tunnel(proxy, '127.0.0.1:' + port);
  blocked.socket.destroy();
  assert.equal(blocked.status, 403);
  assert.equal(calls, 0);
});
