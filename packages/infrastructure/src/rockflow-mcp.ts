import { createHash } from 'node:crypto';

import {
  RockflowTools,
  RockflowCatalogSchema,
  RockflowReadToolSchema,
  RockflowRpcResponseSchema,
  RockflowMcpInitSchema,
  RockflowCallSchema,
} from '../../contracts/src/rockflow-read.ts';
import type { RockflowTool, RockflowSettings } from '../../contracts/src/rockflow-read.ts';
import type { ProviderSettings } from '../../contracts/src/provider-settings.ts';
import { isObject, reject } from './provider-values.ts';
import { createRockflowSessionRunner, rockflowJson } from './rockflow-transport.ts';

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (isObject(value))
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, sorted(value[k])]),
    );
  return value;
}
/** Hash only the three complete reviewed descriptors in a stable order. Never approve on first use. */
export function rockflowCatalogDigest(result: unknown): string {
  const parsed = RockflowCatalogSchema.safeParse(result);
  if (!parsed.success) reject('TOOL_CONTRACT', 'RockFlow catalog is incomplete or ambiguous', 502);
  const selected = RockflowTools.map((name) => {
    const tool = parsed.data.tools.find((item) => item.name === name);
    if (!tool || !RockflowReadToolSchema.safeParse(tool).success)
      reject('TOOL_CONTRACT', 'RockFlow read tool requires independent review', 502);
    return sorted(tool);
  });
  return createHash('sha256').update(JSON.stringify(selected)).digest('hex');
}
export function readRockflowField(value: unknown, path: readonly string[]): unknown {
  let row = value;
  for (const name of path) {
    if (!isObject(row) || !Object.hasOwn(row, name))
      reject('UPSTREAM_SCHEMA', 'RockFlow mapped field is missing', 502);
    row = row[name];
  }
  return row;
}
function assertAliases(source: unknown, expected: string): void {
  if (Array.isArray(source)) {
    for (const item of source) assertAliases(item, expected);
    return;
  }
  if (!isObject(source)) return;
  for (const [key, value] of Object.entries(source)) {
    const alias = key.toLowerCase().replaceAll('_', '');
    if (
      (['accountid', 'brokeraccountid', 'tradeaccountid', 'accountno'].includes(alias) &&
        value !== expected) ||
      (['accountenvironment', 'environment', 'tradeenvironment', 'tradeenv'].includes(alias) &&
        value !== 'PAPER') ||
      (['ispaper', 'issimulated'].includes(alias) && value !== true) ||
      (alias === 'islive' && value !== false)
    )
      reject('ACCOUNT_IDENTITY', 'Conflicting RockFlow account evidence', 403);
    if (
      (['nextcursor', 'nextpage', 'nexttoken', 'continuationtoken'].includes(alias) &&
        value !== null &&
        value !== '') ||
      (['hasmore', 'truncated', 'iserror'].includes(alias) && value !== false) ||
      (alias === 'success' && value !== true) ||
      (alias === 'error' && value !== null)
    )
      reject('UPSTREAM_SCHEMA', 'Partial or failed RockFlow result', 502);
    assertAliases(value, expected);
  }
}
export function createRockflowReader(limits: ProviderSettings['limits'], fetchImpl: typeof fetch) {
  const run = createRockflowSessionRunner(limits, fetchImpl);
  return async function read(
    config: RockflowSettings,
    token: string,
    snapshot: boolean,
    signal?: AbortSignal,
  ) {
    return run(token, signal, async (post) => {
      let sequence = 0;
      let version = '2025-11-25';
      const rpc = async (method: string, params: object): Promise<Record<string, unknown>> => {
        const id = 'rf-' + String(++sequence);
        const parsed = RockflowRpcResponseSchema.safeParse(
          await post({ jsonrpc: '2.0', id, method, params }, version),
        );
        if (!parsed.success || parsed.data.id !== id)
          reject('UPSTREAM_SCHEMA', 'Invalid or mismatched RockFlow RPC response', 502);
        return parsed.data.result;
      };
      const init = RockflowMcpInitSchema.safeParse(
        await rpc('initialize', {
          protocolVersion: version,
          capabilities: {},
          clientInfo: { name: 'trading-agent-read', version: '1.0.0' },
        }),
      );
      if (!init.success)
        reject('UPSTREAM_SCHEMA', 'Unsupported RockFlow MCP protocol or capabilities', 502);
      version = init.data.protocolVersion;
      await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, version);
      if (rockflowCatalogDigest(await rpc('tools/list', {})) !== config.reviewedCatalogSha256)
        reject('TOOL_CONTRACT', 'RockFlow read contract has changed', 502);
      async function call(name: RockflowTool): Promise<Record<string, unknown>> {
        const parsed = RockflowCallSchema.safeParse(
          await rpc('tools/call', { name, arguments: {} }),
        );
        if (!parsed.success) reject('UPSTREAM_SCHEMA', 'Invalid RockFlow read result', 502);
        const { structuredContent, content } = parsed.data;
        const text = content?.[0]?.text;
        const other = text === undefined ? undefined : rockflowJson(text, true);
        if (
          structuredContent &&
          other !== undefined &&
          JSON.stringify(sorted(structuredContent)) !== JSON.stringify(sorted(other))
        )
          reject('UPSTREAM_SCHEMA', 'Ambiguous RockFlow tool results', 502);
        const data = structuredContent ?? other;
        if (!isObject(data) || JSON.stringify(data).includes(token))
          reject('UPSTREAM_SCHEMA', 'Unsafe RockFlow tool result', 502);
        const map =
          config.bindings[
            name === 'get_profile' ? 'profile' : name === 'get_positions' ? 'positions' : 'assets'
          ];
        if (
          readRockflowField(data, map.account) !== config.accountId ||
          readRockflowField(data, map.environment) !== 'PAPER'
        )
          reject('ACCOUNT_IDENTITY', 'RockFlow PAPER allowlist did not match', 403);
        assertAliases(data, config.accountId);
        return data;
      }
      await call('get_profile');
      if (!snapshot) return { positions: [], cash: [] };
      const rows = async (
        name: 'get_positions' | 'get_assets',
        path: string[],
        limit: number,
      ): Promise<unknown[]> => {
        const list = readRockflowField(await call(name), path);
        if (!Array.isArray(list) || list.length > limit || !list.every(isObject))
          reject('UPSTREAM_SCHEMA', 'RockFlow records are incomplete or exceed limits', 502);
        return list;
      };
      const positions = await rows(
        'get_positions',
        config.bindings.positions.rows,
        Math.min(5000, limits.maxItems),
      );
      const cash = await rows(
        'get_assets',
        config.bindings.assets.rows,
        Math.min(1000, limits.maxItems),
      );
      await call('get_profile');
      return { positions, cash };
    });
  };
}
