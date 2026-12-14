import { createHash } from 'node:crypto';
import { classifyNewsWithDigest } from '../../application/src/research-analysis.ts';
/** Stable legacy SHA256 identities; hashing is injected rather than imported by the domain. */
export const classifyNews = (input: unknown): ReturnType<typeof classifyNewsWithDigest> =>
  classifyNewsWithDigest(input, (value) =>
    createHash('sha256').update(JSON.stringify(value)).digest('hex'),
  );
