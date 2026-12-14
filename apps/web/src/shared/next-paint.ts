/** Schedule presentation once; hidden tabs also have a timer because animation frames pause. */
export type PaintScheduler = (paint: () => void) => () => void;

export const nextPaint: PaintScheduler = (paint) => {
  let active = true;
  let frame: number | undefined;
  const timer = setTimeout(run, 100);
  if (typeof globalThis.requestAnimationFrame === 'function') {
    frame = globalThis.requestAnimationFrame(run);
  }
  function cancel(): void {
    active = false;
    clearTimeout(timer);
    if (frame !== undefined && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(frame);
    }
  }
  function run(): void {
    if (!active) return;
    cancel();
    paint();
  }
  return cancel;
};
