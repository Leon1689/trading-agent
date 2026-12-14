import type {
  CompatibilityRoutes,
  InputMethod,
  ReadMethod,
} from '../../../domain/src/compatibility.ts';
import { inputId } from './input.ts';
export interface WorkspaceCompatibilityPorts {
  shares: {
    create: InputMethod;
    list: InputMethod;
    revoke: InputMethod;
  };
  briefs: {
    create: InputMethod;
    list: InputMethod;
    update: InputMethod;
    run(id: string, signal?: AbortSignal, traceId?: string): unknown;
  };
  profile: {
    get: InputMethod;
    update: InputMethod;
  };
  settings: {
    get: ReadMethod;
    update: InputMethod;
  };
  audit: {
    list: ReadMethod;
  };
}
export function workspaceCompatibility(p: WorkspaceCompatibilityPorts): CompatibilityRoutes {
  return Object.freeze({
    'share.create': (input) => p.shares.create(input),
    'share.list': (input) => p.shares.list(input),
    'share.revoke': (input) => p.shares.revoke(input),
    'briefs.create': (input) => p.briefs.create(input),
    'briefs.list': (input) => p.briefs.list(input),
    'briefs.update': (input) => p.briefs.update(input),
    'briefs.run': (input, context) => p.briefs.run(inputId(input), context.signal, context.traceId),
    'profile.get': (input) => p.profile.get(input),
    'profile.update': (input) => p.profile.update(input),
    'settings.get': () => p.settings.get(),
    'settings.update': (input) => p.settings.update(input),
    'audit.list': () => p.audit.list(),
  });
}
