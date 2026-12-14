import { z } from 'zod';

/** Resolved grants come from the native launcher, never from a model tool. */
export const NativeNetworkTargetSchema = z.strictObject({
  host: z.string().regex(/^[a-zA-Z0-9.-]+$/),
  address: z.ipv4(),
  port: z.number().int().min(1).max(65535),
});
export const NativeNetworkTargetsSchema = z.array(NativeNetworkTargetSchema);
export type NativeNetworkTarget = z.infer<typeof NativeNetworkTargetSchema>;

export interface NativeNetworkProxy {
  readonly port: number;
  /** Contains a short-lived proxy credential; never log or expose in task results. */
  readonly url: string;
  close(): Promise<void>;
}
