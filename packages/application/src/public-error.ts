import { TradingError, assertTrading } from '../../domain/src/trading-error.ts';
import { ProviderError } from '../../domain/src/provider-error.ts';
import { QuantError } from '../../domain/src/quant-errors.ts';
import { PiRunError } from '../../contracts/src/pi-runtime-error.ts';
export { TradingError };
export const requireThat = assertTrading;
export interface PublicErrorBody {
  code: string;
  message: string;
  details: Record<string, unknown>;
}
/** A mutable name or code on an upstream exception does not make its message public. */
export function isPublicServiceError(
  error: unknown,
): error is TradingError | ProviderError | QuantError | PiRunError {
  return (
    (error instanceof TradingError ||
      error instanceof ProviderError ||
      error instanceof QuantError ||
      error instanceof PiRunError) &&
    /^[A-Z][A-Z0-9_]{0,63}$/.test(error.code) &&
    Number.isInteger(error.status) &&
    error.status >= 400 &&
    error.status <= 599
  );
}

/** Only deliberate public failures keep their messages. Provider transport details stay private. */
export function errorBody(error: unknown): PublicErrorBody {
  if (isPublicServiceError(error))
    return {
      code: error.code,
      message: error.message,
      details: error instanceof TradingError ? error.details : {},
    };
  if (error !== null && typeof error === 'object' && 'name' in error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError')
      return {
        code: 'CANCELLED',
        message: '操作已取消或超时；请检查结果状态后重试。',
        details: {},
      };
  }
  return {
    code: 'OPERATION_FAILED',
    message: '操作未完成，请检查输入、服务配置及诊断记录。',
    details: {},
  };
}
