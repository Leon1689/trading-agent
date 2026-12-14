import type { Hono } from 'hono';
import { z } from 'zod';
import {
  ResearchMemoryAccessSchema,
  ResearchMemoryBookSchema,
  ResearchMemorySaveSchema,
  ResearchMemoryRemoveSchema,
} from '../../../../packages/contracts/src/research-memory.ts';
import { readJson, success, parseInput } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { ResearchMemoryApiPort } from '../ports.ts';
export function registerResearchMemoryRoutes(
  app: Hono<ApiEnv>,
  port: ResearchMemoryApiPort,
  bytes: number,
): void {
  app.post('/api/research-memory/read', async (c) =>
    success(
      c,
      ResearchMemoryBookSchema.parse(
        await port.read(await readJson(c, ResearchMemoryAccessSchema, bytes), c.get('human')),
      ),
    ),
  );
  app.post('/api/research-memory/entries', async (c) =>
    success(
      c,
      ResearchMemoryBookSchema.parse(
        await port.save(await readJson(c, ResearchMemorySaveSchema, bytes), c.get('human')),
      ),
    ),
  );
  app.patch('/api/research-memory/entries/:id', async (c) => {
    const id = parseInput(z.uuid(), c.req.param('id'));
    return success(
      c,
      ResearchMemoryBookSchema.parse(
        await port.save(
          { ...(await readJson(c, ResearchMemorySaveSchema, bytes)), id },
          c.get('human'),
        ),
      ),
    );
  });
  app.post('/api/research-memory/entries/:id/remove', async (c) => {
    const id = parseInput(z.uuid(), c.req.param('id'));
    return success(
      c,
      ResearchMemoryBookSchema.parse(
        await port.remove(
          { ...(await readJson(c, ResearchMemoryRemoveSchema, bytes)), id },
          c.get('human'),
        ),
      ),
    );
  });
}
