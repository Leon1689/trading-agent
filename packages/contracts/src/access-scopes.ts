import { z } from 'zod';

// The vocabulary is shared. Each caller still has its own defaults and authority checks.
export const AccessScopeSchema = z.enum([
  'market',
  'compute',
  'predict',
  'portfolio',
  'files',
  'ledger',
  'broker',
  'localRead',
  'localWrite',
  'shell',
  'resources',
  'trade',
  'researchWrite',
]);
export const AccessScopesSchema = z.array(AccessScopeSchema).max(AccessScopeSchema.options.length);
