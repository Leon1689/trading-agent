import type { ReactNode } from 'react';
import type { TaskResult } from '../../../../../packages/contracts/src/trading-tasks.ts';
import {
  OrderStateSchema,
  OrderRecordSchema,
} from '../../../../../packages/contracts/src/orders.ts';
import { useI18n } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import { document } from '../../shared/models.ts';
import { Status } from '../../shared/ui.tsx';
import { NumberGrid } from '../../shared/valuation.tsx';

type Data = Extract<TaskResult, { task: 'draft_order' }>['data'];
const noMatch = 'NOT_FOUND_NOT_PROOF_OF_FAILURE';

function savedState(draft: Record<string, unknown>): string {
  if (draft.state !== undefined) {
    const typed = OrderStateSchema.safeParse(draft.state);
    return typed.success ? typed.data.kind : 'UNKNOWN';
  }
  if (draft.status === 'DRAFT') return 'NEEDS_INPUT';
  const legacy = OrderRecordSchema.shape.status.safeParse(draft.status);
  return legacy.success ? legacy.data : 'UNKNOWN';
}
function isDraft(data: Data): boolean {
  const draft = document(data?.draft);
  return (
    data?.activity !== 'STATUS' &&
    draft.reconciliation !== noMatch &&
    draft.brokerOrderId == null &&
    draft.receipt == null &&
    ['NEEDS_INPUT', 'READY', 'PREVIEWED'].includes(savedState(draft))
  );
}
export function orderTurnTitle(data: Data, hidden: boolean): MessageKey {
  if (hidden || !data) return '订单记录';
  if (data.activity === 'STATUS') return '已有订单查询';
  if (!data.draft) return '订单记录';
  return isDraft(data) ? '待核对订单草案' : '已有订单记录';
}

function message(draft: boolean, lookup: boolean, stale: boolean, kind: string): MessageKey {
  if (stale) return '本次未查到订单。无法据此判定失败，请在券商核对，避免重复提交。';
  if (draft)
    return kind === 'PREVIEWED'
      ? '草案未提交。请到收件箱核对订单，然后由你点击 Human in the loop。'
      : '草案未提交。请补齐条件并核对预览。';
  if (kind === 'UNKNOWN') return '订单状态未确认。请在券商核对原订单，避免重复提交。';
  return lookup
    ? '查询只核对状态。请以券商回执为准，接收订单不代表已成交。'
    : '这是保存时的状态。请在收件箱核对最新进度。';
}

// Source identifiers and receipt quantities must keep their exact text, including zero.
function exact(value: unknown): string | null {
  return typeof value === 'string' && value.trim()
    ? value
    : typeof value === 'number' && Number.isFinite(value)
      ? String(value)
      : null;
}
export function OrderTurnResult({ data }: { data: NonNullable<Data> }): ReactNode {
  const t = useI18n();
  if (!data.draft) return <p className="notice">{t('本次未取得可核对的订单记录。')}</p>;
  const draft = data.draft;
  const fields = document(draft.fields);
  const receipt = document(draft.receipt);
  const kind = savedState(draft);
  const stale = draft.reconciliation === noMatch;
  const lookup = data.activity === 'STATUS';
  const pending = isDraft(data);
  return (
    <section className="order-turn">
      {draft.synthetic === true && <p className="notice">{t('合成数据环境，未连接券商核验')}</p>}
      <p className="notice">{t(message(pending, lookup, stale, kind))}</p>
      <h4>
        {t(stale ? '上次已知记录' : lookup ? '本次查单记录' : '订单记录')} · <Status value={kind} />
      </h4>
      <NumberGrid
        value={{
          ...fields,
          id: exact(draft.id),
          revision: exact(draft.revision),
          account: exact(fields.accountId ?? data.accountId),
          mode: exact(draft.mode),
          conid: exact(fields.conid),
        }}
        fields={[
          ['id', t('订单记录编号')],
          ['revision', t('原订单版本')],
          ['account', t('账户')],
          ['mode', t('订单环境')],
          ['symbol', t('标的')],
          ['assetClass', t('品种')],
          ['side', t('方向')],
          ['positionEffect', t('开平仓')],
          ['quantity', t('数量')],
          ['type', t('订单类型')],
          ['limitPrice', t('限价')],
          ['currency', t('币种')],
          ['conid', t('合约ID')],
          ['timeInForce', t('有效期')],
          ['session', t('时段')],
        ]}
      />
      {fields.assetClass === 'OPTION' && (
        <NumberGrid
          value={{ ...fields, multiplier: exact(fields.multiplier) }}
          fields={[
            ['expiration', t('到期日')],
            ['right', t('期权方向')],
            ['strike', t('行权价')],
            ['multiplier', t('每张乘数')],
          ]}
        />
      )}
      {pending && kind === 'PREVIEWED' && (
        <NumberGrid
          value={{ expiresAt: exact(draft.expiresAt) }}
          fields={[['expiresAt', t('预览到期')]]}
        />
      )}
      {!pending && (
        <NumberGrid
          value={{
            brokerOrderId: exact(draft.brokerOrderId),
            status: exact(receipt.status),
            filled: exact(receipt.filledQuantity),
            remaining: exact(receipt.remainingQuantity),
            avg: exact(receipt.avgPrice),
          }}
          fields={[
            ['brokerOrderId', t('券商订单编号')],
            ['status', t('回执原始状态')],
            ['filled', t('累计成交量')],
            ['remaining', t('未成交余量')],
            ['avg', t('回执均价')],
          ]}
        />
      )}
    </section>
  );
}
