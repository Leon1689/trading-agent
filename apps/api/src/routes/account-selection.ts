import type { Hono } from 'hono';
import { EmptyBodySchema } from '../../../../packages/contracts/src/api.ts';
import { SelectAccountSchema } from '../../../../packages/contracts/src/account-selection.ts';
import { parseQuery, readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { PositionApiPort } from '../ports.ts';

export function registerAccountSelectionRoutes(
  app: Hono<ApiEnv>,
  positions: PositionApiPort,
  requestBytes: number,
): void {
  app.get('/api/session/account-selection', (context) => {
    parseQuery(context, EmptyBodySchema);
    return success(context, context.get('session').accountSelection.read());
  });
  app.post('/api/session/account-selection', async (context) => {
    const input = await readJson(context, SelectAccountSchema, requestBytes);
    const human = context.get('human');
    const value = await context.get('session').accountSelection.select(input, {
      signal: human.signal,
      accounts: (signal) => Promise.resolve(positions.accounts({}, { ...human, signal })),
    });
    return success(context, value);
  });
}
