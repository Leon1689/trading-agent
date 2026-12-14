/** Compatibility exports while the surrounding JavaScript application migrates to TypeScript. */
export { OrderMonitor } from '../application/src/order-monitor.ts';
export { terminalReceipt } from '../domain/src/order-monitor.ts';
export {
  createOrderMonitor,
  receiptFingerprint,
} from '../infrastructure/src/order-monitor-adapters.ts';
