import type {
  CompatibilityRoutes,
  IdMethod,
  InputMethod,
  ReadMethod,
} from '../../../domain/src/compatibility.ts';
import { inputId } from './input.ts';
export interface FilesCompatibilityPorts {
  files: {
    import: InputMethod;
    list: ReadMethod;
    get: IdMethod;
    inspectEvents: IdMethod;
    saveReport: InputMethod;
  };
}
export function filesCompatibility(p: FilesCompatibilityPorts): CompatibilityRoutes {
  return Object.freeze({
    'file.import': (input) => p.files.import(input),
    'file.list': () => p.files.list(),
    'file.get': (input) => p.files.get(inputId(input)),
    'file.export': (input) => p.files.get(inputId(input)),
    'file.inspectEvents': (input) => p.files.inspectEvents(inputId(input)),
    'report.save': (input) => p.files.saveReport(input),
  });
}
