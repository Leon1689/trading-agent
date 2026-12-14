import type { RequestCorrelation } from './run-diagnostics.ts';
/** Untrusted legacy transport DTOs. Feature services validate their own domain contracts. */
export type CompatibilityInput = Record<string, unknown>;
export interface CompatibilityContext {
  actor: 'human' | 'model';
  allowedScopes: string[];
  traceId: string;
  taskId?: string;
  signal?: AbortSignal;
  chatId?: string;
  sourceMessage?: string;
}
export type CompatibilityHandler = (
  input: CompatibilityInput,
  context: CompatibilityContext,
) => unknown;
export type CompatibilityRoutes = Readonly<Record<string, CompatibilityHandler>>;
export type InputMethod = (input: CompatibilityInput) => unknown;
export type ContextMethod = (input: CompatibilityInput, context: CompatibilityContext) => unknown;
export type SignalMethod = (input: CompatibilityInput, signal?: AbortSignal) => unknown;
export type IdMethod = (id: string) => unknown;
export type IdSignalMethod = (id: string, signal?: AbortSignal) => unknown;
export type ReadMethod = () => unknown;
export interface CompatibilityDescriptor {
  operation: string;
  kind: 'read' | 'write' | 'compute' | 'human';
  scope: string;
  requiredScopes?: string[];
  model: boolean;
  inputSchema: Record<string, unknown>;
}
export interface CompatibilityBoundaryPorts {
  run?(correlation: RequestCorrelation, work: () => Promise<unknown>): Promise<unknown>;
  catalog: unknown;
  groups: readonly CompatibilityRoutes[];
  validate(input: CompatibilityInput, schema: Record<string, unknown>): void;
  audit(event: Record<string, unknown>): void;
  hash(value: unknown): string;
  id(): string;
  isClosing(): boolean;
}
