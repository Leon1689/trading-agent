import type { Hono } from 'hono';
import { conditionalIdSchema } from '../../../../packages/contracts/src/conditional-paper.ts';
import {
  ConditionalWorkspaceReadSchema,
  ConditionalWorkspaceCreateSchema,
  ConditionalWorkspaceCancelSchema,
  ConditionalWorkspaceEvaluateSchema,
  ConditionalWorkspaceRecordSchema,
  ConditionalWorkspacePageSchema,
  ConditionalWorkspaceResultSchema,
} from '../../../../packages/contracts/src/conditional-workspace.ts';
import { parseInput, parseResponse, readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { ConditionalWorkspaceApiPort } from '../ports.ts';
export function registerConditionalWorkspaceRoutes(
  app: Hono<ApiEnv>,
  port: ConditionalWorkspaceApiPort,
  requestBytes: number,
): void {
  app.post('/api/local-conditions/query', async (c) =>
    success(
      c,
      parseResponse(
        ConditionalWorkspacePageSchema,
        await port.read(
          await readJson(c, ConditionalWorkspaceReadSchema, requestBytes),
          c.get('human'),
        ),
      ),
    ),
  );
  app.post('/api/human/local-conditions', async (c) =>
    success(
      c,
      parseResponse(
        ConditionalWorkspaceRecordSchema,
        await port.create(
          await readJson(c, ConditionalWorkspaceCreateSchema, requestBytes),
          c.get('human'),
        ),
      ),
      201,
    ),
  );
  app.post('/api/human/local-conditions/:id/cancel', async (c) =>
    success(
      c,
      parseResponse(
        ConditionalWorkspaceRecordSchema,
        await port.cancel(
          parseInput(conditionalIdSchema, c.req.param('id')),
          await readJson(c, ConditionalWorkspaceCancelSchema, requestBytes),
          c.get('human'),
        ),
      ),
    ),
  );
  app.post('/api/human/local-conditions/:id/evaluate', async (c) =>
    success(
      c,
      parseResponse(
        ConditionalWorkspaceResultSchema,
        await port.evaluate(
          parseInput(conditionalIdSchema, c.req.param('id')),
          await readJson(c, ConditionalWorkspaceEvaluateSchema, requestBytes),
          c.get('human'),
        ),
      ),
    ),
  );
}
