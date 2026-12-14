/** Legacy entry supplies official SDK/schema and source paths to typed application composition. */
import { fileURLToPath } from 'node:url';
import { createStandaloneApplication } from '../api/src/standalone-runtime.ts';
import { TradingService } from '../../packages/trading/service.js';
import { resolveConfig } from '../../packages/trading/config.js';
import { createPiSessionRunner } from '../../packages/trading/pi-session-runtime.js';
import { computerPolicy } from '../../packages/trading/computer-tools.js';
export { FRAMEWORK } from '../../packages/contracts/src/standalone-runtime.ts';

export const { createStandaloneRuntime, loadApplicationConfig } = createStandaloneApplication({
  sourceRoot: fileURLToPath(new URL('../../', import.meta.url)),
  resolveConfig,
  computerPolicy,
  createRunner: createPiSessionRunner,
  createService: (input) => new TradingService(input),
});
