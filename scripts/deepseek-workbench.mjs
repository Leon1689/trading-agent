#!/usr/bin/env node
/** Opt in to one research profile. This entry never creates a draft or starts a job. */
import { execFile } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { orderHome, orderProfile } from './ibkr-paper-orders.mjs';
import { paperOptions, verifyPaperSession } from './ibkr-paper-read.mjs';
import { DeploymentConfigurationSchema } from '../packages/contracts/src/deployment-config.ts';

const refuse = (code) => {
  throw Object.assign(new Error(code), { code });
};

export function deepSeekOptions(argv) {
  const portFlag = argv.indexOf('--port');
  let gatewayPort;
  if (portFlag >= 0) {
    if (!argv.includes('--paper') || portFlag + 1 >= argv.length) refuse('OPTIONS');
    gatewayPort = argv[portFlag + 1];
    paperOptions(['--check', '--selected-paper', '--port', gatewayPort]);
    argv = argv.filter((_, index) => index !== portFlag && index !== portFlag + 1);
  }
  const flags = new Set(argv);
  if (
    flags.size !== argv.length ||
    argv.some((flag) => !['--open', '--keychain', '--paper'].includes(flag))
  )
    refuse('OPTIONS');
  return {
    open: flags.has('--open'),
    keychain: flags.has('--keychain'),
    paper: flags.has('--paper'),
    ...(gatewayPort ? { gatewayPort } : {}),
  };
}
export function checkDeepSeekKey(value) {
  // A password accidentally entered at a terminal prompt must never leave this Mac.
  if (typeof value !== 'string' || !/^sk-[A-Za-z0-9_-]{20,180}$/.test(value)) refuse('KEY_FORMAT');
  return value;
}
export async function readDeepSeekKey(keychain) {
  if (!keychain) return checkDeepSeekKey(process.env.DEEPSEEK_API_KEY);
  if (process.platform !== 'darwin') refuse('KEYCHAIN');
  let value;
  try {
    const result = await promisify(execFile)(
      '/usr/bin/security',
      ['find-generic-password', '-s', 'trading-agent.deepseek', '-a', userInfo().username, '-w'],
      {
        encoding: 'utf8',
        timeout: 60000,
        maxBuffer: 4096,
        env: { PATH: '/usr/bin:/bin', HOME: homedir() },
      },
    );
    value = result.stdout.replace(/\r?\n$/, '');
  } catch {
    refuse('KEYCHAIN');
  }
  return checkDeepSeekKey(value);
}
export function deepSeekProfile(paperAccount, port = '5001') {
  const paperArgs = ['--authorize-selected-paper', '--port', port];
  const broker = paperAccount === undefined ? null : orderProfile(paperArgs, paperAccount);
  return DeploymentConfigurationSchema.parse({
    execution: broker?.execution ?? { mode: 'READ_ONLY' },
    providers: {
      ...(broker ? { ibkr: broker.providers.ibkr } : {}),
      sec: { enabled: true },
      federalreserve: { enabled: true },
      treasury: { enabled: true },
      limits: { maxBytes: 16 * 1024 * 1024, minIntervalMs: 500, timeoutMs: 20000 },
    },
    computer: { files: { read: false, write: false }, shell: { enabled: false, write: false } },
    pi: {
      enabled: true,
      provider: 'deepseek',
      model: 'deepseek-flash',
      apiKeyEnv: 'DEEPSEEK_API_KEY',
      timeoutMs: 120000,
      maxToolCalls: 8,
      maxModelCalls: 6,
      maxTokens: 4096,
      native: {
        settingsSource: 'memory',
        settings: {
          defaultThinkingLevel: 'off',
          cacheWarming: 'off',
          compaction: { enabled: true },
          retry: { enabled: true },
        },
      },
    },
    scheduler: { enabled: false },
    orderMonitoring: { enabled: false },
    strategyMonitoring: { enabled: false },
  });
}
/** Validate effective defaults before exposing the authenticated interface. */
export function validateDesk(config, selected, port = '5001') {
  const { pi, computer, providers, execution, scheduler, strategyMonitoring, orderMonitoring } =
    config;
  if (
    !pi.enabled ||
    pi.provider !== 'deepseek' ||
    pi.model !== 'deepseek-flash' ||
    !providers.sec?.enabled ||
    scheduler.enabled ||
    strategyMonitoring.enabled ||
    orderMonitoring.enabled ||
    computer.shell.enabled ||
    computer.files.read ||
    computer.files.write
  )
    refuse('IDENTITY');
  if (selected === undefined) {
    if (execution.mode !== 'READ_ONLY' || execution.ibkr || providers.ibkr) refuse('IDENTITY');
    return;
  }
  const { baseUrl: base } = paperOptions(['--check', '--selected-paper', '--port', port]);
  const unique = (rows) => Array.isArray(rows) && rows.length === 1 && rows[0] === selected;
  if (
    execution.mode !== 'IBKR_PAPER' ||
    execution.ibkr?.environment !== 'PAPER' ||
    execution.ibkr.baseUrl !== base ||
    !execution.ibkr.requireSingleAccount ||
    !unique(execution.ibkr.accountIds) ||
    execution.ibkr.conversionLimits ||
    execution.ibkr.amendmentAccountIds ||
    !providers.ibkr?.paperOnly ||
    providers.ibkr.baseUrl !== base ||
    !unique(providers.ibkr.accountIds)
  )
    refuse('IDENTITY');
}
export function researchHome(root, local = false) {
  const folder = join(
    realpathSync(root),
    local ? '.trading-agent-local' : '.trading-agent-research',
  );
  if (!existsSync(folder)) mkdirSync(folder, { mode: 0o700 });
  const attrs = lstatSync(folder);
  if (
    !attrs.isDirectory() ||
    attrs.isSymbolicLink() ||
    (attrs.mode & 0o077) !== 0 ||
    (process.getuid && attrs.uid !== process.getuid())
  )
    refuse('HOME');
  if (existsSync(join(folder, 'config.json'))) refuse('HOME');
  for (const name of ['ledger.sqlite', 'workbench.sqlite', 'sessions']) {
    const file = join(folder, name);
    if (existsSync(file) && lstatSync(file).isSymbolicLink()) refuse('HOME');
  }
  return folder;
}
export async function openDeepSeekDesk(argv, mobile) {
  const options = deepSeekOptions(argv);
  if (options.open && !['darwin', 'linux'].includes(process.platform)) refuse('OPTIONS');
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') refuse('TLS');
  const { baseUrl } = paperOptions([
    '--check',
    '--selected-paper',
    '--port',
    options.gatewayPort ?? '5001',
  ]);
  const selected = options.paper ? await verifyPaperSession(baseUrl) : undefined;
  const config = deepSeekProfile(selected, options.gatewayPort);
  const home = selected ? orderHome(homedir(), selected) : researchHome(homedir());
  const modelCredential = await readDeepSeekKey(options.keychain);
  const { createStandaloneRuntime } = await import('../apps/trading-agent/runtime.js');
  const { startTradingServer } = await import('../apps/api/server.js');
  const runtime = await createStandaloneRuntime({
    config,
    home,
    modelCredential,
    personalJournal: !options.paper,
  });
  try {
    validateDesk(runtime.config, selected, options.gatewayPort);
  } catch (e) {
    await runtime.close();
    throw e;
  }
  const server = await startTradingServer({ runtime, port: 0, mobile });
  try {
    const url = new URL(server.url);
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port) refuse('IDENTITY');
    if (options.open)
      await promisify(execFile)(
        process.platform === 'darwin' ? '/usr/bin/open' : '/usr/bin/xdg-open',
        process.platform === 'darwin' && existsSync('/Applications/Google Chrome.app')
          ? ['-a', 'Google Chrome', server.url]
          : [server.url],
        {
          timeout: 15000,
        },
      );
    return { url: server.url, paper: options.paper, close: () => server.close() };
  } catch (e) {
    await server.close();
    throw e;
  }
}
async function main(argv) {
  process.umask(0o077);
  const app = await openDeepSeekDesk(argv);
  if (argv.includes('--open')) console.log('DESK ' + new URL(app.url).port);
  let closing;
  const stop = () => {
    closing ??= app.close().catch(() => {
      process.exitCode = 1;
    });
    return closing;
  };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(sig, stop);
  console.log(
    'trading agent · DeepSeek Flash · ' +
      (app.paper ? 'IBKR PAPER · 逐笔人工确认' : '仅研究 · 未连接券商'),
  );
  console.log('发送问题会调用 DeepSeek。请先核对本轮权限。关闭服务请按 Control+C。');
  if (!argv.includes('--open')) console.log('Open: ' + app.url);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => {
    const hint = {
      OPTIONS: '请核对启动参数。',
      TLS: '请启用 HTTPS 证书验证。',
      KEYCHAIN: '请先运行「配置 DeepSeek」并完成钥匙串授权。',
      KEY_FORMAT: '密钥格式不符。请重新配置 DeepSeek API Key，本次未发送模型请求。',
      HOME: '请检查独立数据目录及其访问权限。',
      IBKR_PAPER_SESSION_REQUIRED: '请在本机登录唯一的 IBKR PAPER 账户，或使用独立研究入口。',
    }[e?.code];
    console.error(
      hint ??
        '工作台未能启动。请先检查运行环境与现有工作台。PAPER 模式还需要本机网关和有效的模拟登录。',
    );
    process.exitCode = 1;
  });
}
