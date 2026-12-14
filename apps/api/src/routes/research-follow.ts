import type { Hono } from 'hono';
import {
  ResearchShareRequestSchema,
  ResearchSharePreviewSchema,
  ResearchFollowPreviewSchema,
  ResearchFollowReadSchema,
  ResearchFollowDraftSchema,
  ResearchFollowReportSchema,
  ResearchFollowDraftResultSchema,
} from '../../../../packages/contracts/src/research-follow.ts';
import { readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { ResearchFollowApiPort } from '../ports.ts';
export function registerResearchFollowRoutes(
  app: Hono<ApiEnv>,
  port: ResearchFollowApiPort,
  requestBytes: number,
): void {
  app.post('/api/research-share/preview', async (c) =>
    success(
      c,
      ResearchSharePreviewSchema.parse(
        await port.share(
          await readJson(c, ResearchShareRequestSchema, requestBytes),
          c.get('human'),
        ),
      ),
    ),
  );
  app.post('/api/research-follow/preview', async (c) =>
    success(
      c,
      ResearchFollowReportSchema.parse(
        await port.preview(
          await readJson(c, ResearchFollowPreviewSchema, requestBytes),
          c.get('human'),
        ),
      ),
    ),
  );
  app.post('/api/research-follow/query', async (c) =>
    success(
      c,
      ResearchFollowReportSchema.parse(
        await port.read(await readJson(c, ResearchFollowReadSchema, requestBytes), c.get('human')),
      ),
    ),
  );
  app.post('/api/research-follow/draft', async (c) =>
    success(
      c,
      ResearchFollowDraftResultSchema.parse(
        await port.draft(
          await readJson(c, ResearchFollowDraftSchema, requestBytes),
          c.get('human'),
        ),
      ),
    ),
  );
}
