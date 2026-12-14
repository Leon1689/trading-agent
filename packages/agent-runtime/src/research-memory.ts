import type { ModelRuntime } from '@earendil-works/pi-coding-agent';

type Context = Parameters<ModelRuntime['streamSimple']>[1];

/** Project a single turn's consent onto requests, without adding memory to the native transcript. */
export function projectResearchMemory(
  context: Context,
  prompt: string,
  requestSessionId: string | undefined,
  conversationSessionId: string,
): Context {
  // Compaction and branch summaries have their own request IDs. They must not retain the preferences.
  if (!prompt || requestSessionId !== conversationSessionId) return context;
  return {
    ...context,
    messages: [...context.messages, { role: 'system', content: prompt, timestamp: Date.now() }],
  };
}
