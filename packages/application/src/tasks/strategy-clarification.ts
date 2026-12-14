import { separateStrategyRequests } from '../strategy-dialogue.ts';
import {
  StrategyParameterOriginsSchema,
  StrategyReviewSchema,
} from '../../../contracts/src/strategy-clarification.ts';
import type { TradingTaskInput } from '../../../contracts/src/trading-tasks.ts';
import { extractStrategyBrief } from '../../../domain/src/strategy-clarification.ts';
import type { StrategyBrief, ParameterOrigin } from '../../../domain/src/strategy-clarification.ts';
import type {
  TaskContext,
  TaskDocument,
  TaskStrategyVersion,
} from '../../../domain/src/trading-task-ports.ts';
import { TradingTaskError, isDocument } from './common.ts';

type Design = TradingTaskInput<'design_strategy'>;
type Clarification = {
  raw: StrategyBrief;
  turns: string[];
  requests: { turn: number; text: string }[];
};
export function clarification(input: Design, context: TaskContext): Clarification | null {
  if (
    context.fromModel &&
    !input.previewOnly &&
    /(?:只|仅|僅)[预預][览覽]|(?:不要|不得|不许|不許|禁止|勿)(?:保存|儲存)|(?:do not|don't|never) save|preview only/i.test(
      context.sourceMessage ?? '',
    )
  )
    throw new TradingTaskError('PREVIEW_ONLY', '本次只允许预览，不能保存策略。', 403);
  const mixed = Boolean(
    input.strategyId ||
    input.expectedVersion ||
    Object.keys(input.answers).length ||
    Object.keys(input.parameterSources ?? {}).length,
  );
  if (input.clarification && (mixed || context.fromModel))
    throw new TradingTaskError(
      'REVIEW_NOT_ALLOWED',
      '请本人单独核对文字草案，不可混入版本、模型参数或其他表单。',
      403,
    );
  if (mixed || (!input.clarification && !input.previewOnly)) return null;
  const latest = context.fromModel ? context.sourceMessage : input.intent;
  if (!latest && !input.clarification) return null;
  const previous =
    context.fromModel && context.previousStrategyQuestion
      ? [context.previousStrategyQuestion]
      : (input.clarification?.previous ?? []);
  const turns = [...previous, latest?.trim() ?? ''];
  if (turns.some((t) => !t || t.length > 2000) || turns.join('').length > 10000) {
    if (!input.clarification) return null;
    throw new TradingTaskError(
      'INVALID_CLARIFICATION',
      '每轮最多 2000 字符，整份策略最多 10000 字符。',
    );
  }
  const { parameters, requests } = context.fromModel
    ? separateStrategyRequests(turns)
    : { parameters: turns, requests: [] };
  const raw = extractStrategyBrief(parameters);
  if (!input.clarification && !Object.keys(raw.fields).length) return null;
  return { raw, turns, requests };
}

type Sources = Record<string, 'USER' | 'PROPOSED'>;
export function strategySources(
  input: Design,
  context: TaskContext,
  prior: TaskStrategyVersion | null,
  fields: TaskDocument,
  brief: Clarification | null,
): {
  sources: Sources;
  origins: Record<string, ParameterOrigin>;
} {
  if (
    Object.keys(input.parameterSources ?? {}).some(
      (k) => !Object.hasOwn(input.answers, k) || !Object.hasOwn(fields, k),
    )
  )
    throw new TradingTaskError(
      'INVALID_PARAMETER_SOURCE',
      '确认必须同时包含具体参数，不能只改来源。',
    );
  const sources: Sources = {};
  const origins: Record<string, ParameterOrigin> = {};
  for (const key of Object.keys(fields)) {
    if (brief) {
      sources[key] = 'PROPOSED';
      continue;
    }
    const edited = Object.hasOwn(input.answers, key);
    if (!edited) {
      sources[key] = prior?.parameterSources[key] ?? 'PROPOSED';
      const origin = prior?.parameterOrigins?.[key];
      if (origin) origins[key] = origin;
      continue;
    }
    const inheritedProposal =
      key === 'rulePlan' &&
      prior?.parameterSources.rulePlan !== 'USER' &&
      isDocument(fields.rulePlan) &&
      Object.keys(fields.rulePlan).some((k) => !Object.hasOwn(input.answers.rulePlan ?? {}, k));
    const accepted =
      !context.fromModel && !inheritedProposal && input.parameterSources?.[key] === 'USER';
    sources[key] = accepted ? 'USER' : 'PROPOSED';
    const previous = prior?.parameterOrigins?.[key];
    if (
      accepted &&
      previous &&
      prior &&
      JSON.stringify(prior.fields[key]) === JSON.stringify(fields[key])
    ) {
      origins[key] = previous;
    } else
      origins[key] = { source: context.fromModel ? 'MODEL' : accepted ? 'USER_INPUT' : 'PROPOSED' };
  }
  return { sources, origins: StrategyParameterOriginsSchema.parse(brief?.raw.origins ?? origins) };
}

/** Bind exact text and computed values to the current UI scope. The digest
 * detects changes, never supplies identity, authorization or order approval. */
export async function reviewBrief(
  brief: Clarification,
  ready: boolean,
  context: TaskContext,
  input: Design,
  fields: TaskDocument,
  sources: Sources,
): Promise<ReturnType<typeof StrategyReviewSchema.parse>> {
  const { turns, raw } = brief;
  let digest: string | null = null;
  if (
    ready &&
    !raw.issues.length &&
    input.clarification &&
    context.reviewSession &&
    !context.fromModel
  ) {
    const canonical = JSON.stringify([
      'STRATEGY_TEXT_V1',
      context.reviewSession,
      context.chatId ?? null,
      context.selectedAccountId ?? null,
      context.reviewSelectionRevision ?? null,
      context.allowedScopes.filter((k) => k !== 'researchWrite').sort(),
      turns,
      fields,
      raw.origins,
      raw.defaults,
    ]);
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
    digest = Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('');
  }
  const proof = input.clarification?.acceptedReview;
  const accepted = Boolean(proof && proof === digest && !input.previewOnly);
  if ((proof || !input.previewOnly) && !accepted)
    throw new TradingTaskError(
      'STALE_STRATEGY_REVIEW',
      '参数、提问、权限或账户已变化，请重新预览并逐项接受。',
      409,
    );
  if (accepted) {
    Object.assign(fields, raw.defaults);
    for (const key of Object.keys(fields)) sources[key] = 'USER';
  }
  return StrategyReviewSchema.parse({
    digest: accepted ? null : digest,
    accepted,
    count: turns.length,
    issues: raw.issues,
    ...(brief.requests.length ? { requests: brief.requests } : {}),
    defaults: raw.defaults,
  });
}
