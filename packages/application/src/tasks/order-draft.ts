import type { TradingTaskInput } from '../../../contracts/src/trading-tasks.ts';
import type {
  TaskDocument,
  TradingTaskDependencies,
} from '../../../domain/src/trading-task-ports.ts';
import { requestedOrderStatus } from '../order-question.ts';
import { checkExistingOrder } from './order-check.ts';
import { OptionContractQuerySchema } from '../../../contracts/src/option-contracts.ts';
import {
  TradingTaskError,
  isDocument,
  text,
  toJson,
  safeDocument,
  missing,
  observe,
  checkpoint,
} from './common.ts';
import type { TaskState, TaskHandler } from './common.ts';

export function createOrderDraftTask(dependencies: Pick<TradingTaskDependencies, 'orders'>): {
  draftOrder: TaskHandler<'draft_order'>;
} {
  function publicDraft(value: TaskDocument): TaskDocument {
    const result: TaskDocument = {};
    for (const key of [
      'id',
      'revision',
      'fields',
      'status',
      'state',
      'missing',
      'preview',
      'expiresAt',
      'brokerOrderId',
      'receipt',
      'requiresHumanConfirmation',
      'mode',
      'synthetic',
      'executionResultIsFill',
      'reconciliation',
      'warnings',
    ]) {
      if (value[key] !== undefined) result[key] = value[key];
    }
    return safeDocument(result);
  }

  async function draftOrder(
    input: TradingTaskInput<'draft_order'>,
    state: TaskState,
  ): Promise<TaskDocument> {
    const data: TaskDocument = {
      activity: input.refreshExisting ? 'STATUS' : 'DRAFT',
      accountId: input.accountId ?? null,
      draft: null,
      contractCandidates: null,
      requiresHumanConfirmation: true,
      submitted: false,
    };
    if (!dependencies.orders) {
      missing(state, 'orders', '订单草案服务尚未配置。');
      state.status = 'BLOCKED';
      return data;
    }
    const lookup = state.context.fromModel
      ? requestedOrderStatus(state.context.sourceMessage)
      : null;
    if (
      lookup &&
      (!input.refreshExisting ||
        input.draftId !== lookup.draftId ||
        (input.accountId !== undefined && input.accountId !== lookup.accountId))
    )
      throw new TradingTaskError(
        'ORDER_LOOKUP_MISMATCH',
        '本轮仅查询指定订单，请保持原账户和订单编号。',
        403,
      );
    if (input.refreshExisting && (Object.keys(input.intent).length || input.contractQuery))
      throw new TradingTaskError(
        'REFRESH_INPUT_CONFLICT',
        '只读查单不能同时修改订单参数；请分别明确请求。',
      );
    let prior: TaskDocument | null = null;
    if (input.draftId) {
      prior = await dependencies.orders.getIntent(input.draftId, state.context);
      checkpoint(state.context);
      if (prior.id !== input.draftId)
        throw new TradingTaskError('DRAFT_MISMATCH', '不能替换用户指定草案。', 403);
      const priorFields = isDocument(prior.fields) ? prior.fields : {};
      if (
        state.context.selectedAccountId &&
        priorFields.accountId !== state.context.selectedAccountId
      )
        throw new TradingTaskError('ACCOUNT_MISMATCH', '原草案未绑定本轮所选账户。', 403);
      if (lookup && lookup.accountId !== priorFields.accountId)
        throw new TradingTaskError(
          'ACCOUNT_MISMATCH',
          '查单结果与原订单不一致，请在券商核对。',
          403,
        );
      if (input.accountId && priorFields.accountId && priorFields.accountId !== input.accountId)
        throw new TradingTaskError(
          'ACCOUNT_MISMATCH',
          '账户变化必须创建新的独立草案，不能复用旧审批。',
          409,
        );
      if (input.refreshExisting) {
        if (!dependencies.orders.refreshIntent) {
          missing(state, 'order.refresh', '只读查单服务不可用。');
          state.status = 'BLOCKED';
          return data;
        }
        const refreshed = await checkExistingOrder(
          prior,
          input,
          dependencies.orders.refreshIntent,
          state,
        );
        data.accountId = text(priorFields.accountId);
        data.draft = publicDraft(refreshed);
        return data;
      }
      if (input.expectedRevision !== prior.revision)
        throw new TradingTaskError('VERSION_CONFLICT', '草案版本已变化，请读取当前版本。', 409);
    } else if (input.refreshExisting)
      throw new TradingTaskError('DRAFT_REQUIRED', '查询已提交订单需要明确草案ID。');

    const priorFields = isDocument(prior?.fields) ? prior.fields : {};
    const accountId = input.accountId ?? text(priorFields.accountId);
    if (!accountId && state.context.selectedAccountId) {
      missing(state, 'order.accountId', '请明确填写本次订单的账户，账户选择不会自动填入草案。');
      state.status = 'NEEDS_INPUT';
      return data;
    }
    data.accountId = accountId;
    const fields = safeDocument({ ...input.intent, ...(accountId ? { accountId } : {}) });
    if (input.contractQuery && (input.intent.assetClass ?? priorFields.assetClass) !== 'OPTION') {
      throw new TradingTaskError(
        'OPTION_QUERY_REQUIRED',
        '精确期权查询需要明确assetClass为OPTION。',
      );
    }
    checkpoint(state.context);
    const draft = await dependencies.orders.upsertIntent(
      { id: input.draftId, revision: input.expectedRevision, fields },
      state.context,
    );
    state.effects.push('SAVED_DRAFT');
    data.draft = publicDraft(draft);
    const actualFields = isDocument(draft.fields) ? draft.fields : fields;
    if (accountId && actualFields.accountId !== accountId)
      throw new TradingTaskError('ACCOUNT_MISMATCH', '草案服务返回了另一账户。', 403);
    const required = [
      'accountId',
      'symbol',
      'assetClass',
      'side',
      'positionEffect',
      'quantity',
      'type',
      'limitPrice',
      'currency',
      'timeInForce',
      'session',
      'conid',
    ];
    if (actualFields.assetClass === 'OPTION')
      required.push('expiration', 'right', 'strike', 'multiplier');
    for (const key of required)
      if (actualFields[key] === undefined)
        missing(state, `order.${key}`, '请补齐此项；不会以默认订单参数替代。');
    if (!accountId) state.status = 'NEEDS_INPUT';
    if (!actualFields.conid && typeof actualFields.symbol === 'string') {
      if (actualFields.assetClass === 'OPTION') {
        const query = OptionContractQuerySchema.safeParse({
          symbol: actualFields.symbol,
          expiration: actualFields.expiration,
          right: actualFields.right,
          strike: actualFields.strike,
          ...input.contractQuery,
        });
        if (query.success && dependencies.orders.optionContracts) {
          const candidates = await observe(state, 'order.contractCandidates', () =>
            dependencies.orders!.optionContracts!(query.data, state.context),
          );
          if (candidates) {
            data.contractCandidates = toJson(candidates);
            state.sources.push({
              label: 'order.contractCandidates',
              source: candidates.source,
              asOf: candidates.receivedAt,
            });
            if (candidates.query.underlyingConid === null) {
              missing(
                state,
                'order.underlyingConid',
                candidates.underlyings.length
                  ? '多个标的合约匹配，请从候选中核对并选择。'
                  : '没有精确匹配的标的合约，不能猜测conid。',
              );
            } else if (!candidates.contracts.length) {
              missing(
                state,
                'order.contractCandidates',
                '该到期日、方向和执行价没有精确匹配合约；不会替换为相邻日期。',
              );
            }
          }
        } else if (!dependencies.orders.optionContracts) {
          missing(state, 'order.contractCandidates', '精确期权查询服务未配置。');
        }
      } else {
        data.contractCandidates = await observe(state, 'order.contractCandidates', () =>
          dependencies.orders!.searchContracts(String(actualFields.symbol), state.context),
        );
      }
      state.nextActions.push(
        '从明确的合约查询结果核对conid与交割物；模型不自动选择账户或模糊合约。候选缺失的乘数和币种必须核实。',
      );
    }
    if (
      input.prepare &&
      !state.missing.some((item) => item.field.startsWith('order.')) &&
      typeof draft.id === 'string' &&
      typeof draft.revision === 'number'
    ) {
      const prepared = await observe(state, 'order.preview', () =>
        dependencies.orders!.prepareIntent(
          { id: String(draft.id), revision: Number(draft.revision) },
          state.context,
        ),
      );
      if (prepared) data.draft = publicDraft(prepared);
    }
    state.nextActions.push(
      '在界面核对最新预览，并由本人点击Human in the loop；对话文字和工具调用不能确认下单。',
    );
    return data;
  }
  return { draftOrder };
}
