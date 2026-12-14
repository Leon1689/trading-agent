import { SettingsManager, DefaultResourceLoader } from '@earendil-works/pi-coding-agent';
import { z } from 'zod';
import {
  resolveNativeConfiguration,
  nativeTextResourcePolicy,
  nativeConfigurationError,
} from '../../application/src/native-resources.ts';
import type { NativeResourcePaths } from '../../application/src/native-resources.ts';
import type { NativeConfiguration } from '../../contracts/src/native-config.ts';

type OfficialSettings = Parameters<SettingsManager['applyOverrides']>[0];
export type ValidatedNativeConfiguration = Omit<NativeConfiguration, 'settings'> & {
  settings: OfficialSettings;
};
const definitions: Array<[string, string, string]> = [
  ['agent', 'Agent循环、事件、工具执行', 'SDK / native'],
  ['sessions', '原生JSONL、继续、分支、树、标签', 'SDK / native'],
  ['compaction', '自动/手动压缩、分支摘要', 'SDK / native'],
  ['retry', '自动重试、供应商重试、退避', 'SDK / native'],
  ['thinking', '思考档位与模型思考预算', 'SDK / native'],
  ['resources', 'AGENTS、SYSTEM、APPEND_SYSTEM、Skills、提示模板', 'SDK / native'],
  ['themes', '主题、键位、终端图像与编辑器', 'native'],
  ['extensions', '扩展、命令、事件、自定义UI、工具/模型注册', 'native'],
  ['packages', 'npm/git/local Pi包、安装、更新、移除', 'native'],
  ['mcp', 'stdio/HTTP MCP、资源、认证、工具暴露', 'native'],
  ['codemode', 'codemode、tool_search、动态工具', 'native'],
  ['builtinTools', 'read/bash/edit/write/grep/find/ls/powershell', 'SDK / native'],
  ['models', '供应商、自定义models、模型切换/路由', 'native; SDK显式模型'],
  ['auth', 'API key、OAuth、登录/登出', 'native'],
  ['queues', 'steering、follow-up、队列/中断', 'native'],
  ['cli', 'TUI、print、JSON、RPC、CLI参数', 'native'],
  ['exports', '会话导出HTML/JSONL、分享', 'native; SDK JSONL'],
  ['cache', 'cache warming、transport、缓存设置', 'SDK / native'],
  ['settings', '官方设置schema、全局/项目设置、项目信任', 'SDK / native'],
  ['platform', '终端/平台支持与环境变量', '官方能力保留；交易隔离后端当前macOS'],
];
export const NATIVE_CAPABILITIES = definitions.map(([id, title, entry]) => ({
  id,
  title,
  entry,
  retained: true,
}));

/** Only this adapter owns SDK settings and resource loading. The host supplies official schema I/O. */
export function createNativeConfigurationRuntime(input: {
  schema: unknown;
  checkOfficialSettings(value: unknown): boolean;
  paths: NativeResourcePaths;
}): Readonly<NativeConfigurationRuntime> {
  const schema = z
    .object({ properties: z.record(z.string(), z.unknown()) })
    .passthrough()
    .parse(input.schema);
  const settingsSchema = z.custom<OfficialSettings>((value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    if (Object.keys(value).some((key) => !Object.hasOwn(schema.properties, key))) return false;
    return input.checkOfficialSettings(value);
  });
  const resolvePiNative = (value: unknown = {}): ValidatedNativeConfiguration => {
    const native = resolveNativeConfiguration(
      value,
      input.paths,
      (settings) => settingsSchema.safeParse(settings).success,
    );
    return { ...native, settings: settingsSchema.parse(native.settings) };
  };
  const piSettings = (
    native: ValidatedNativeConfiguration,
    options: { cwd?: string; agentDir?: string; provider?: string; model?: string } = {},
  ): SettingsManager => {
    if (native.settingsSource === 'files' && (!options.cwd || !options.agentDir))
      throw nativeConfigurationError(
        'File settings require explicit workspace and agent directories.',
      );
    const manager =
      native.settingsSource === 'files' && options.cwd && options.agentDir
        ? SettingsManager.create(options.cwd, options.agentDir)
        : SettingsManager.inMemory();
    manager.applyOverrides({
      ...settingsSchema.parse(native.settings),
      ...(options.provider
        ? { defaultProvider: options.provider, defaultModel: options.model }
        : {}),
    });
    return manager;
  };
  const textResources = async (
    native: ValidatedNativeConfiguration,
    options: { cwd: string; agentDir: string; settingsManager: SettingsManager; policy: string },
  ): Promise<DefaultResourceLoader> => {
    // Executable resources retain the isolated official entry. They cannot run in the broker host.
    const settings = SettingsManager.inMemory({
      ...options.settingsManager.getSettings(),
      packages: [],
      extensions: [],
      defaultProjectTrust: 'never',
    });
    const { allowed } = nativeTextResourcePolicy(native, options, input.paths);
    const resources = native.resources;
    const loader = new DefaultResourceLoader({
      cwd: options.cwd,
      agentDir: options.agentDir,
      settingsManager: settings,
      noExtensions: true,
      noSkills: !resources.enabled || !resources.skills,
      noPromptTemplates: !resources.enabled || !resources.prompts,
      noThemes: !resources.enabled || !resources.themes,
      noContextFiles: !resources.enabled || !resources.contextFiles,
      additionalSkillPaths: resources.enabled && resources.skills ? resources.skillPaths : [],
      additionalPromptTemplatePaths:
        resources.enabled && resources.prompts ? resources.promptPaths : [],
      additionalThemePaths: resources.enabled && resources.themes ? resources.themePaths : [],
      skillsOverride: (base) => ({
        ...base,
        skills: base.skills.filter((skill) => allowed(skill.filePath)),
      }),
      promptsOverride: (base) => ({
        ...base,
        prompts: base.prompts.filter((prompt) => allowed(prompt.filePath)),
      }),
      agentsFilesOverride: (base) => ({
        agentsFiles: base.agentsFiles.filter((file) => allowed(file.path)),
      }),
      appendSystemPromptOverride: (base) => [...base, options.policy],
    });
    const systemPrompt = loader.getSystemPrompt.bind(loader);
    const appendPrompt = loader.getAppendSystemPrompt.bind(loader);
    const requireAllowedSources = (): void => {
      const system = loader.getSystemPromptSource();
      const sources = [...loader.getAppendSystemPromptSources(), ...(system ? [system] : [])];
      if (sources.some((source) => !allowed(source.path)))
        throw nativeConfigurationError(
          'System prompt source requires an independent readPaths grant.',
        );
    };
    // Failed reloads and a later symlink change must not expose disallowed prompt content.
    loader.getSystemPrompt = () => {
      requireAllowedSources();
      return systemPrompt();
    };
    loader.getAppendSystemPrompt = () => {
      requireAllowedSources();
      return appendPrompt();
    };
    const reload = loader.reload.bind(loader);
    // The SDK discovers SYSTEM/APPEND_SYSTEM separately from AGENTS. Check their resolved source too.
    loader.reload = async (reloadOptions): Promise<void> => {
      await reload(reloadOptions);
      requireAllowedSources();
    };
    await loader.reload();
    return loader;
  };
  const nativeCapabilities = (
    native: ValidatedNativeConfiguration,
    manager?: SettingsManager,
  ): NativeCapabilities => {
    const settings = manager ?? SettingsManager.inMemory(settingsSchema.parse(native.settings));
    return {
      effectiveSource: manager
        ? 'loaded-settings'
        : native.settingsSource === 'files'
          ? 'configured-overrides; file settings resolved at session start'
          : 'memory-settings',
      effective: {
        autoCompaction: settings.getCompactionEnabled(),
        autoRetry: settings.getRetryEnabled(),
        thinking: settings.getDefaultThinkingLevel() ?? 'medium',
        cacheWarming: settings.getCacheWarmingMode(),
        promptTemplates: native.expandPromptTemplates,
      },
      upstreamVersion: '1.6.0',
      settingsKeys: Object.keys(schema.properties),
      settings: native.settings,
      resources: native.resources,
      settingsSource: native.settingsSource,
      tools: native.tools,
      capabilities: NATIVE_CAPABILITIES,
      completeEntry: 'npm run native -- --home <app-home> -- <official Pi arguments>',
      webExecutableResources: 'Use isolated native entry; not loaded inside broker host',
      network: native.permissions.network,
    };
  };
  return Object.freeze({ resolvePiNative, piSettings, textResources, nativeCapabilities });
}

export type NativeCapabilities = {
  effectiveSource: string;
  effective: {
    autoCompaction: boolean;
    autoRetry: boolean;
    thinking: NonNullable<ReturnType<SettingsManager['getDefaultThinkingLevel']>>;
    cacheWarming: ReturnType<SettingsManager['getCacheWarmingMode']>;
    promptTemplates: boolean;
  };
  upstreamVersion: string;
  settingsKeys: string[];
  settings: OfficialSettings;
  resources: NativeConfiguration['resources'];
  settingsSource: 'memory' | 'files';
  tools: NativeConfiguration['tools'];
  capabilities: { id: string; title: string; entry: string; retained: boolean }[];
  completeEntry: string;
  webExecutableResources: string;
  network: string[];
};
export interface NativeConfigurationRuntime {
  resolvePiNative(value?: unknown): ValidatedNativeConfiguration;
  piSettings(
    native: ValidatedNativeConfiguration,
    options?: { cwd?: string; agentDir?: string; provider?: string; model?: string },
  ): SettingsManager;
  textResources(
    native: ValidatedNativeConfiguration,
    options: { cwd: string; agentDir: string; settingsManager: SettingsManager; policy: string },
  ): Promise<DefaultResourceLoader>;
  nativeCapabilities(
    native: ValidatedNativeConfiguration,
    manager?: SettingsManager,
  ): NativeCapabilities;
}
