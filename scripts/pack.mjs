import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { packTradingPackage, packLedgerPackage } from './package-trading.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const destination = resolve(root, 'dist');
mkdirSync(destination, { recursive: true });

for (const name of ['preset']) {
  execFileSync('pnpm', ['pack', '--pack-destination', destination], {
    cwd: resolve(root, 'packages', name),
    stdio: 'inherit',
  });
}

const ledger = packLedgerPackage({ root, destination });
console.log(`Packed ${ledger.filename}; the ledger includes its compiled runtime.`);

const result = packTradingPackage({ root, destination });
console.log(
  `Packed ${result.filename}; the trading package includes its compiled monitor runtime.`,
);
