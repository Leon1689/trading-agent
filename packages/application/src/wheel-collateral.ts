import {
  WheelCollateralBindingSchema,
  WheelCollateralSourceSchema,
  WheelCollateralViewSchema,
} from '../../contracts/src/wheel-collateral.ts';
import type { WheelCollateralView } from '../../contracts/src/wheel-collateral.ts';
import { validateWheelInput } from '../../contracts/src/wheel-analysis.ts';
import { collateralFacts, checkCollateral } from '../../domain/src/wheel-collateral.ts';
import type { CollateralIssue } from '../../domain/src/wheel-collateral.ts';
import type { OrderDependencies, OrderRecord } from '../../domain/src/order-state.ts';
import type {
  WheelOrderResourceLink,
  WheelOrderResources,
} from '../../domain/src/wheel-order-resources.ts';
import { OrderResourceError } from '../../domain/src/order-resources.ts';

type Context = Pick<OrderDependencies, 'collateralSource' | 'hash' | 'now'>;

export function wheelCollateralView(
  context: Context,
  row: OrderRecord,
  orders: readonly OrderRecord[],
  resources: WheelOrderResources,
): WheelCollateralView | null {
  const { accountId, symbol, currency, right } = row.fields;
  const issue = (reason: CollateralIssue): WheelCollateralView => ({
    status: 'REVIEW_REQUIRED',
    reason,
  });
  if (!accountId || !symbol || !currency || !right) return issue('IDENTITY');
  const record = context.collateralSource?.(accountId);
  if (!record) return null;
  if ('issue' in record) return issue(record.issue);
  const result = WheelCollateralSourceSchema.safeParse(record.value);
  if (!result.success) return issue('INCOMPLETE');
  const source = result.data;
  if (source.mode === 'synthetic') {
    if (!record.fixture || source.inputAuthority !== 'SYNTHETIC_FIXTURE') return issue('SYNTHETIC');
  } else if (
    source.source !== 'ibkr' ||
    source.inputAuthority !== 'BROKER_REPORTED' ||
    record.fixture
  ) {
    return issue('IDENTITY');
  }
  const facts = collateralFacts(
    source,
    { accountId, symbol, currency, strategy: right === 'CALL' ? 'CC' : 'CSP', now: context.now() },
    orders,
    resources,
  );
  if (typeof facts === 'string') return issue(facts);
  const view = WheelCollateralViewSchema.safeParse({
    status: 'READY',
    source: source.source,
    binding: {
      id: source.id,
      revision: source.revision,
      asOf: source.asOf,
      mode: source.mode,
      digest: context.hash({
        accountId,
        source: record.value,
        policyRevision: record.policyRevision,
      }),
    },
    ...facts,
  });
  return view.success ? view.data : issue('INCOMPLETE');
}

export function requireWheelCollateral(
  view: WheelCollateralView | null,
  binding: unknown,
  evidence: unknown,
  links: readonly WheelOrderResourceLink[],
): void {
  if (!view && binding === undefined) return;
  if (view?.status === 'REVIEW_REQUIRED') {
    throw new OrderResourceError(
      'WHEEL_SNAPSHOT_INCOMPLETE',
      '当前账户快照不能核实全部占用，请先核对来源。',
    );
  }
  const posted = WheelCollateralBindingSchema.safeParse(binding);
  if (
    !view ||
    !posted.success ||
    posted.data.id !== view.binding.id ||
    posted.data.revision !== view.binding.revision ||
    posted.data.asOf !== view.binding.asOf ||
    posted.data.mode !== view.binding.mode ||
    posted.data.digest !== view.binding.digest
  ) {
    throw new OrderResourceError(
      'WHEEL_SNAPSHOT_CHANGED',
      '未核对当前固定快照或证据已改变，请重新读取。',
    );
  }
  const checked = validateWheelInput(evidence);
  if (
    !checked.success ||
    Date.parse(checked.data.dataQuality?.asOf ?? '') !== Date.parse(view.binding.asOf) ||
    checkCollateral(view, checked.data, links) !== null
  ) {
    throw new OrderResourceError(
      'WHEEL_SNAPSHOT_MISMATCH',
      '人工证据与固定快照中的时点、持仓、订单或现金不符。',
    );
  }
}
