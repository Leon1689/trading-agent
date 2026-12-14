import type { SessionManager } from '@earendil-works/pi-coding-agent';
import { NativeScopeHistorySchema } from '../../contracts/src/pi-runner-config.ts';
import { PI_FRAMEWORK, PiRunError } from './runtime-support.ts';
type HistoryReader = Pick<
  SessionManager,
  'getBranch' | 'getSessionId' | 'getSessionFile' | 'getHeader' | 'getLeafId' | 'getEntries'
>;
export function privateSessionScopes(manager: Pick<HistoryReader, 'getBranch'>): string[] {
  const scopes = new Set<string>();
  for (const entry of manager.getBranch()) {
    if (entry.type !== 'custom' || entry.customType !== 'trading.scope.v1') continue;
    const parsed = NativeScopeHistorySchema.safeParse(entry.data ?? {});
    if (!parsed.success)
      throw new PiRunError(
        'SESSION_CORRUPT',
        'Native session permissions are invalid; preserve the original history',
        409,
      );
    for (const scope of parsed.data.privateScopes ?? []) scopes.add(scope);
  }
  return [...scopes].sort();
}
export function nativeSessionMetadata(manager: HistoryReader): NativeSessionMetadata {
  const users = manager
    .getBranch()
    .filter((entry) => entry.type === 'message' && entry.message.role === 'user');
  return {
    userMessageCount: users.length,
    lastUserEntryId: users.at(-1)?.id ?? null,
    framework: PI_FRAMEWORK,
    sessionId: manager.getSessionId(),
    sessionFile: manager.getSessionFile(),
    parentSession: manager.getHeader()?.parentSession ?? null,
    leafId: manager.getLeafId(),
    entryCount: manager.getEntries().length,
    historyScopes: privateSessionScopes(manager),
  };
}
export function nativeSessionTree(manager: Pick<HistoryReader, 'getBranch'>): NativeSessionTree {
  let userMessageIndex = 0;
  return manager.getBranch().map((entry) => ({
    id: entry.id,
    parentId: entry.parentId,
    type: entry.type,
    ...(entry.type === 'message'
      ? {
          role: entry.message.role,
          ...(entry.message.role === 'user' ? { userMessageIndex: userMessageIndex++ } : {}),
        }
      : {}),
  }));
}

export type NativeSessionMetadata = {
  userMessageCount: number;
  lastUserEntryId: string | null;
  framework: typeof PI_FRAMEWORK;
  sessionId: string;
  sessionFile: string | undefined;
  parentSession: string | null;
  leafId: string | null;
  entryCount: number;
  historyScopes: string[];
};

export type NativeSessionTree = {
  userMessageIndex?: number | undefined;
  role?:
    | 'custom'
    | 'system'
    | 'user'
    | 'assistant'
    | 'toolResult'
    | 'branchSummary'
    | 'bashExecution'
    | 'compactionSummary'
    | undefined;
  id: string;
  parentId: string | null;
  type:
    | 'message'
    | 'custom'
    | 'label'
    | 'thinking_level_change'
    | 'model_change'
    | 'usage'
    | 'compaction'
    | 'branch_summary'
    | 'custom_message'
    | 'context_edit'
    | 'session_info';
}[];
