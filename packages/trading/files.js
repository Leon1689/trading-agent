/** Compatibility functions share the typed parser/application implementation. */
import {
  parseCsv as parseCsvDomain,
  inspectEvents as inspectEventsDomain,
} from '../domain/src/files.ts';
import { createFileService as createTypedFileService } from '../infrastructure/src/file-adapters.ts';
import { TradingError } from './errors.js';

const fail = (code, message, status, details) => new TradingError(code, message, status, details);
export const parseCsv = (text) => parseCsvDomain(text, fail);
export const inspectEvents = (rows) => inspectEventsDomain(rows, fail);
export const createFileService = (store, limits) => createTypedFileService({ store, limits, fail });
export const importFile = (store, input, limits) => createFileService(store, limits).import(input);
