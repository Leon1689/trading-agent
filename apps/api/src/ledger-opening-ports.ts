import type { OptionsLedger } from '../../../packages/application/src/options-ledger.ts';
import {
  createLedgerOpeningService,
  LedgerOpeningError,
} from '../../../packages/application/src/ledger-opening.ts';
import { ApiFailure } from './http.ts';
import type { LedgerOpeningApiPort } from './ports.ts';
/** HTTP translates only the editor's safe application errors; no domain or broker dependency. */
export function bindOpeningCoveragePorts(
  ledger: Pick<OptionsLedger, 'previewOpeningCoverage' | 'saveOpeningCoverage'>,
): LedgerOpeningApiPort {
  const service = createLedgerOpeningService(ledger);
  function call<T>(work: () => T): T {
    try {
      return work();
    } catch (error) {
      if (error instanceof LedgerOpeningError)
        throw new ApiFailure(error.code, error.message, error.status);
      throw error;
    }
  }
  return {
    preview: (input, context) => call(() => service.preview(input, context.signal)),
    save: (input, context) => call(() => service.save(input, context.signal)),
  };
}
