/** Compatibility constructor: typed host owns assembly, guards and lifecycle. */
import { createTradingHostClass } from '../infrastructure/src/trading-host.ts';
import { resolveConfig } from './config.js';
import { createTaskTools, taskToolInventory } from '../agent-runtime/src/task-tools.ts';
import { errorBody } from './errors.js';

export const TradingService = createTradingHostClass({
  resolveConfig,
  tools: { createTools: createTaskTools, inventory: taskToolInventory },
  failure: errorBody,
});
