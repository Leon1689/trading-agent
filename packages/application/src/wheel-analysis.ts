import { validateWheelInput } from '../../contracts/src/wheel-analysis.ts';
import { analyzeWheelDomain } from '../../domain/src/wheel-analysis.ts';
import { QuantError } from '../../domain/src/quant-errors.ts';

export function analyzeWheel(input: unknown): ReturnType<typeof analyzeWheelDomain> {
  const result = validateWheelInput(input);
  if (!result.success) throw new QuantError(result.message);
  return analyzeWheelDomain(result.data);
}
