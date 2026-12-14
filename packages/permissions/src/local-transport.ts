import { mkdirSync, lstatSync, readdirSync, rmdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

// Desktop and native Pi can run in separate processes with different application homes.
// Mark the bound port only. No URL, launch token, cookie or account is written here.
export const transportDirectory =
  process.platform === 'darwin' && process.getuid
    ? join('/private/tmp', 'trading-agent-listeners-' + String(process.getuid()))
    : null;
const active = new Set<number>();
function checkedDirectory(): string | null {
  if (!transportDirectory) return null;
  const dir = transportDirectory;
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const s = lstatSync(dir);
  if (
    !s.isDirectory() ||
    s.isSymbolicLink() ||
    s.uid !== process.getuid?.() ||
    (s.mode & 0o077) !== 0
  )
    throw new Error('Cannot establish private listener reservations');
  return dir;
}
export function protectHumanListener(port: number): () => void {
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535 || active.has(port))
    throw new Error('Invalid listener reservation');
  const dir = checkedDirectory();
  const lease = dir ? join(dir, [port, process.pid, randomUUID()].join('-')) : null;
  if (lease) mkdirSync(lease, { mode: 0o700 });
  active.add(port);
  let closed = false;
  return () => {
    if (closed) return;
    if (lease) rmdirSync(lease);
    active.delete(port);
    closed = true;
  };
}
export function localTargetDenied(port: number): boolean {
  if (active.has(port) || [5000, 5001, 4001, 4002, 7496, 7497].includes(port)) return true;
  try {
    const dir = checkedDirectory();
    if (!dir) return false;
    return readdirSync(dir).some((name) => name.startsWith(String(port) + '-'));
  } catch {
    // Missing proof of isolation must never become a network grant.
    return true;
  }
}
export function isLocalAddress(address: string): boolean {
  return address.startsWith('127.') || address === '0.0.0.0';
}
export function brokerHost(host: string): boolean {
  const name = host.toLowerCase().replace(/\.$/, '');
  return [
    'api.interactivebrokers.com',
    'api.ibkr.com',
    'api.webull.com',
    'api.sandbox.webull.com',
    'webapi.moomoo.com',
    'mcp.rockflow.ai',
    'api.alpaca.markets',
    'paper-api.alpaca.markets',
  ].some((domain) => name === domain || name.endsWith('.' + domain));
}
