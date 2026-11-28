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

export async function readMcpSettings(): Promise<Settings | undefined> {
  const stored = await chrome.storage.local.get(SETTINGS);
  const parsed = settingsSchema.safeParse(stored[SETTINGS]);
  return parsed.success ? parsed.data : undefined;
}

export async function setMcpWrites(writes: boolean): Promise<void> {
  const current = await readMcpSettings();
  if (!current) throw Error('Pair this profile first.');
  await chrome.storage.local.set({ [SETTINGS]: { ...current, writes } });
}

export async function disableMcpPairing(): Promise<void> {
  await chrome.storage.local.remove(SETTINGS);
}

export interface Session {
  active: () => boolean;
  writes: boolean;
  signal: AbortSignal;
  requestApproval?: (summary: string, hash: string) => Promise<void>;
}
