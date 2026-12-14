import { lstatSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { parseArgs } from 'node:util';
import { assessIbkrConfiguration } from '../packages/application/src/ibkr-preflight.ts';
import { createApplicationConfigLoader } from '../packages/infrastructure/src/application-config-loader.ts';
import { resolveConfig } from '../packages/trading/config.js';

function inspect() {
  const { values } = parseArgs({
    options: {
      home: { type: 'string', multiple: true },
      paper: { type: 'boolean', multiple: true },
    },
  });
  const [home] = values.home ?? [];
  if (!home || !isAbsolute(home) || values.home.length !== 1 || values.paper?.length > 1)
    throw new Error();
  const file = lstatSync(join(home, 'config.json'));
  if (!file.isFile()) throw new Error();
  const config = createApplicationConfigLoader(resolveConfig)(home);
  return assessIbkrConfiguration(config, values.paper ? 'IBKR_PAPER' : 'READ_ONLY');
}

try {
  const result = inspect();
  console.log(JSON.stringify(result, null, 2));
  if (!result.configurationMatches) process.exitCode = 1;
} catch {
  // Parser and filesystem errors can contain private configuration, arguments or paths.
  console.error(
    '请使用 npm run ibkr:check -- --home 绝对目录 [--paper]，并核对该目录中的 config.json 文件和字段。',
  );
  process.exitCode = 2;
}
