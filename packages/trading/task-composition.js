/** Legacy import bridge; task assembly and the draft-only boundary are typed. */
import { createTaskHost } from '../infrastructure/src/task-host-composition.ts';
import { createTaskTools, taskToolInventory } from '../agent-runtime/src/task-tools.ts';

export function createTaskRuntime(input) {
  return createTaskHost(input, { createTools: createTaskTools, inventory: taskToolInventory });
}
