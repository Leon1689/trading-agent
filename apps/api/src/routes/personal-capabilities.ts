import { z } from 'zod';
import type { Hono } from 'hono';
import type { ApiEnv } from '../http.ts';
import { parseQuery, success } from '../http.ts';
import type { PersonalCapabilitiesApiPort } from '../ports.ts';
import { PersonalCapabilitiesSchema } from '../../../../packages/contracts/src/personal-capabilities.ts';

export function registerPersonalCapabilitiesRoutes(
  app: Hono<ApiEnv>,
  port: PersonalCapabilitiesApiPort,
): void {
  app.get('/api/capabilities/personal', async (context) => {
    parseQuery(context, z.strictObject({}));
    const report = await port.read(context.get('human'));
    return success(context, PersonalCapabilitiesSchema.parse(report));
  });
}
