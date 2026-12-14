import {
  ActivityInputSchema,
  AccountActivitySchema,
} from '../../../../packages/contracts/src/account-activity.ts';
import { bindOrderScope } from './order-context.ts';
import { ApiFailure } from '../http.ts';
import {
  HoldingsReportReadSchema,
  HoldingsReportSchema,
} from '../../../../packages/contracts/src/holdings-report.ts';
import { StatementComparisonRequestSchema } from '../../../../packages/contracts/src/statement-comparison.ts';
import { NotificationFeedSchema } from '../../../../packages/contracts/src/notification-delivery.ts';
import { HoldingsContributionRequestSchema } from '../../../../packages/contracts/src/holdings-contribution.ts';
import type { Hono } from 'hono';
import {
  AccountQuerySchema,
  PageQuerySchema,
  PositionBriefQuerySchema,
  ResourceIdSchema,
  RevisionBodySchema,
  SettingsSchema,
} from '../../../../packages/contracts/src/api.ts';
import { parseInput, parseQuery, readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { InboxApiPort, PositionApiPort, SettingsApiPort } from '../ports.ts';

export function registerPositionRoutes(
  app: Hono<ApiEnv>,
  positions: PositionApiPort,
  requestBytes: number,
): void {
  app.post('/api/positions/activity', async (context) => {
    const input = await readJson(context, ActivityInputSchema, requestBytes);
    const selection = context.get('session').accountSelection;
    const binding = selection.binding();
    const check = (): void => {
      selection.requireCurrent(binding.selection, input.accountId);
      if (!binding.selection.accountId || binding.selection.revision !== input.selectionRevision)
        throw new ApiFailure('ACCOUNT_SELECTION_CHANGED', 'Select the account again.', 409);
    };
    check();
    const human = context.get('human');
    const scoped = { ...human, signal: AbortSignal.any([human.signal, binding.signal]) };
    const result = AccountActivitySchema.parse(await positions.activity(input, scoped));
    check();
    scoped.signal.throwIfAborted();
    if (
      result.accountId !== input.accountId ||
      result.selectionRevision !== input.selectionRevision ||
      (input.snapshotId
        ? result.snapshotId !== input.snapshotId || result.readKind !== 'FIXED_SNAPSHOT'
        : result.readKind !== 'NEW_SNAPSHOT')
    )
      throw new ApiFailure(
        'ACCOUNT_MISMATCH',
        'Account activity does not match this selection.',
        502,
      );
    return success(context, result);
  });
  app.post('/api/positions/statement-comparison', async (context) => {
    const input = await readJson(context, StatementComparisonRequestSchema, requestBytes);
    return success(context, await positions.compareStatements(input, context.get('human')));
  });
  app.post('/api/positions/reports/:id/contributions', async (context) => {
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, HoldingsContributionRequestSchema, requestBytes);
    const selection = context.get('session').accountSelection;
    const binding = selection.binding();
    selection.requireCurrent(binding.selection, input.accountId);
    const human = context.get('human');
    const scoped = { ...human, signal: AbortSignal.any([human.signal, binding.signal]) };
    const report = await positions.importContribution(id, input, scoped);
    scoped.signal.throwIfAborted();
    selection.requireCurrent(binding.selection, input.accountId);
    return success(context, HoldingsReportSchema.parse(report));
  });
  app.post('/api/positions/reports/:id/read', async (context) => {
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, HoldingsReportReadSchema, requestBytes);
    return success(
      context,
      HoldingsReportSchema.parse(await positions.report(id, input, context.get('human'))),
    );
  });
  app.get('/api/accounts', async (context) =>
    success(
      context,
      await positions.accounts(parseQuery(context, AccountQuerySchema), context.get('human')),
    ),
  );
  app.get('/api/positions/brief', async (context) =>
    success(
      context,
      await positions.brief(parseQuery(context, PositionBriefQuerySchema), context.get('human')),
    ),
  );
}

export function registerInboxRoutes(
  app: Hono<ApiEnv>,
  inbox: InboxApiPort,
  requestBytes: number,
): void {
  if (inbox.notifications) {
    const read = inbox.notifications;
    app.get('/api/inbox/notifications', async (context) =>
      success(
        context,
        NotificationFeedSchema.parse(
          await read(parseQuery(context, PageQuerySchema), context.get('human')),
        ),
      ),
    );
  }
  app.get('/api/inbox', async (context) => {
    const bound = bindOrderScope(context);
    return success(
      context,
      bound.inbox(await inbox.list(parseQuery(context, PageQuerySchema), bound.human)),
    );
  });
  app.post('/api/inbox/:id/read', async (context) => {
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, RevisionBodySchema, requestBytes);
    return success(context, await inbox.read(id, input.revision, context.get('human')));
  });
}

export function registerSettingsRoutes(
  app: Hono<ApiEnv>,
  settings: SettingsApiPort,
  requestBytes: number,
): void {
  app.get('/api/settings', async (context) =>
    success(context, await settings.get(context.get('human'))),
  );
  app.patch('/api/settings', async (context) =>
    success(
      context,
      await settings.update(
        await readJson(context, SettingsSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
}
