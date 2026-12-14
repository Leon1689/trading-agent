import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createPdfParserPlan } from './pdf-parser-plan.ts';
import {
  PdfParseRequestSchema,
  PdfWorkerReplySchema,
  PDF_MAX_TEXT_BYTES,
  decodePdfBytes,
} from '../../contracts/src/pdf-document.ts';
import type { PdfExtraction } from '../../contracts/src/pdf-document.ts';

function failure(code: string): Error {
  return Object.assign(new Error(code), { code });
}
let active = 0;
/** Separate read-only parser process; no application files, network, shell, auth or child processes. */
export async function readPdfText(input: unknown, signal?: AbortSignal): Promise<PdfExtraction> {
  signal?.throwIfAborted();
  const request = PdfParseRequestSchema.parse(input);
  if (!decodePdfBytes(request.dataBase64)) throw failure('PDF_INVALID');
  if (process.platform !== 'darwin' || !existsSync('/usr/bin/sandbox-exec'))
    throw failure('PDF_SANDBOX_UNAVAILABLE');
  if (active >= 2) throw failure('PDF_BUSY');
  active++;
  try {
    const plan = createPdfParserPlan();
    return await new Promise<PdfExtraction>((resolve, reject) => {
      let output: Buffer[] = [];
      let size = 0;
      let problem: Error | undefined;
      const child = spawn(plan.command, plan.args, {
        ...plan.options,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      const stop = (error: Error): void => {
        problem ??= error;
        child.kill('SIGKILL');
      };
      const abort = (): void => stop(failure('PDF_CANCELLED'));
      signal?.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(() => stop(failure('PDF_TIMEOUT')), 15000);
      child.on('error', (error) => {
        problem ??= error;
      });
      child.stdin.on('error', () => {});
      child.stdout.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > PDF_MAX_TEXT_BYTES * 6 + 65536) {
          output = [];
          stop(failure('PDF_TEXT_TOO_LARGE'));
        } else if (!problem) output.push(chunk);
      });
      child.stderr.resume();
      child.once('close', (code) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        if (problem) {
          reject(problem);
          return;
        }
        if (code !== 0) {
          reject(failure('PDF_PARSER_FAILED'));
          return;
        }
        try {
          const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(output));
          const reply = PdfWorkerReplySchema.parse(JSON.parse(text));
          if (!reply.ok) {
            reject(failure(reply.code));
            return;
          }
          resolve(reply.result);
        } catch {
          reject(failure('PDF_PARSER_FAILED'));
        }
      });
      if (signal?.aborted) abort();
      else child.stdin.end(JSON.stringify(request));
    });
  } finally {
    active--;
  }
}
