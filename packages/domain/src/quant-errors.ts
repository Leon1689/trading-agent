export class QuantError extends Error {
  readonly code: string;
  readonly status = 400;
  constructor(message: string, code = 'INVALID_INPUT') {
    super(message);
    this.name = 'QuantError';
    this.code = code;
  }
}
export function quantFail(message: string, code = 'INVALID_INPUT'): never {
  throw new QuantError(message, code);
}
