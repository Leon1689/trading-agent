export class PiRunError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryable = false;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = 'PiRuntimeError';
    this.code = code;
    this.status = status;
  }
}
