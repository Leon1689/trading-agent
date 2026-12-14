import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Fixed parser runtime; no caller-selected file, environment or executable. */
export function createPdfParserPlan(): {
  command: string;
  args: string[];
  options: { cwd: string; env: { PATH: string; LANG: string; OPENSSL_CONF: string } };
  profile: string;
} {
  const extension = import.meta.url.endsWith('.ts') ? 'ts' : 'js';
  const worker = fileURLToPath(new URL(`./pdf-text-worker.${extension}`, import.meta.url));
  const contract = fileURLToPath(
    new URL(`../../contracts/src/pdf-document.${extension}`, import.meta.url),
  );
  const executable = realpathSync(process.execPath);
  const packageRoot = dirname(
    dirname(dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs')))),
  );
  const modules = realpathSync(dirname(packageRoot));
  const q = (value: string): string => JSON.stringify(value);
  const read = [
    modules,
    dirname(executable),
    '/System',
    '/usr',
    '/bin',
    '/sbin',
    '/Library/Apple',
    '/private/var/db/dyld',
    '/opt/homebrew/Cellar',
    '/opt/homebrew/opt',
  ];
  const packages = [
    join(dirname(dirname(dirname(dirname(worker)))), 'package.json'),
    join(dirname(dirname(dirname(worker))), 'package.json'),
    join(dirname(dirname(worker)), 'package.json'),
  ];
  const profile = `(version 1)\n(deny default)\n(allow process-exec)\n(allow sysctl-read)\n(allow file-ioctl)\n(allow file-read-metadata)\n(allow file-read* ${read.map((path) => `(subpath ${q(path)})`).join(' ')} ${['/', dirname(worker), worker, contract, ...packages, '/dev/null', '/dev/urandom', '/dev/random'].map((path) => `(literal ${q(path)})`).join(' ')})\n(allow file-write* (literal "/dev/null"))\n(deny network*)`;
  return {
    command: '/usr/bin/sandbox-exec',
    args: [
      '-p',
      profile,
      executable,
      '--max-old-space-size=128',
      '--disallow-code-generation-from-strings',
      worker,
    ],
    options: {
      cwd: dirname(worker),
      env: { PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8', OPENSSL_CONF: '/dev/null' },
    },
    profile,
  };
}
