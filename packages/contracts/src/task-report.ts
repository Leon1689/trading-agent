import { z } from 'zod';
export const TaskReportFormatSchema = z.enum(['JSON', 'CSV', 'MARKDOWN']);
export type TaskReportFormat = z.infer<typeof TaskReportFormatSchema>;
export interface TaskReportArtifact {
  name: string;
  mimeType: string;
  content: string;
  format: TaskReportFormat;
}
