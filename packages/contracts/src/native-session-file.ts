import { parseWireJson } from './wire-json.ts';
import { z } from 'zod';
import { parseProviderJson } from './read-transport.ts';
import { NativeScopeHistorySchema } from './pi-runner-config.ts';
import { PiRunError } from './pi-runtime-error.ts';
export const NativeChatIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);
const header = z.looseObject({
  type: z.literal('session'),
  version: z.literal(3),
  id: z.string().min(1),
});
const entry = z.looseObject({
  type: z.string().min(1),
  id: z.string().min(1),
  parentId: z.string().nullable(),
});
/** Validate the native envelope without projecting, normalizing or rewriting its bytes. SDK owns entry semantics. */
export function validateNativeSessionText(content: string): string | null {
  if (content === '') return null;
  try {
    const rows: unknown[] = content
      .trimEnd()
      .split('\n')
      .map((line) => {
        const value = parseProviderJson(parseWireJson(line));
        if (value === null) throw new Error('Invalid JSON record');
        return value;
      });
    const first = header.parse(rows[0]);
    const ids = new Set<string>();
    for (const raw of rows.slice(1)) {
      const record = entry.parse(raw);
      if (ids.has(record.id) || (record.parentId !== null && !ids.has(record.parentId)))
        throw new Error('Invalid native ancestry');
      if (record.type === 'custom' && record.customType === 'trading.scope.v1')
        NativeScopeHistorySchema.parse(record.data ?? {});
      ids.add(record.id);
    }
    return first.id;
  } catch {
    throw new PiRunError(
      'SESSION_CORRUPT',
      'Native session is damaged or unsupported; preserve it and restore a verified copy',
      409,
    );
  }
}
