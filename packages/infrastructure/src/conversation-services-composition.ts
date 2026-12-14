import { createPersonalWorkspace } from './personal-workspace-adapters.ts';
import { createResearchMemoryAdapter } from './research-memory-adapters.ts';
import { createChatTurnService } from './chat-turn-adapters.ts';
import { createChatJobs } from './chat-job-adapters.ts';
import { serviceFailure } from './service-composition-types.ts';
import type { DeploymentConfiguration } from '../../contracts/src/deployment-config.ts';

type PersonalInput = Parameters<typeof createPersonalWorkspace>[0];
type TurnInput = Parameters<typeof createChatTurnService>[0];
type JobsInput = Parameters<typeof createChatJobs>[0];
export interface ConversationServicesInput {
  store: PersonalInput['store'] &
    TurnInput['store'] &
    JobsInput['store'] &
    Parameters<typeof createResearchMemoryAdapter>[0];
  database: JobsInput['database'];
  events: JobsInput['events'];
  config: {
    limits: Pick<DeploymentConfiguration['limits'], 'listLimit' | 'imageBytes'>;
    pi: Pick<DeploymentConfiguration['pi'], 'timeoutMs'>;
  };
  activeChats: TurnInput['active'];
  enabled: boolean;
  supportsImages: boolean;
  run: TurnInput['run'];
  importAttachment: TurnInput['importAttachment'];
  failure: TurnInput['failure'];
  now(): number;
}
export interface ConversationServices {
  conversations: ReturnType<typeof createPersonalWorkspace>['conversations'];
  inbox: ReturnType<typeof createPersonalWorkspace>['inbox'];
  preferences: ReturnType<typeof createPersonalWorkspace>['preferences'];
  researchMemory: ReturnType<typeof createResearchMemoryAdapter>;
  chatTurns: ReturnType<typeof createChatTurnService>;
  chatJobs: ReturnType<typeof createChatJobs>;
}
export function createConversationServices(input: ConversationServicesInput): ConversationServices {
  const { store, config, now, activeChats, failure } = input;
  const personalWorkspace = createPersonalWorkspace({
    store,
    now,
    isActive: (id) => activeChats.has(id),
    listLimit: config.limits.listLimit,
    createError: serviceFailure,
  });
  const conversations = personalWorkspace.conversations;
  const inbox = personalWorkspace.inbox;
  const preferences = personalWorkspace.preferences;
  const researchMemory = createResearchMemoryAdapter(store, now);
  const chatTurns = createChatTurnService({
    memory: { forTurn: (revision) => researchMemory.forTurn(revision) },
    responseLanguage: () => preferences.get().language,
    store,
    active: activeChats,
    settings: {
      enabled: input.enabled,
      supportsImages: input.supportsImages,
      timeoutMs: config.pi.timeoutMs,
    },
    now,
    run: input.run,
    importAttachment: input.importAttachment,
    fail: serviceFailure,
    failure,
  });
  const chatJobs = createChatJobs({
    store,
    database: input.database,
    events: input.events,
    now,
    settings: {
      enabled: input.enabled,
      timeoutMs: config.pi.timeoutMs,
      maxInputBytes: config.limits.imageBytes * 6 + 65536,
    },
    run: (args, signal, observer) => chatTurns.send(args, signal, observer),
    recoverConversation: (args) => conversations.recover(args),
    fail: serviceFailure,
  });
  return { conversations, inbox, preferences, researchMemory, chatTurns, chatJobs };
}
