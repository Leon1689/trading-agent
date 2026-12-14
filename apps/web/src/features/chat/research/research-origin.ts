import { ResearchReferenceSchema } from '../../../../../../packages/contracts/src/research-origin.ts';
import type { ResearchReference } from '../../../../../../packages/contracts/src/research-origin.ts';
import { TASK_INPUT_SCHEMAS } from '../../../../../../packages/contracts/src/trading-tasks.ts';
import type { TaskResult } from '../../../../../../packages/contracts/src/trading-tasks.ts';
import { document, documents } from '../../../shared/models.ts';
import { buildTaskInput } from '../task-input.ts';
import { UiInputError } from '../../../shared/input-error.ts';

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value : null;
function referenceUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

/** Keep provider/event identities separate; source times are never replaced with task retrieval time. */
export function researchReferences(result: TaskResult): ResearchReference[] {
  if (!result.data || !['research_market', 'research_prediction'].includes(result.task)) return [];
  const data = document(result.data);
  const references: ResearchReference[] = [];
  const add = (
    kind: ResearchReference['kind'],
    item: Record<string, unknown>,
    envelope: Record<string, unknown>,
    provider?: unknown,
  ): void => {
    const value = ResearchReferenceSchema.safeParse({
      kind,
      taskId: result.taskId,
      taskGeneratedAt: result.generatedAt,
      title: text(item.title) ?? text(item.question),
      provider:
        text(provider) ?? text(envelope.source) ?? text(item.source) ?? text(item.publisher),
      sourceId: text(item.id) ?? text(item.symbol),
      url: referenceUrl(item.url),
      publishedAt: text(item.publishedAt),
      asOf: text(item.asOf) ?? text(envelope.asOf),
      receivedAt: text(envelope.receivedAt),
      sourceConditions: text(item.rules) ?? text(item.description),
      verification: 'REFERENCE_UNVERIFIED',
    });
    if (value.success) references.push(value.data);
  };
  if (result.task === 'research_market') {
    for (const security of documents(data.securities)) {
      const news = document(security.news);
      for (const item of documents(news.data)) add('NEWS', item, news);
    }
    for (const item of documents(document(document(data.calculation).events).items))
      add('NEWS', item, {});
    // A research question is a viewpoint reference, not an invented external event.
    add('MARKET_VIEW', { title: data.question }, {});
  } else {
    for (const group of documents(data.markets)) {
      const provider = document(group.result);
      for (const item of documents(provider.data))
        add('PREDICTION', item, provider, item.platform ?? group.platform);
    }
    for (const event of documents(data.events)) {
      const provider = document(event.detail);
      const detail = documents(provider.data)[0] ?? document(provider.data);
      add(
        'PREDICTION',
        { ...detail, id: detail.id ?? event.id },
        provider,
        detail.platform ?? event.platform,
      );
    }
  }
  const unique = new Map(references.map((item) => [JSON.stringify(item), item]));
  return [...unique.values()];
}

export function buildResearchStrategyInput(
  reference: ResearchReference,
  form: FormData,
  save: boolean,
): ReturnType<typeof TASK_INPUT_SCHEMAS.design_strategy.parse> {
  const generic = buildTaskInput('strategy', form, save);
  const parsedInput = TASK_INPUT_SCHEMAS.design_strategy.safeParse(generic.input);
  if (!parsedInput.success)
    throw new UiInputError('请核对策略参数的类型、范围与格式；未明确的条件可以留空。');
  const existing = parsedInput.data;
  const parsedOrigin = TASK_INPUT_SCHEMAS.design_strategy.safeParse({
    ...existing,
    answers: {
      ...existing.answers,
      researchOrigin: {
        reference,
        hypothesis: String(form.get('hypothesis') ?? ''),
        activationCondition: String(form.get('activationCondition') ?? ''),
      },
    },
    // Attribution belongs to source metadata, not acceptance of investment parameters.
    parameterSources: { ...existing.parameterSources, researchOrigin: 'PROPOSED' },
  });
  if (!parsedOrigin.success)
    throw new UiInputError('请核对引用来源、研究假设和触发条件；必填文字不可空白或超长。');
  return parsedOrigin.data;
}
