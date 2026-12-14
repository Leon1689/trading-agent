import { createLocalPaper } from './local-paper-adapters.ts';
import type { LocalPaperStore } from './local-paper-adapters.ts';
import { createConditionalPaper } from './conditional-paper-adapters.ts';
import { localMoneyCents } from '../../domain/src/local-paper.ts';
import { serviceFailure } from './service-composition-types.ts';
import type { DeploymentConfiguration } from '../../contracts/src/deployment-config.ts';

type PaperApplication = ReturnType<typeof createLocalPaper>;
export interface PaperHostConfig {
  execution: Pick<DeploymentConfiguration['execution'], 'mode'>;
  limits: Pick<DeploymentConfiguration['limits'], 'orderPreviewTtlMs'>;
}
export const moneyCents = (value: string | number): number =>
  localMoneyCents(value, serviceFailure);
/** Keep original own-method binding and config metadata while assembling typed simulation ports. */
export class PaperExecution {
  config: PaperHostConfig;
  enabled: PaperApplication['enabled'];
  replaceDraft: PaperApplication['replaceDraft'];
  createAccount: PaperApplication['createAccount'];
  account: PaperApplication['account'];
  accounts: PaperApplication['accounts'];
  validateOrder: PaperApplication['validateOrder'];
  preview: PaperApplication['preview'];
  orders: PaperApplication['orders'];
  confirm: PaperApplication['confirm'];
  cancel: PaperApplication['cancel'];
  fill: PaperApplication['fill'];
  expireDayOrders: PaperApplication['expireDayOrders'];
  constructor(
    store: LocalPaperStore,
    config: PaperHostConfig,
    now: () => number = () => Date.now(),
  ) {
    this.config = {
      execution: { mode: config.execution.mode },
      limits: { orderPreviewTtlMs: config.limits.orderPreviewTtlMs },
    };
    const application = createLocalPaper({
      store,
      now,
      fail: serviceFailure,
      policy: { mode: config.execution.mode, orderPreviewTtlMs: config.limits.orderPreviewTtlMs },
    });
    this.enabled = application.enabled;
    this.replaceDraft = application.replaceDraft;
    this.createAccount = application.createAccount;
    this.account = application.account;
    this.accounts = application.accounts;
    this.validateOrder = application.validateOrder;
    this.preview = application.preview;
    this.orders = application.orders;
    this.confirm = application.confirm;
    this.cancel = application.cancel;
    this.fill = application.fill;
    this.expireDayOrders = application.expireDayOrders;
  }
}
export function createConditionalHost(
  store: Parameters<typeof createConditionalPaper>[0]['store'],
  paper: Pick<PaperApplication, 'validateOrder' | 'preview'>,
  now: () => number = Date.now,
): ReturnType<typeof createConditionalPaper> {
  return createConditionalPaper({
    store,
    now,
    validateOrder: (input) => paper.validateOrder(input),
    previewOrder: (input) => paper.preview(input),
    fail: serviceFailure,
  });
}
