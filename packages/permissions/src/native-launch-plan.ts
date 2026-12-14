import { mkdirSync, existsSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { lookup } from 'node:dns/promises';
import { NativeLaunchRequestSchema } from '../../contracts/src/native-launch.ts';
import {
  independentModelKey,
  ProviderCredentialNamesSchema,
} from '../../contracts/src/model-credential.ts';
import {
  brokerHost,
  localTargetDenied,
  isLocalAddress,
  transportDirectory,
} from './local-transport.ts';
import {
  canonicalPath,
  distinctPath,
  scopedResourcePath,
  readNativeSettings,
  saveNativeSettings,
} from './native-file-policy.ts';
import { NativeConfigurationSchema } from '../../contracts/src/native-config.ts';
import type { NativeNetworkTarget } from '../../contracts/src/native-network.ts';

function fail(code: string, message: string): never {
  throw Object.assign(new Error(message), { code });
}
export function createNativeLaunchPlanner(dependencies: {
  bridge: string;
  bridgeSupportFiles?: readonly string[];
  packageRoot: string;
  sourceRoot: string;
  resolveNative(value: unknown): unknown;
}) {
  const { bridge, packageRoot: PI_PACKAGE_ROOT } = dependencies;
  return async function prepareNativeLaunch(input: unknown) {
    const parsed = NativeLaunchRequestSchema.safeParse(input);
    if (!parsed.success) fail('NATIVE_LAUNCH_INVALID', 'Native launch options are invalid');
    const { home, computer, config, args, scopes, env, proxy } = parsed.data;
    if (process.platform !== 'darwin' || !existsSync('/usr/bin/sandbox-exec'))
      fail(
        'SANDBOX_UNAVAILABLE',
        'Native trading launcher requires the macOS sandbox; official Pi remains installed',
      );
    const native = NativeConfigurationSchema.parse(dependencies.resolveNative(config.pi?.native));
    const source = resolve(dependencies.sourceRoot);
    const protectedData = [
      ...new Set([
        realpathSync(home),
        ...computer.protectedPaths.map(canonicalPath),
        ...(transportDirectory ? [transportDirectory] : []),
      ]),
    ];
    const protectedPaths = [...protectedData, canonicalPath(source)];
    const workspace = distinctPath(computer.workspace, protectedPaths);
    const agentDir = distinctPath(
      native.agentDir ?? home + '-pi',
      [...protectedPaths, workspace],
      true,
    );
    const r = native.resources;
    const explicitResources = args.some((arg) =>
      /^(?:--(?:extension|skill|prompt-template|theme|mcp)(?:=|$)|-e$)/.test(arg),
    );
    if (!scopes.includes('resources') && (native.resources.enabled || explicitResources))
      fail(
        'RESOURCES_SCOPE_REQUIRED',
        'The native entry discovers resources; grant resources explicitly or disable discovery',
      );
    const resourcePaths = [
      ...(r.enabled && r.skills ? r.skillPaths : []),
      ...(r.enabled && r.prompts ? r.promptPaths : []),
      ...(r.enabled && r.themes ? r.themePaths : []),
      ...(r.enabled && r.extensions ? r.extensionPaths : []),
    ];
    const canRead = scopes.includes('localRead') && computer.files.read;
    const readPaths = [
      ...native.permissions.readPaths.map((p) =>
        distinctPath(p, canRead ? protectedPaths : [...protectedPaths, workspace]),
      ),
      ...resourcePaths.map((p) => scopedResourcePath(p, protectedPaths, workspace, canRead)),
    ];
    const writePaths = native.permissions.writePaths.map((p) => distinctPath(p, protectedPaths));
    mkdirSync(agentDir, { recursive: true, mode: 0o700 });
    const resources = distinctPath(agentDir, [...protectedPaths, workspace]);
    const q = (p: string): string => JSON.stringify(p);
    const moduleRoot = resolve(PI_PACKAGE_ROOT, '../..');
    const read = [
      ...(canRead ? [workspace] : r.enabled ? [join(workspace, '.pi')] : []),
      resources,
      ...readPaths,
      '/System',
      '/usr',
      '/bin',
      '/sbin',
      '/Library/Apple',
      '/private/var/db/dyld',
      '/opt/homebrew/Cellar',
      '/opt/homebrew/opt',
      moduleRoot,
      dirname(realpathSync(process.execPath)),
    ];
    // File access by an extension is distinct from the separately sandboxed shell tool.
    const canWrite = scopes.includes('localWrite') && computer.files.write;
    const write = [resources, ...(canWrite ? [...writePaths, workspace] : [])];
    const destinations: NativeNetworkTarget[] = [];
    const brokerPorts = new Set<number>();
    const brokerURLs = [config.providers?.ibkr?.baseUrl, config.execution?.ibkr?.baseUrl].filter(
      (value): value is string => typeof value === 'string',
    );
    for (const brokerURL of brokerURLs) {
      const u = new URL(brokerURL);
      if (!['localhost', '127.0.0.1', '[::1]'].includes(u.hostname))
        fail('NATIVE_NETWORK_DENIED', 'Invalid gateway location');
      brokerPorts.add(Number(u.port || (u.protocol === 'https:' ? 443 : 80)));
    }
    const localDenied = (port: number): boolean => brokerPorts.has(port) || localTargetDenied(port);
    for (const port of native.permissions.loopbackListenPorts)
      if (localDenied(port)) fail('NATIVE_NETWORK_DENIED', 'Reserved local listener');
    for (const dest of native.permissions.network) {
      const [host, port] = dest.split(':');
      if (!host || !port) fail('NATIVE_NETWORK_DENIED', 'Invalid destination');
      if (brokerHost(host))
        fail('NATIVE_NETWORK_DENIED', 'Broker endpoints cannot be granted to extensions');
      const addresses = await lookup(host, { all: true, family: 4 });
      if (!addresses.length) fail('NATIVE_NETWORK_DENIED', 'Destination has no IPv4 address');
      for (const { address } of addresses) {
        if (isLocalAddress(address) && localDenied(Number(port)))
          fail('NATIVE_NETWORK_DENIED', 'Reserved local endpoint');
        destinations.push({ host, port: Number(port), address });
      }
    }
    // Broker credentials and parent HTTP auth are never in this process. Broker and all human operations exist only behind the IPC allowlist.
    const processExec =
      native.permissions.processExecution && scopes.includes('shell') && computer.shell.enabled;
    const contextFiles =
      r.enabled && r.contextFiles
        ? ['AGENTS.md', 'SYSTEM.md', 'APPEND_SYSTEM.md']
            .map((name) => '(literal ' + q(join(workspace, name)) + ')')
            .join(' ')
        : '';
    const denies = protectedData
      .map((p) => '(deny file-read-data file-write* (subpath ' + q(p) + '))')
      .join('\n');
    const profile = `(version 1)\n(deny default)\n(allow process-exec)\n${processExec ? '(allow process-fork)' : ''}\n(allow sysctl-read)\n(allow file-ioctl)\n${native.permissions.clipboard ? '(allow mach-lookup (global-name "com.apple.pasteboard.1"))' : ''}\n(allow file-read-metadata)\n(allow file-read* (literal "/") (literal ${q(workspace)}) ${contextFiles} ${read.map((p) => `(subpath ${q(p)})`).join(' ')} (literal ${q(bridge)}) ${(dependencies.bridgeSupportFiles ?? []).map((p) => `(literal ${q(p)})`).join(' ')} (literal ${q(join(dirname(bridge), 'package.json'))}) (literal ${q(join(source, 'package.json'))}) (literal "/dev/null") (literal "/dev/urandom") (literal "/dev/random") (literal "/dev/tty"))\n(allow file-write* ${write.map((p) => `(subpath ${q(p)})`).join(' ')} (literal "/dev/null") (literal "/dev/tty"))\n${denies}\n(deny network*)\n${native.permissions.loopbackListenPorts.map((port) => `(allow network-bind network-inbound (local tcp ${q('localhost:' + port)}))`).join('\n')}\n${destinations.length ? '(allow network-outbound ' + `(remote tcp ${q('localhost:' + (proxy?.port ?? 1))})` + ')' : ''}`;
    const settingsPath = join(resources, 'settings.json');
    const stored = readNativeSettings(settingsPath);
    const settings = {
      ...stored,
      ...native.settings,
      ...(config.pi?.provider
        ? { defaultProvider: config.pi.provider, defaultModel: config.pi.model }
        : {}),
    };
    if (Object.keys(native.settings).length || !existsSync(settingsPath))
      saveNativeSettings(settingsPath, settings);
    const cliArgs = [];
    if (!r.enabled || !r.extensions) cliArgs.push('--no-extensions');
    if (!r.enabled || !r.skills) cliArgs.push('--no-skills');
    if (!r.enabled || !r.prompts) cliArgs.push('--no-prompt-templates');
    if (!r.enabled || !r.themes) cliArgs.push('--no-themes');
    if (!r.enabled || !r.contextFiles) cliArgs.push('--no-context-files');
    if (!r.enabled || !r.mcp) cliArgs.push('--no-mcp');
    for (const [key, flag, category] of [
      ['skillPaths', '--skill', 'skills'],
      ['promptPaths', '--prompt-template', 'prompts'],
      ['themePaths', '--theme', 'themes'],
      ['extensionPaths', '--extension', 'extensions'],
    ] as const)
      if (r.enabled && r[category]) for (const path of r[key]) cliArgs.push(flag, path);
    const childEnv: Record<string, string> = {
      ...native.environment,
      HOME: resources,
      PI_CODING_AGENT_DIR: resources,
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin',
      TMPDIR: resources,
      LANG: env.LANG ?? 'en_US.UTF-8',
      TERM: env.TERM ?? 'xterm-256color',
      OPENSSL_CONF: '/dev/null',
      ...(destinations.length
        ? {
            NODE_USE_ENV_PROXY: '1',
            HTTP_PROXY: proxy?.url ?? '',
            HTTPS_PROXY: proxy?.url ?? '',
            http_proxy: proxy?.url ?? '',
            https_proxy: proxy?.url ?? '',
            NO_PROXY: '',
            no_proxy: '',
          }
        : { PI_OFFLINE: '1' }),
    };
    // Model auth is configured in the native Pi home (/login). An explicit model key variable may be forwarded; never copy the application's environment.
    const modelKey = config.pi?.apiKeyEnv ? env[config.pi.apiKeyEnv] : undefined;
    if (config.pi?.apiKeyEnv && modelKey) childEnv[config.pi.apiKeyEnv] = modelKey;
    return {
      command: '/usr/bin/sandbox-exec',
      args: [
        '-p',
        profile,
        realpathSync(process.execPath),
        join(PI_PACKAGE_ROOT, 'dist/bundle/cli.js'),
        '--extension',
        bridge,
        ...cliArgs,
        ...args,
      ],
      options: { cwd: workspace, env: childEnv, detached: true },
      nativeHome: resources,
      profile,
      scopes,
      networkTargets: destinations,
    };
  };
}

// Do not enumerate the parent environment or read values from unapproved names.
export function nativeEnvironment(
  source: Readonly<Record<string, string | undefined>>,
  name: unknown,
  providers: unknown,
): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { LANG: source.LANG, TERM: source.TERM };
  const parsed = ProviderCredentialNamesSchema.optional().safeParse(providers);
  if (
    typeof name === 'string' &&
    name &&
    parsed.success &&
    independentModelKey(name, parsed.data) &&
    Object.hasOwn(source, name)
  )
    env[name] = source[name];
  return env;
}
