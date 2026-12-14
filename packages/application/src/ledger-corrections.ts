import {
  LedgerCorrectionReversalContextSchema,
  LedgerCorrectionReversalPreviewSchema,
  LedgerCorrectionReversalResultSchema,
} from '../../contracts/src/ledger-correction-reversal.ts';
import type { OptionsLedger } from './options-ledger.ts';
import { LedgerError } from '../../domain/src/options-ledger.ts';
import {
  LedgerCorrectionContextSchema,
  LedgerCorrectionPreviewSchema,
  LedgerCorrectionResultSchema,
} from '../../contracts/src/ledger-correction.ts';

export interface LedgerCorrectionsPort {
  reversalContext(
    input: unknown,
    signal?: AbortSignal,
  ): ReturnType<typeof LedgerCorrectionReversalContextSchema.parse>;
  reversalPreview(
    input: unknown,
    signal?: AbortSignal,
  ): ReturnType<typeof LedgerCorrectionReversalPreviewSchema.parse>;
  reversalSave(
    input: unknown,
    signal?: AbortSignal,
  ): ReturnType<typeof LedgerCorrectionReversalResultSchema.parse>;
  context(
    input: unknown,
    signal?: AbortSignal,
  ): ReturnType<typeof LedgerCorrectionContextSchema.parse>;
  preview(
    input: unknown,
    signal?: AbortSignal,
  ): ReturnType<typeof LedgerCorrectionPreviewSchema.parse>;
  save(input: unknown, signal?: AbortSignal): ReturnType<typeof LedgerCorrectionResultSchema.parse>;
}
export class LedgerCorrectionError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(status: number) {
    super('账本更正未完成，请刷新原版本并核对金额、日期、期初范围及交割记录。');
    this.status = status;
    this.code = status === 409 ? 'LEDGER_CORRECTION_CONFLICT' : 'LEDGER_CORRECTION_BLOCKED';
  }
}
/** Human transport only; this port is never supplied to model tools or background jobs. */
export function createLedgerCorrectionsService(
  ledger: Pick<
    OptionsLedger,
    | 'correctionContext'
    | 'previewCorrection'
    | 'saveCorrection'
    | 'correctionReversalContext'
    | 'previewCorrectionReversal'
    | 'saveCorrectionReversal'
  >,
): LedgerCorrectionsPort {
  function call<T>(work: () => T): T {
    try {
      return work();
    } catch (error) {
      if (error instanceof LedgerError) throw new LedgerCorrectionError(error.status);
      throw error;
    }
  }
  return {
    reversalContext: (input, signal) =>
      call(() =>
        LedgerCorrectionReversalContextSchema.parse(
          ledger.correctionReversalContext(input, signal),
        ),
      ),
    reversalPreview: (input, signal) =>
      call(() =>
        LedgerCorrectionReversalPreviewSchema.parse(
          ledger.previewCorrectionReversal(input, signal),
        ),
      ),
    reversalSave: (input, signal) =>
      call(() =>
        LedgerCorrectionReversalResultSchema.parse(ledger.saveCorrectionReversal(input, signal)),
      ),
    context: (input, signal) =>
      call(() => LedgerCorrectionContextSchema.parse(ledger.correctionContext(input, signal))),
    preview: (input, signal) =>
      call(() => LedgerCorrectionPreviewSchema.parse(ledger.previewCorrection(input, signal))),
    save: (input, signal) =>
      call(() => LedgerCorrectionResultSchema.parse(ledger.saveCorrection(input, signal))),
  };
}
