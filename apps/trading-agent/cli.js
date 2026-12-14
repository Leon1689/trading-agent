#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { createCli } from '../api/src/cli.ts';
import { migrateLegacy } from './migrate.js';
import { createStandaloneRuntime } from './runtime.js';
import { launchNative } from '../../packages/trading/pi-native-launcher.js';
import { startTradingServer } from '../api/server.js';
import { startServer as startLegacyServer } from './server.js';
import { errorBody } from '../../packages/trading/errors.js';

const run = createCli({
  templatePath: fileURLToPath(new URL('../../config.example.json', import.meta.url)),
  createRuntime: createStandaloneRuntime,
  startServer: startTradingServer,
  startLegacyServer,
  launchNative,
  migrate: migrateLegacy,
  output: (text) => console.log(text),
  report: (error) => console.error(JSON.stringify(errorBody(error))),
  setExitCode: (code) => {
    process.exitCode = code;
  },
  onStop: (stop) => {
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    return () => {
      process.removeListener('SIGINT', stop);
      process.removeListener('SIGTERM', stop);
    };
  },
});
try {
  process.exitCode = await run({
    argv: process.argv.slice(2),
    homeEnv: process.env.PI_TRADER_HOME,
  });
} catch (error) {
  console.error(JSON.stringify(errorBody(error)));
  process.exitCode = 1;
}
