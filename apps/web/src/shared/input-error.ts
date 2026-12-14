import type { MessageKey } from './messages.ts';
import type { MessageValues } from './i18n.tsx';

/** Only errors created by local form validation carry translatable message keys. */
export class UiInputError extends Error {
  readonly key: MessageKey;
  readonly values: MessageValues;

  constructor(key: MessageKey, values: MessageValues = {}) {
    const copy = { ...values };
    super(
      key.replace(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g, (placeholder, name: string) =>
        Object.hasOwn(copy, name) ? String(copy[name]) : placeholder,
      ),
    );
    this.name = 'UiInputError';
    this.key = key;
    this.values = Object.freeze(copy);
  }
}
