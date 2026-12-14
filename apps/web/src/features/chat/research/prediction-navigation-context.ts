import { createContext, useContext } from 'react';
import type { TaskResult } from '../../../../../../packages/contracts/src/trading-tasks.ts';
import type { ApiClient } from '../../../shared/api.ts';
import type { PredictionReference } from './prediction-context.ts';

export interface Navigation {
  allowed: boolean;
  busy: boolean;
  reference: PredictionReference | null;
  result: TaskResult | null;
  error: unknown;
  open: (reference: PredictionReference) => void;
  close: () => void;
  compose: (reference: PredictionReference, question: string) => void;
  client: ApiClient;
  scopes: string[];
}
export const PredictionNavigation = createContext<Navigation | null>(null);
export const usePredictionNavigation = (): Navigation | null => useContext(PredictionNavigation);
