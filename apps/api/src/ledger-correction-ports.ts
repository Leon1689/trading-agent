import { createLedgerCorrectionsService } from '../../../packages/application/src/ledger-corrections.ts';
import type { OptionsLedger } from '../../../packages/application/src/options-ledger.ts';
import type { LedgerCorrectionsApiPort, HumanRequestContext } from './ports.ts';
import { ApiFailure } from './http.ts';

export function bindLedgerCorrectionPorts(
  ledger: Pick<
    OptionsLedger,
    | 'correctionContext'
    | 'previewCorrection'
    | 'saveCorrection'
    | 'correctionReversalContext'
    | 'previewCorrectionReversal'
    | 'saveCorrectionReversal'
  >,
): LedgerCorrectionsApiPort {
  const service = createLedgerCorrectionsService(ledger);
  function check(input: { allowedScopes: readonly string[] }, context: HumanRequestContext): void {
    context.signal.throwIfAborted();
    if (!input.allowedScopes.includes('ledger'))
      throw new ApiFailure('SCOPE_DENIED', '需要单独授权读取和核对个人账本。', 403);
  }
  return {
    reversalContext(input, context) {
      check(input, context);
      return service.reversalContext(input.input, context.signal);
    },
    reversalPreview(input, context) {
      check(input, context);
      return service.reversalPreview(input.input, context.signal);
    },
    reversalSave(input, context) {
      check(input, context);
      return service.reversalSave(input.input, context.signal);
    },
    context(input, context) {
      check(input, context);
      return service.context(input.input, context.signal);
    },
    preview(input, context) {
      check(input, context);
      return service.preview(input.input, context.signal);
    },
    save(input, context) {
      check(input, context);
      return service.save(input.input, context.signal);
    },
  };
}
