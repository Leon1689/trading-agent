#!/usr/bin/env node
// Local launcher. The selected profile owns its data and model settings. Never infer trading access.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const profiles = ['local', 'research', 'paper-read', 'paper-orders', 'paper-research'];
const fail = (code) => {
  throw Object.assign(new Error(code), { code });
};
export function hubOptions(argv) {
  const args = [...argv];
  const profile = profiles.includes(args[0]) ? args.shift() : 'local';
  const options = {
    profile,
    port: '5001',
    keychain: false,
    amend: false,
    mobile: false,
    tailscale: false,
    open: false,
    check: false,
    menu: false,
  };
  const seen = new Set();
  while (args.length) {
    const key = args.shift();
    if (seen.has(key)) fail('OPTIONS');
    seen.add(key);
    if (key === '--port') {
      const value = args.shift();
      if (
        !/^[1-9]\d{3,4}$/.test(value ?? '') ||
        Number(value) < 1024 ||
        Number(value) > 65535 ||
        !profile.startsWith('paper-')
      )
        fail('OPTIONS');
      options.port = value;
    } else if (key === '--allow-price-change') {
      if (profile !== 'paper-orders') fail('OPTIONS');
      options.amend = true;
    } else if (key === '--authorize-selected-paper') {
      if (!['paper-orders', 'paper-research'].includes(profile)) fail('OPTIONS');
    } else if (
      ['--keychain', '--mobile', '--tailscale', '--open', '--check', '--menu'].includes(key)
    )
      options[key.slice(2)] = true;
    else fail('OPTIONS');
  }
  if (options.tailscale && (options.mobile || !['local', 'research'].includes(profile)))
    fail('OPTIONS');
  if (options.amend && (options.mobile || !seen.has('--authorize-selected-paper'))) fail('OPTIONS');
  if (options.keychain && !['research', 'paper-research'].includes(profile)) fail('OPTIONS');
  if (options.menu && argv.length !== 1) fail('OPTIONS');
  if (
    !options.check &&
    ['paper-orders', 'paper-research'].includes(profile) &&
    !seen.has('--authorize-selected-paper')
  )
    fail('PAPER_CONFIRM');
  return options;
}
export function inspectHub() {
  const pinned = readFileSync(join(root, '.nvmrc'), 'utf8').trim();
  const installed = process.versions.node;
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const dependencies = Object.entries({ ...pkg.dependencies, ...pkg.devDependencies }).every(
    ([name, version]) => {
      try {
        return (
          JSON.parse(readFileSync(join(root, 'node_modules', name, 'package.json'), 'utf8'))
            .version === version
        );
      } catch {
        return false;
      }
    },
  );
  return {
    pinned,
    installed,
    dependencies,
    nodeReady: installed.split('.')[0] === '26',
    desktopBuilt: existsSync(join(root, 'apps/web/dist/index.html')),
    privateBuilt: existsSync(join(root, 'dist/private-mobile/index.html')),
  };
}
async function choose() {
  if (!process.stdin.isTTY) fail('OPTIONS');
  const dialog = createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log(
      'trading agent · 本机 Hub\n1  本地账本，无需密钥\n2  DeepSeek 研究，使用本人的环境变量\n3  IBKR PAPER 只读，使用端口 5001',
    );
    const choice = (await dialog.question('选择工作台 [1] ')).trim() || '1';
    if (!['1', '2', '3'].includes(choice)) fail('OPTIONS');
    return hubOptions([profiles[Number(choice) - 1]]);
  } finally {
    dialog.close();
  }
}
export async function readPhoneConfig(env) {
  const { RemoteSettingsSchema } = await import('../packages/contracts/src/private-mobile.ts');
  const port = env.TRADING_MOBILE_PORT ?? '4119';
  if (!/^[1-9]\d{3,4}$/.test(port)) fail('MOBILE');
  const checked = RemoteSettingsSchema.safeParse({
    origin: env.TRADING_MOBILE_ORIGIN,
    login: env.TRADING_MOBILE_USER,
    port: Number(port),
  });
  if (!checked.success) fail('MOBILE');
  return checked.data;
}
// Explicit local inspection only. Never enable VPN, HTTPS, Serve or public sharing from the Hub.
export async function readTailscalePhone(
  env,
  run = promisify(execFile),
  platform = process.platform,
) {
  if (env.TRADING_MOBILE_USER !== undefined || env.TRADING_MOBILE_ORIGIN !== undefined)
    fail('TAILSCALE_CONFLICT');
  const raw = env.TRADING_MOBILE_PORT ?? '4119';
  const port = Number(raw);
  if (!/^[1-9]\d{3,4}$/.test(raw) || port < 1024 || port > 65535 || [5000, 5001].includes(port))
    fail('MOBILE');
  const binary =
    platform === 'darwin'
      ? '/Applications/Tailscale.app/Contents/MacOS/Tailscale'
      : platform === 'linux'
        ? '/usr/bin/tailscale'
        : undefined;
  if (!binary) fail('TAILSCALE_CLIENT');
  const { tailscalePhoneSettings } = await import('../packages/contracts/src/tailscale-mobile.ts');
  let bytes;
  try {
    const result = await run(binary, ['status', '--json', '--peers=false'], {
      encoding: 'buffer',
      timeout: 8000,
      maxBuffer: 512 * 1024,
      env: { HOME: homedir(), PATH: '/usr/bin:/bin' },
    });
    bytes = result.stdout;
  } catch {
    fail('TAILSCALE_CLIENT');
  }
  try {
    return tailscalePhoneSettings(bytes, port);
  } catch (error) {
    fail(error?.message === 'TAILSCALE_HTTPS' ? 'TAILSCALE_HTTPS' : 'TAILSCALE_STATUS');
  }
}
async function phoneSettings(opts) {
  if (opts.tailscale) return readTailscalePhone(process.env);
  if (opts.mobile) return readPhoneConfig(process.env);
}
async function localDesk(mobile) {
  const { researchHome } = await import('./deepseek-workbench.mjs');
  const { createStandaloneRuntime } = await import('../apps/trading-agent/runtime.js');
  const { startTradingServer } = await import('../apps/api/server.js');
  const config = {
    execution: { mode: 'READ_ONLY' },
    providers: {},
    pi: { enabled: false },
    computer: { files: { read: false, write: false }, shell: { enabled: false, write: false } },
    scheduler: { enabled: false },
    strategyMonitoring: { enabled: false },
    orderMonitoring: { enabled: false },
  };
  const runtime = await createStandaloneRuntime({
    config,
    home: researchHome(homedir(), true),
    personalJournal: true,
  });
  const c = runtime.config;
  if (
    c.pi.enabled ||
    c.execution.mode !== 'READ_ONLY' ||
    c.execution.ibkr ||
    c.providers.ibkr ||
    c.scheduler.enabled ||
    c.orderMonitoring.enabled ||
    c.strategyMonitoring.enabled ||
    c.computer.shell.enabled ||
    c.computer.files.read ||
    c.computer.files.write
  ) {
    await runtime.close();
    fail('LOCAL');
  }
  return startTradingServer({ runtime, port: 0, mobile });
}
export async function hubDesk(argv) {
  const opts = hubOptions(argv);
  if (opts.menu || opts.check || process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') fail('OPTIONS');
  return launchProfile(opts, await phoneSettings(opts));
}
async function launchProfile(opts, mobile) {
  if (opts.profile === 'local') return localDesk(mobile);
  if (opts.profile === 'research' || opts.profile === 'paper-research') {
    const { openDeepSeekDesk } = await import('./deepseek-workbench.mjs');
    return openDeepSeekDesk(
      [
        ...(opts.keychain ? ['--keychain'] : []),
        ...(opts.profile === 'paper-research' ? ['--paper', '--port', opts.port] : []),
      ],
      mobile,
    );
  }
  if (opts.profile === 'paper-read') {
    const { openWorkbench, discoverPaper } = await import('./ibkr-paper-read.mjs');
    const { config } = await discoverPaper([
      '--workbench',
      '--selected-paper',
      '--port',
      opts.port,
    ]);
    return openWorkbench(config, mobile);
  }
  const { openOrderDesk } = await import('./ibkr-paper-orders.mjs');
  return openOrderDesk(
    [
      '--authorize-selected-paper',
      ...(opts.amend ? ['--allow-price-change'] : []),
      '--port',
      opts.port,
    ],
    mobile,
  );
}
async function main(argv) {
  process.umask(0o077);
  const args = hubOptions(argv);
  const opts = args.menu ? await choose() : args;
  const info = inspectHub();
  console.log(
    'trading agent · Hub · ' +
      opts.profile +
      ' · Node ' +
      info.installed +
      ' · 推荐 ' +
      info.pinned,
  );
  if (!info.nodeReady) fail('NODE');
  if (!info.dependencies) fail('INSTALL');
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') fail('OPTIONS');
  const mobile = await phoneSettings(opts);
  if (opts.check) {
    console.log(
      '依赖版本一致 · 前端 ' +
        (info.desktopBuilt ? '已构建' : '首次启动会构建') +
        ' · 手机入口 ' +
        (mobile ? '配置格式通过' : '关闭'),
    );
    if (opts.tailscale)
      console.log('本机 Tailscale 身份与 HTTPS 域名匹配。仍需本人核对 Serve、手机连接与配对。');
    console.log('尚未验证模型、网络可达性或券商登录。');
    return;
  }
  if (opts.open && !['darwin', 'linux'].includes(process.platform)) fail('OPTIONS');
  // Rebuilding keeps the static app and server contracts from different releases apart.
  await import('./build-web.mjs');
  if (mobile) await import('./build-mobile.mjs');
  const desk = await launchProfile(opts, mobile);
  let stopping;
  const stop = () => {
    stopping ??= desk.close().catch(() => {
      process.exitCode = 1;
    });
    return stopping;
  };
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.once(sig, stop);
  try {
    const url = new URL(desk.url);
    if (
      url.hostname !== '127.0.0.1' ||
      url.protocol !== 'http:' ||
      !url.port ||
      url.pathname !== '/auth'
    )
      fail('LOCAL');
    console.log(
      '仅本机 · ' +
        (opts.profile === 'local'
          ? '个人账本与工具，不调用模型或券商'
          : opts.profile === 'research'
            ? 'DeepSeek 研究，按用量计费，未连接券商'
            : opts.profile === 'paper-read'
              ? 'IBKR PAPER 只读，临时数据'
              : opts.amend
                ? 'IBKR PAPER · 已允许改价，交易与改价需本人逐笔确认'
                : 'IBKR PAPER，交易需本人逐笔确认'),
    );
    if (mobile)
      console.log('手机专用回环端口 ' + mobile.port + ' · 需自行配置私人 Serve 和设备配对。');
    console.log('按 Control+C 停止。启动链接只给自己使用，请勿转发。');
    if (opts.open) {
      await promisify(execFile)(
        process.platform === 'darwin' ? '/usr/bin/open' : '/usr/bin/xdg-open',
        process.platform === 'darwin' && existsSync('/Applications/Google Chrome.app')
          ? ['-a', 'Google Chrome', desk.url]
          : [desk.url],
        {
          timeout: 15000,
          env: {
            HOME: homedir(),
            PATH: '/usr/bin:/bin',
            ...(process.env.DISPLAY ? { DISPLAY: process.env.DISPLAY } : {}),
          },
        },
      );
    } else console.log('Open: ' + desk.url);
  } catch (error) {
    await stop();
    throw error;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    const reasons = {
      INSTALL: '请在项目根目录运行 npm ci --ignore-scripts 安装锁定版本。',
      NODE: '需要 Node 26，建议安装 .nvmrc 标出的版本。',
      OPTIONS: '请检查参数。可使用 npm run hub -- --menu 选择工作台。请保留证书校验。',
      PAPER_CONFIRM: '启用 PAPER 订单需要显式 --authorize-selected-paper。只读请用 paper-read。',
      MOBILE: '请核对本人专用的 TRADING_MOBILE_ORIGIN、TRADING_MOBILE_USER 和手机端口。',
      TAILSCALE_CLIENT: '未读取到 Tailscale 客户端。请检查是否已安装、启动并登录。',
      TAILSCALE_CONFLICT:
        '当前已有手动手机配置。请用 --mobile，或清除手动域名和登录名后用 --tailscale。',
      TAILSCALE_STATUS: '请检查本人设备的 Tailscale 连接和域名。未启动手机服务。',
      TAILSCALE_HTTPS: '请本人核对 MagicDNS 和 HTTPS 证书设置。设备完整域名会公开，尚未启用转发。',
      HOME: '请检查本人的专用数据目录权限。未覆盖已有配置。',
      KEYCHAIN: '未找到可用的本机钥匙串条目。可使用本人的 DEEPSEEK_API_KEY 环境变量。',
      KEY_FORMAT: '请先配置本人的 DeepSeek API Key，或直接用 npm run hub 使用本地账本。',
      LOGIN: '请先在本机受信任的 IBKR Gateway 登录模拟账户。',
      EADDRINUSE: '端口已占用，请检查现有工作台或另选手机端口。',
    };
    console.error(
      Object.hasOwn(reasons, error?.code)
        ? reasons[error.code]
        : '启动未完成。请核对本机安装、数据目录、已运行实例以及所选连接，未自动切换模式。',
    );
    process.exitCode = 1;
  });
}
