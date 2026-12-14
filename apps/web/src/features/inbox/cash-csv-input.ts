import {
  CashMovementCsvError,
  parseCashMovementCsv,
} from '../../../../../packages/contracts/src/cash-movement-csv.ts';
import type { CashMovementCsvErrorCode } from '../../../../../packages/contracts/src/cash-movement-csv.ts';
import type { MessageKey } from '../../shared/messages.ts';
import { UiInputError } from '../../shared/input-error.ts';
const errors: Record<CashMovementCsvErrorCode, MessageKey> = {
  SIZE: 'CSV为空或超出2 MiB文本限制。',
  COLUMNS: '现金CSV必须为7列。',
  ROWS: '现金CSV最多2000条现金流。',
  QUOTE_POSITION: 'CSV引号位置无效。',
  QUOTE_DELIMITER: 'CSV引号闭合后只能出现分隔符。',
  UNCLOSED_QUOTE: 'CSV引号未闭合。',
  HEADER: 'CSV表头必须为 eventId,accountId,currency,at,netAmount,kind,sourceRef。',
  ROW_COLUMNS: 'CSV第{row}行不是7列。',
  ROW_VALUES: 'CSV第{row}行的身份、金额、时区或类别无效。',
};

export function readCashMovementCsv(bytes: ArrayBuffer): ReturnType<typeof parseCashMovementCsv> {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new UiInputError('CSV必须使用有效的UTF-8编码。');
  }
  try {
    return parseCashMovementCsv(text);
  } catch (error) {
    if (error instanceof CashMovementCsvError)
      throw new UiInputError(errors[error.code], error.row === undefined ? {} : { row: error.row });
    throw error;
  }
}
