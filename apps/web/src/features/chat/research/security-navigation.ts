import { createContext, type Dispatch, type SetStateAction } from 'react';
import type { ApiClient } from '../../../shared/api.ts';
export type SecuritySelection = {
  owner: string;
  kind?: 'filings';
  symbol: string;
  binding: string;
  attachment: string | null;
};
export interface SecurityNavigationState {
  client: ApiClient;
  costSelection?: { accountId: string; selectionRevision: number };
  chatId?: string | undefined;
  binding: string;
  allowed: boolean;
  disabled: boolean;
  selection: SecuritySelection | null;
  select: Dispatch<SetStateAction<SecuritySelection | null>>;
}
export const SecurityNavigation = createContext<SecurityNavigationState | null>(null);
