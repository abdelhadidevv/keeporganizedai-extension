import { afterEach, describe, expect, it, vi } from 'vitest';
import { pairProfile } from './pairing';
import { disableMcpPairing, readMcpSettings, setMcpWrites, SETTINGS } from './settings';

function helper(reply: unknown, prior?: unknown, lastError?: string) {
  const sendNativeMessage = vi.fn().mockResolvedValue(reply);
  const set = vi.fn().mockResolvedValue(undefined);
  const remove = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('chrome', {
    runtime: { sendNativeMessage, lastError: lastError ? { message: lastError } : undefined },
    storage: { local: { get: async () => ({ [SETTINGS]: prior }), set, remove } },
  });
  return { set, remove, sendNativeMessage };
}

describe('native pairing', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('stores a valid local credential with writes off', async () => {
    const secret = 'a'.repeat(64);
    const { set, sendNativeMessage } = helper({ v: 1, type: 'paired', port: 43127, secret });
    expect(sendNativeMessage).not.toHaveBeenCalled();
    await pairProfile();
    expect(sendNativeMessage).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith({
      [SETTINGS]: { enabled: true, writes: false, port: 43127, secret },
    });
  });

  it('resets write access when pairing from an older profile', async () => {
    const secret = 'a'.repeat(64);
    const prior = { port: 43127, secret, enabled: true, writes: true, automaticMoves: false };
    const { set } = helper({ v: 1, type: 'paired', port: 43127, secret }, prior);
    await pairProfile();
    expect(set).toHaveBeenCalledWith({
      [SETTINGS]: { port: 43127, secret, enabled: true, writes: false },
    });
  });

  it('rejects an invalid helper response without changing settings', async () => {
    const { set } = helper({ v: 1, type: 'paired', port: 80, secret: 'invalid' });
    await expect(pairProfile()).rejects.toThrow('Invalid pairing response.');
    expect(set).not.toHaveBeenCalled();
  });

  it('surfaces Chrome native-messaging errors from lastError', async () => {
    const { set } = helper(undefined, undefined, 'Native host has exited.');
    await expect(pairProfile()).rejects.toThrow('Native host has exited.');
    expect(set).not.toHaveBeenCalled();
  });

  it('reads only a valid paired profile', async () => {
    const secret = 'a'.repeat(64);
    helper(undefined, { port: 43127, secret, enabled: true, writes: false });
    expect(await readMcpSettings()).toEqual({
      port: 43127, secret, enabled: true, writes: false,
    });
  });

  it('toggles writes without discarding the credential', async () => {
    const secret = 'a'.repeat(64);
    const { set } = helper(undefined, {
      port: 43127, secret, enabled: true, writes: false, automaticMoves: false,
    });
    await setMcpWrites(true);
    expect(set).toHaveBeenCalledWith({
      [SETTINGS]: {
        port: 43127, secret, enabled: true, writes: true, automaticMoves: false,
      },
    });
  });

  it('refuses to toggle writes before pairing', async () => {
    helper(undefined);
    await expect(setMcpWrites(true)).rejects.toThrow('Pair this profile first.');
  });

  it('revokes pairing by removing local settings', async () => {
    const { remove } = helper(undefined, {
      port: 43127, secret: 'a'.repeat(64), enabled: true, writes: true,
    });
    await disableMcpPairing();
    expect(remove).toHaveBeenCalledWith(SETTINGS);
  });
});
