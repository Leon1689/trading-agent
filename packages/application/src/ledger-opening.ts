import type { OptionsLedger } from './options-ledger.ts';
import { LedgerError } from '../../domain/src/options-ledger.ts';
import {
  OpeningCoveragePreviewSchema,
  OpeningCoverageResultSchema,
} from '../../contracts/src/ledger-opening-editor.ts';
/** Safe errors for the narrow human ledger editor, excluding stored notes or source references. */
export class LedgerOpeningError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
export function createLedgerOpeningService(
  ledger: Pick<OptionsLedger, 'previewOpeningCoverage' | 'saveOpeningCoverage'>,
): LedgerOpeningService {
  function call<T>(work: () => T): T {
    try {
      return work();
    } catch (error) {
      if (error instanceof LedgerError) {
        if (error.status === 409)
          throw new LedgerOpeningError(
            'LEDGER_OPENING_CONFLICT',
            '账本版本或预览内容已变化，请刷新并重新核对。',
            409,
          );
        if (error.status === 404)
          throw new LedgerOpeningError(
            'LEDGER_POSITION_NOT_FOUND',
            '该标的没有可编辑的账本持仓。',
            404,
          );
        throw new LedgerOpeningError(
          'LEDGER_OPENING_BLOCKED',
          '请核对截止日期、来源和已记录现金流；范围不能晚于持仓日期、与交易重叠或缩短已有范围。',
          400,
        );
      }
      throw error;
    }
  }
  return {
    preview: (input: unknown, signal?: AbortSignal) =>
      call(() => OpeningCoveragePreviewSchema.parse(ledger.previewOpeningCoverage(input, signal))),
    save: (input: unknown, signal?: AbortSignal) =>
      call(() => OpeningCoverageResultSchema.parse(ledger.saveOpeningCoverage(input, signal))),
  };
}

export interface LedgerOpeningService {
  preview(
    input: unknown,
    signal?: AbortSignal,
  ): ReturnType<typeof OpeningCoveragePreviewSchema.parse>;
  save(input: unknown, signal?: AbortSignal): ReturnType<typeof OpeningCoverageResultSchema.parse>;
}
