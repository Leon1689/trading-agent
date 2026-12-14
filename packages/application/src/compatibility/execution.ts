import type {
  CompatibilityRoutes,
  ContextMethod,
  InputMethod,
  SignalMethod,
  IdMethod,
  ReadMethod,
} from '../../../domain/src/compatibility.ts';
import { inputId, resultObject } from './input.ts';
export interface ExecutionCompatibilityPorts {
  trades: {
    upsert: ContextMethod;
    get: IdMethod;
    list: InputMethod;
    search: SignalMethod;
    options: SignalMethod;
    prepare: SignalMethod;
    review: InputMethod;
    confirm: SignalMethod;
    refresh: SignalMethod;
    discard: InputMethod;
  };
  monitor: { watch: InputMethod; status: InputMethod };
}
/** Compatibility adapters are never registered as model tools; the boundary enforces human kinds. */
export function executionCompatibility(p: ExecutionCompatibilityPorts): CompatibilityRoutes {
  return Object.freeze({
    'trade.intent': (input, context) => p.trades.upsert(input, context),
    'trade.get': (input) => p.trades.get(inputId(input)),
    'trade.list': (input, context) =>
      p.trades.list(context.chatId ? { chatId: context.chatId } : input),
    'trade.search': (input, context) => p.trades.search(input, context.signal),
    'trade.optionContracts': (input, context) => p.trades.options(input, context.signal),
    'trade.prepare': (input, context) => p.trades.prepare(input, context.signal),
    'trade.review': (input) => p.trades.review(input),
    'trade.confirm': (input, context) => p.trades.confirm(input, context.signal),
    'trade.refresh': (input, context) => p.trades.refresh(input, context.signal),
    'trade.discard': (input) => p.trades.discard(input),
    'trade.watch': (input) => p.monitor.watch(input),
    'trade.monitorStatus': (input) => p.monitor.status(input),
  });
}
export interface LocalExecutionCompatibilityPorts {
  paper: {
    preview: InputMethod;
    confirm: InputMethod;
    cancel: InputMethod;
    orders: InputMethod;
    createAccount: InputMethod;
    accounts: ReadMethod;
    account: IdMethod;
    fill: InputMethod;
    replaceDraft: InputMethod;
  };
  conditions: {
    create: InputMethod;
    list: InputMethod;
    get: IdMethod;
    cancel: InputMethod;
    evaluate: InputMethod;
    previewTriggered: InputMethod;
  };
}
export function localExecutionCompatibility(
  p: LocalExecutionCompatibilityPorts,
): CompatibilityRoutes {
  return Object.freeze({
    'order.preview': (input, context) => {
      const result = resultObject(p.paper.preview(input));
      if (context.actor === 'human') return result;
      const { confirmationToken: _confirmationToken, ...safe } = result;
      return { ...safe, message: '模拟草稿已保存；用户需在工作台重新预览并人工确认。' };
    },
    'order.confirm': (input) => p.paper.confirm(input),
    'order.cancel': (input) => p.paper.cancel(input),
    'order.list': (input) => p.paper.orders(input),
    'order.replaceDraft': (input) => p.paper.replaceDraft(input),
    'paper.create': (input) => p.paper.createAccount(input),
    'paper.list': () => p.paper.accounts(),
    'paper.get': (input) => p.paper.account(inputId(input)),
    'paper.fill': (input) => p.paper.fill(input),
    'conditions.create': (input) => p.conditions.create(input),
    'conditions.list': (input) => p.conditions.list(input),
    'conditions.get': (input) => p.conditions.get(inputId(input)),
    'conditions.cancel': (input) => p.conditions.cancel(input),
    'conditions.evaluate': (input) => p.conditions.evaluate(input),
    'conditions.previewTriggered': (input) => p.conditions.previewTriggered(input),
  });
}
