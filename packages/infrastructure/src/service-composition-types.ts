import type { ReadProviderOperation } from '../../contracts/src/provider-operations.ts';
import { TradingError } from '../../domain/src/trading-error.ts';

/** Read capabilities selected by the host; no execution or confirmation port. */
export interface ServiceReadPort {
  request(
    operation: ReadProviderOperation,
    input: unknown,
    options: { signal?: AbortSignal; traceId?: string; taskId?: string },
  ): Promise<unknown>;
  readAccountIds?(): readonly string[];
}
export const serviceFailure = (
  code: string,
  message: string,
  status?: number,
  details?: Record<string, unknown>,
): TradingError => new TradingError(code, message, status, details);
