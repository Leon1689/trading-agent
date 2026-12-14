/** Public provider errors never include an upstream body, credential, account or request URL. */
export class ProviderError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.status = status;
  }
}
