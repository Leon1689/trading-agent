import { z } from 'zod';
import { TaskResultSchema, TRADING_TASK_NAMES } from './trading-tasks.ts';
import { EventPayloadSchema } from './events.ts';

export const CHAT_TASK_RESULT_BYTES = 2 * 1024 * 1024;
const callId = z.string().min(1).max(160);
export const ChatTaskResultSchema = z
  .strictObject({
    callId,
    name: z.enum(TRADING_TASK_NAMES),
    result: TaskResultSchema,
  })
  .refine((value) => value.name === value.result.task, 'Task result must match the observed tool');
export type ChatTaskResult = z.infer<typeof ChatTaskResultSchema>;
export const ChatTaskUnavailableSchema = z.strictObject({
  callId,
  name: z.enum(TRADING_TASK_NAMES),
  code: z.enum(['INVALID_RESULT', 'UNSAFE_RESULT', 'RESULT_TOO_LARGE']),
  message: z.string(),
});
export type ChatTaskUnavailable = z.infer<typeof ChatTaskUnavailableSchema>;
const completion = z.object({
  type: z.literal('tool_execution_end'),
  toolCallId: callId,
  toolName: z.enum(TRADING_TASK_NAMES),
  result: z.object({ details: z.unknown() }),
});

/** Bound recursion before JSON/zod parsing; the serialized presentation omits optional undefined fields. */
function serializable(
  value: unknown,
  ancestors = new Set<object>(),
  budget = { nodes: 0 },
  depth = 0,
): boolean {
  if (++budget.nodes > 150_000 || depth > 40) return false;
  if (
    value === null ||
    value === undefined ||
    typeof value === 'boolean' ||
    typeof value === 'string'
  )
    return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object' || ancestors.has(value)) return false;
  if (
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) !== Object.prototype &&
    Object.getPrototypeOf(value) !== null
  )
    return false;
  ancestors.add(value);
  const valid = Object.entries(value).every(
    ([key, item]) =>
      !['__proto__', 'constructor', 'prototype'].includes(key) &&
      serializable(item, ancestors, budget, depth + 1),
  );
  ancestors.delete(value);
  return valid;
}

/** Only completed trading-task details cross this boundary; native tool output/arguments/thinking do not. */
export function projectChatTaskResult(raw: unknown): {
  type: 'chat.task.result' | 'chat.task.unavailable';
  payload: Record<string, unknown>;
} | null {
  const event = completion.safeParse(raw);
  if (!event.success) return null;
  const { toolCallId, toolName, result } = event.data;
  const unavailable = (
    code: ChatTaskUnavailable['code'],
  ): { type: 'chat.task.unavailable'; payload: ChatTaskUnavailable } => ({
    type: 'chat.task.unavailable' as const,
    payload: {
      callId: toolCallId,
      name: toolName,
      code,
      message:
        code === 'RESULT_TOO_LARGE'
          ? '结果超出对话卡片大小限额。请缩小研究范围，或通过会话菜单导出原生JSONL核对完整记录；本次不会自动重跑任务。'
          : '该任务的结构化结果未通过展示校验，未保存为研究卡；请核对任务状态，不将缺失结果当成成功。',
    },
  });
  if (!serializable(result.details)) return unavailable('UNSAFE_RESULT');
  const serialized = JSON.stringify(result.details);
  if (serialized === undefined) return unavailable('INVALID_RESULT');
  if (new TextEncoder().encode(serialized).length > CHAT_TASK_RESULT_BYTES)
    return unavailable('RESULT_TOO_LARGE');
  const normalized: unknown = JSON.parse(serialized);
  const parsed = ChatTaskResultSchema.safeParse({
    callId: toolCallId,
    name: toolName,
    result: normalized,
  });
  if (!parsed.success) return unavailable('INVALID_RESULT');
  if (!EventPayloadSchema.safeParse(parsed.data).success) return unavailable('UNSAFE_RESULT');
  return { type: 'chat.task.result', payload: parsed.data };
}
