import { z } from 'zod';
import { hex, portSchema } from './protocol';
import { SETTINGS } from './settings';

const response = z.strictObject({
  v: z.literal(1), type: z.literal('paired'), port: portSchema, secret: hex,
});

/** Called only by a user action in an extension page. The worker authenticates independently. */
export async function pairProfile(): Promise<void> {
  const reply: unknown = await chrome.runtime.sendNativeMessage(
    'com.keeporganizedai.pairing',
    { v: 1, type: 'pair' }
  );
  // Chrome may report a native-messaging failure on lastError instead of rejecting.
  const lastError = (chrome.runtime as { lastError?: { message?: string } }).lastError;
  if (lastError?.message) throw new Error(lastError.message);
  const parsed = response.safeParse(reply);
  if (!parsed.success) throw new Error('Invalid pairing response.');
  const { port, secret } = parsed.data;
  await chrome.storage.local.set({
    [SETTINGS]: {
      port, secret, enabled: true, writes: false
    }
  });
}
