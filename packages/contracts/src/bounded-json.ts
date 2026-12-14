import { z } from 'zod';
export type ProviderJson =
  null | boolean | number | string | ProviderJson[] | { [key: string]: ProviderJson };
const json: z.ZodType<ProviderJson> = z.json();
export function parseProviderJson(value: unknown): ProviderJson | null {
  // JSON.parse can produce very deep trees or Infinity from numeric exponents. Bound before recursive zod parsing.
  const pending: Array<{ value: unknown; depth: number }> = [{ value, depth: 0 }];
  let count = 0;
  while (pending.length) {
    const item = pending.pop();
    if (!item || ++count > 500_000 || item.depth > 128) return null;
    if (item.value && typeof item.value === 'object') {
      for (const child of Object.values(item.value))
        pending.push({ value: child, depth: item.depth + 1 });
    }
  }
  const result = json.safeParse(value);
  return result.success ? result.data : null;
}
