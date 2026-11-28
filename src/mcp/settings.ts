import { z } from 'zod';
import { hex, portSchema } from './protocol';

export const SETTINGS = 'localMcpSettings';
export const STATUS = 'localMcpStatus';
export const settingsSchema = z.strictObject({
  enabled: z.boolean(),
  secret: hex,
  port: portSchema,
  writes: z.boolean(),
  // Accepted for compatibility with existing paired profiles.
  automaticMoves: z.boolean().optional(),
});
export type Settings = z.infer<typeof settingsSchema>;
export interface Session {
  active: () => boolean;
  writes: boolean;
  signal: AbortSignal;
  requestApproval?: (summary: string, hash: string) => Promise<void>;
}
