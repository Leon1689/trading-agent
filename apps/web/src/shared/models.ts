import type { Translate } from './i18n.tsx';
export {
  ChatSchema,
  ChatsSchema,
  OrderSchema,
  InboxSchema,
  AccountsSchema,
  DisplaySettingsSchema,
  BootstrapSchema,
} from '../../../../packages/contracts/src/workbench-views.ts';
export type { Chat, Order } from '../../../../packages/contracts/src/workbench-views.ts';

export function document(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}
export function documents(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(document) : [];
}
export function display(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value))
    return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 6 }).format(value);
  if (typeof value === 'boolean') return value ? '已确认' : '未确认';
  return '未提供';
}

export function localizedDisplay(value: unknown, t: Translate): string {
  if (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)))
    return display(value);
  if (typeof value === 'boolean') return t(value ? '已确认' : '未确认');
  return t('未提供');
}
