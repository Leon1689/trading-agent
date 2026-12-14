/** One request inside the parent kernel sandbox; no application service or credential store. */
import { runComputerWorker } from '../agent-runtime/src/computer-worker.ts';
await runComputerWorker(process.stdin, (reply) => process.stdout.write(reply));
