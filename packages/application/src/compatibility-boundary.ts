import { accountIdSchema } from '../../contracts/src/accounts.ts';
import {
  CompatibilityCatalogSchema,
  CompatibilityContextSchema,
  CompatibilityInputSchema,
  isCompatibilityValue,
} from '../../contracts/src/compatibility.ts';
import type {
  CompatibilityBoundaryPorts,
  CompatibilityContext,
  CompatibilityDescriptor,
  CompatibilityHandler,
} from '../../domain/src/compatibility.ts';
import { TradingError, assertTrading } from '../../domain/src/trading-error.ts';
import { isPublicServiceError } from './public-error.ts';

function normalizedError(error: unknown): Error {
  if (isPublicServiceError(error))
    return error instanceof TradingError
      ? error
      : new TradingError(error.code, error.message, error.status);
  if (error instanceof Error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError') return error;
  }
  return new TradingError('OPERATION_FAILED', '操作未完成；输入、数据或服务配置需要核对。', 500);
}

/** Old transport boundary only. Main Hono routes and the ten task tools do not call this class. */
export class CompatibilityBoundary {
  private readonly ports: CompatibilityBoundaryPorts;
  private readonly descriptors = new Map<string, CompatibilityDescriptor>();
  private readonly handlers = new Map<string, CompatibilityHandler>();

  constructor(ports: CompatibilityBoundaryPorts) {
    this.ports = ports;
    const parsed = CompatibilityCatalogSchema.safeParse(ports.catalog);
    assertTrading(parsed.success, 'INVALID_CATALOG', '兼容操作目录无效。', 500);
    for (const descriptor of parsed.data) {
      assertTrading(
        !this.descriptors.has(descriptor.operation),
        'DUPLICATE_OPERATION',
        '兼容目录操作重复。',
        500,
      );
      this.descriptors.set(descriptor.operation, descriptor);
    }
    for (const group of ports.groups) {
      for (const [name, handler] of Object.entries(group)) {
        assertTrading(
          this.descriptors.has(name),
          'UNDECLARED_OPERATION',
          `未登记的兼容操作：${name}`,
          500,
        );
        assertTrading(
          !this.handlers.has(name),
          'DUPLICATE_OPERATION',
          `重复的兼容操作：${name}`,
          500,
        );
        assertTrading(
          typeof handler === 'function',
          'INVALID_HANDLER',
          `兼容操作不可调用：${name}`,
          500,
        );
        this.handlers.set(name, handler);
      }
    }
    assertTrading(
      this.handlers.size === this.descriptors.size,
      'MISSING_OPERATION',
      '兼容操作映射不完整，拒绝启动。',
      500,
    );
  }

  get operationNames(): readonly string[] {
    return Object.freeze([...this.handlers.keys()].sort());
  }

  async execute(operation: string, input: unknown = {}, options: unknown = {}): Promise<unknown> {
    assertTrading(!this.ports.isClosing(), 'CLOSING', '服务正在关闭，请稍后重试。', 503);
    const contextInput = CompatibilityInputSchema.safeParse(options);
    const contextResult = CompatibilityContextSchema.safeParse({
      traceId: this.ports.id(),
      ...(contextInput.success ? contextInput.data : {}),
      taskId: this.ports.id(),
    });
    assertTrading(
      contextInput.success && !Object.hasOwn(contextInput.data, 'taskId') && contextResult.success,
      'INVALID_CONTEXT',
      '兼容调用身份或数据范围无效。',
    );
    const context: CompatibilityContext = contextResult.data;
    const work = (): Promise<unknown> => this.executeValidated(operation, input, context);
    return this.ports.run
      ? this.ports.run({ traceId: context.traceId, taskId: context.taskId }, work)
      : work();
  }

  private async executeValidated(
    operation: string,
    input: unknown,
    context: CompatibilityContext,
  ): Promise<unknown> {
    let accountContexts: Array<{
      accountId: string;
      environment: 'UNKNOWN';
      evidence: 'REQUEST_ONLY';
    }> = [];
    let inputHash: string | null = null;
    try {
      const descriptor = this.descriptors.get(operation);
      const handler = this.handlers.get(operation);
      assertTrading(descriptor && handler, 'UNKNOWN_OPERATION', '操作不存在。', 404);
      if (context.actor === 'model') {
        assertTrading(
          descriptor.model && descriptor.kind !== 'human',
          'HUMAN_REQUIRED',
          '该操作只能由用户在界面执行。',
          403,
        );
        assertTrading(
          (descriptor.requiredScopes ?? [descriptor.scope]).every((scope) =>
            context.allowedScopes.includes(scope),
          ),
          'SCOPE_DENIED',
          '本轮未允许访问该数据范围。',
          403,
          { scope: descriptor.scope },
        );
      }
      assertTrading(
        isCompatibilityValue(input),
        'INVALID_INPUT',
        '输入必须是有限数值和可序列化的JSON数据。',
      );
      const parsed = CompatibilityInputSchema.safeParse(input);
      assertTrading(parsed.success, 'INVALID_INPUT', '操作参数须为对象。');
      inputHash = this.ports.hash(input);
      try {
        this.ports.validate(parsed.data, descriptor.inputSchema);
      } catch {
        throw new TradingError('INVALID_INPUT', '输入不符合该操作的契约。');
      }
      const fields = parsed.data.fields;
      const account = accountIdSchema.safeParse(
        parsed.data.accountId ??
          (fields && typeof fields === 'object' && 'accountId' in fields
            ? fields.accountId
            : undefined),
      );
      if (account.success)
        accountContexts = [
          { accountId: account.data, environment: 'UNKNOWN', evidence: 'REQUEST_ONLY' },
        ];
      context.signal?.throwIfAborted();
      const result = await handler(parsed.data, context);
      this.ports.audit({
        traceId: context.traceId,
        taskId: context.taskId,
        accountContexts,
        operation,
        actor: context.actor,
        status: 'OK',
        inputHash,
        resultHash: this.ports.hash(result),
      });
      return result;
    } catch (error) {
      const normalized = normalizedError(error);
      const code = normalized instanceof TradingError ? normalized.code : normalized.name;
      this.ports.audit({
        traceId: context.traceId,
        taskId: context.taskId,
        accountContexts,
        operation: this.descriptors.has(operation) ? operation : 'unknown.operation',
        actor: context.actor,
        status: 'ERROR',
        code,
        inputHash,
      });
      throw normalized;
    }
  }
}
