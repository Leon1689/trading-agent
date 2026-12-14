import { z } from 'zod';

export const StandaloneHomeSchema = z
  .string()
  .min(1)
  .max(4096)
  .refine((value) => !value.includes('\0'));

export const FRAMEWORK = Object.freeze({
  framework: 'pi-coding-agent',
  version: '1.6.0',
  applicationVersion: '3.5.0',
  standalone: true,
  sessionFormat: 'PI_JSONL_TREE',
  harnessRequired: false,
});
