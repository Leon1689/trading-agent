import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../', import.meta.url));
const cli = join(root, 'apps/trading-agent/cli.js');

export function withServer(env, home, verify) {
  return withLocalProcess(env, [cli, 'serve', '--home', home, '--port', '0'], verify, 30000);
}
export function withHubLaunch(env, verify) {
  // In addition to starting the listener, the Hub builds a fresh UI at launch.
  return withLocalProcess(env, [join(root, 'scripts/hub.mjs')], verify, 90000);
}
async function withLocalProcess(env, args, verify, timeout) {
  const child = spawn(process.execPath, args, {
    env,
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  // Do not forward CLI output, a login link or any session header to test logs.
  child.stderr.resume();
  const output = createInterface({ input: child.stdout });
  const ended = new Promise((resolve) => {
    child.once('close', resolve);
    child.once('error', () => resolve(-1));
  });
  let warmup;
  try {
    const url = await Promise.race([
      new Promise((resolve, reject) => {
        warmup = setTimeout(() => reject(new Error('CLI startup timed out.')), timeout);
        output.on('line', (line) => {
          if (!line.startsWith('Open: ')) return;
          const raw = line.slice(6);
          if (!/^http:\/\/127\.0\.0\.1:\d+\/auth\?token=[\w-]+$/.test(raw)) {
            reject(new Error('Expected a loopback-only launch link.'));
            return;
          }
          resolve(new URL(raw));
        });
      }),
      ended.then(() => {
        throw new Error('CLI exited before serving the workbench.');
      }),
    ]);
    clearTimeout(warmup);
    await verify(url);
  } finally {
    clearTimeout(warmup);
    output.close();
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    const shutdown = setTimeout(() => child.kill('SIGKILL'), 12000);
    const exit = await ended;
    clearTimeout(shutdown);
    assert.equal(exit, 0, 'the temporary CLI must close cleanly');
  }
}
