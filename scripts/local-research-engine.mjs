/** Optional validation helper. This script never fetches or installs models. */
import { createReadStream } from 'node:fs';
import { mkdtemp, writeFile, rm, stat } from 'node:fs/promises';
import { randomBytes, createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join, isAbsolute } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { validationModel, modelWindow, localModelBase } from './local-research-runner.mjs';

export const expectedWeights = '7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5';
export async function verifyModelFile(file, digest) {
  if (
    typeof file !== 'string' ||
    !isAbsolute(file) ||
    typeof digest !== 'string' ||
    !/^[0-9a-f]{64}$/.test(digest) ||
    !(await stat(file)).isFile()
  )
    throw Error('Expected a regular file with an explicit SHA-256');
  const hash = createHash('sha256');
  for await (const data of createReadStream(file)) hash.update(data);
  if (hash.digest('hex') !== digest) throw Error('File digest mismatch');
}
async function loopbackPort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    return server.address().port;
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}
export function localServerArguments({ port, keyFile, weights }) {
  localModelBase(port);
  if (!isAbsolute(keyFile) || !isAbsolute(weights)) throw Error('Absolute local paths required');
  return [
    '--model',
    weights,
    '--offline',
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '--api-key-file',
    keyFile,
    '--alias',
    validationModel,
    '--no-ui',
    '--no-ui-mcp-proxy',
    '--no-slots',
    '--no-mmproj',
    '--no-warmup',
    '--jinja',
    '--reasoning',
    'off',
    '--ctx-size',
    String(modelWindow),
    '--parallel',
    '1',
    '--cache-ram',
    '512',
    '--flash-attn',
    'on',
    '--cache-type-k',
    'q8_0',
    '--cache-type-v',
    'q8_0',
    '--batch-size',
    '512',
    '--ubatch-size',
    '256',
    '--seed',
    '317',
    '--log-disable',
  ];
}
export async function withLocalModel({ engine, engineSHA256, weights }, run) {
  await verifyModelFile(engine, engineSHA256);
  await verifyModelFile(weights, expectedWeights);
  const dir = await mkdtemp(join(tmpdir(), 'ta-engine-'));
  const key = randomBytes(32).toString('hex');
  const keyFile = join(dir, 'local-key');
  const stop = new AbortController();
  const cancel = () => stop.abort();
  let child;
  let exited;
  try {
    const port = await loopbackPort();
    await writeFile(keyFile, key + '\n', { mode: 0o600, flag: 'wx' });
    process.once('SIGINT', cancel);
    process.once('SIGTERM', cancel);
    child = spawn(engine, localServerArguments({ port, keyFile, weights }), {
      cwd: dir,
      stdio: 'ignore',
      env: { PATH: '/usr/bin:/bin', HOME: dir, TMPDIR: dir },
    });
    exited = new Promise((resolve) => {
      child.once('error', resolve);
      child.once('exit', resolve);
    });
    let ready = false;
    const deadline = Date.now() + 180000;
    while (!ready && Date.now() < deadline) {
      stop.signal.throwIfAborted();
      if (!child.pid || child.exitCode !== null || child.signalCode !== null)
        throw Error('Local engine stopped before readiness');
      try {
        const response = await fetch(localModelBase(port) + '/models', {
          redirect: 'error',
          headers: { authorization: 'Bearer ' + key },
          signal: AbortSignal.any([stop.signal, AbortSignal.timeout(1800)]),
        });
        if (response.ok) {
          const info = await response.json();
          ready = info.data?.some((row) => row.id === validationModel) === true;
        } else await response.body?.cancel();
      } catch {
        stop.signal.throwIfAborted();
      }
      if (!ready) await delay(400, undefined, { signal: stop.signal });
    }
    if (!ready) throw Error('No matching local model became ready');
    await rm(keyFile);
    const onExit = () => stop.abort();
    child.once('exit', onExit);
    try {
      return await run({ port, key, signal: stop.signal });
    } finally {
      child.off('exit', onExit);
    }
  } finally {
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      const timer = setTimeout(() => child.kill('SIGKILL'), 10000);
      try {
        await exited;
      } finally {
        clearTimeout(timer);
      }
    }
    await rm(dir, { recursive: true, force: true });
  }
}
