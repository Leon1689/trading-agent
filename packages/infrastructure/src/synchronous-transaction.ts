/** Internal repository invariant, not a sandbox for arbitrary callback code. */
export function requireSynchronousCallback(work: () => unknown, failure: () => Error): void {
  if (
    ['AsyncFunction', 'GeneratorFunction', 'AsyncGeneratorFunction'].includes(work.constructor.name)
  )
    throw failure();
}

/** Check protocol shape, including foreign-realm promises, without invoking then. */
export function requireSynchronousResult(result: unknown, failure: () => Error): void {
  if (
    result !== null &&
    (typeof result === 'object' || typeof result === 'function') &&
    'then' in result &&
    result.then
  )
    throw failure();
}
