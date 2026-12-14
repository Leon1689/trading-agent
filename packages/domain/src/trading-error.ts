/** Expected domain/application failure; safe public details must be explicitly supplied. */
export class TradingError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: Record<string, unknown>;
  constructor(code: string, message: string, status = 400, details: Record<string, unknown> = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
export function assertTrading(
  condition: unknown,
  code: string,
  message: string,
  status = 400,
  details: Record<string, unknown> = {},
): asserts condition {
  if (!condition) throw new TradingError(code, message, status, details);
}
