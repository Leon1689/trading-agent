import { UiInputError } from '../../shared/input-error.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode, FormEvent } from 'react';
import type { OrderFields, OrderFieldName } from '../../../../../packages/contracts/src/orders.ts';
import {
  OrderFieldNameSchema,
  OrderEditPreviewSchema,
} from '../../../../../packages/contracts/src/orders.ts';
import { OrderSchema } from '../../shared/models.ts';
import type { Order } from '../../shared/models.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { OrderEditFields } from './OrderEditFields.tsx';
import { OrderFieldDiff } from './OrderFieldDiff.tsx';
import { parseOrderEdit } from './order-edit.ts';

interface EditProposal {
  fields: OrderFields;
  clear: OrderFieldName[];
  after: OrderFields;
}
export function proposeOrderEdit(form: FormData, before: OrderFields): Omit<EditProposal, 'after'> {
  const fields = parseOrderEdit(form);
  const clear = OrderFieldNameSchema.options.filter(
    (key) => before[key] !== undefined && fields[key] === undefined,
  );
  return { fields, clear };
}
export function OrderDraftEditor({
  order,
  client,
  onSaved,
  onDirtyChange,
  disabled = false,
}: {
  order: Order;
  client: ApiClient;
  onSaved: () => Promise<void>;
  onDirtyChange: (dirty: boolean) => void;
  disabled?: boolean;
}): ReactNode {
  const t = useI18n();
  const [proposal, setProposal] = useState<EditProposal | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function preview(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (disabled || request.current) return;
    onDirtyChange(true);
    const form = new FormData(event.currentTarget);
    const controller = new AbortController();
    request.current = controller;
    setProposal(null);
    setError(null);
    setBusy(true);
    try {
      const input = proposeOrderEdit(form, order.fields);
      const result = await client.write(
        `/api/order-drafts/${encodeURIComponent(order.id)}/edit-preview`,
        { revision: order.revision, ...input },
        OrderEditPreviewSchema,
        'POST',
        controller.signal,
      );
      if (result.id !== order.id || result.revision !== order.revision)
        throw new UiInputError('差异预览与当前订单版本不符，请刷新核对。');
      if (!controller.signal.aborted) setProposal({ ...input, after: result.after });
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      if (request.current === controller) request.current = null;
    }
  }
  async function save(): Promise<void> {
    if (disabled || !proposal || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      await client.write(
        `/api/order-drafts/${encodeURIComponent(order.id)}`,
        { revision: order.revision, fields: proposal.fields, clear: proposal.clear },
        OrderSchema,
        'PATCH',
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setProposal(null);
        await onSaved();
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      if (request.current === controller) request.current = null;
    }
  }
  return (
    <form
      onSubmit={(event) => {
        void preview(event);
      }}
      onInput={() => {
        setProposal(null);
        onDirtyChange(true);
      }}
      onReset={() => {
        setProposal(null);
        setError(null);
        onDirtyChange(false);
      }}
    >
      <fieldset disabled={busy || disabled}>
        <legend>{t('修改版本 {revision} 的未提交草案', { revision: order.revision })}</legend>
        <OrderEditFields fields={order.fields} />
        <p className="fine-print">
          {t(
            '清空字段会明确删除；改变证券身份后不沿用旧合约ID和乘数。先核对差异，保存后重新获取券商预览。这里不会提交订单。',
          )}
        </p>
        <button type="submit">{t('预览修改差异')}</button>
        <button type="reset">{t('取消未保存修改')}</button>
      </fieldset>
      <ErrorNotice error={error} />
      {proposal && (
        <section aria-label={t('待保存的草案差异')}>
          <h4>{t('版本 {revision} → 待保存修改', { revision: order.revision })}</h4>
          <OrderFieldDiff before={order.fields} after={proposal.after} />
          <p>{t('保存会废止原预览与审批。此处仅保存草案；下单仍需单独点击 Human in the loop。')}</p>
          <button
            type="button"
            disabled={busy || disabled}
            onClick={() => {
              void save();
            }}
          >
            {t('保存修改并重新核对')}
          </button>
        </section>
      )}
    </form>
  );
}
