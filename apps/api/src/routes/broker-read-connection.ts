import type { Hono } from 'hono';
import {
  BrokerReadAccessSchema,
  BrokerReadChangeSchema,
  BrokerReadStatusSchema,
} from '../../../../packages/contracts/src/broker-read-connection.ts';
import type { BrokerReadApiPort } from '../ports.ts';
import { readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
export function registerBrokerReadConnectionRoutes(
  app: Hono<ApiEnv>,
  port: BrokerReadApiPort,
  requestBytes: number,
): void {
  app.post('/api/human/broker-read/status', async (context) =>
    success(
      context,
      BrokerReadStatusSchema.parse(
        await port.read(
          await readJson(context, BrokerReadAccessSchema, requestBytes),
          context.get('human'),
        ),
      ),
    ),
  );
  app.post('/api/human/broker-read/connect', async (context) =>
    success(
      context,
      BrokerReadStatusSchema.parse(
        await port.connect(
          await readJson(context, BrokerReadChangeSchema, requestBytes),
          context.get('human'),
        ),
      ),
    ),
  );
  app.post('/api/human/broker-read/disconnect', async (context) =>
    success(
      context,
      BrokerReadStatusSchema.parse(
        await port.disconnect(
          await readJson(context, BrokerReadChangeSchema, requestBytes),
          context.get('human'),
        ),
      ),
    ),
  );
}
