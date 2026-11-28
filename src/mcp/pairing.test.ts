import { afterEach, describe, expect, it, vi } from 'vitest';
import { pairProfile } from './pairing';
import { SETTINGS } from './settings';

function helper(reply: unknown, prior?: unknown) {
  const sendNativeMessage = vi.fn().mockResolvedValue(reply);
  const set = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('chrome', {
    runtime: { sendNativeMessage },
    storage: { local: { get: async () => ({ [SETTINGS]: prior }), set } },
  });
  return { set, sendNativeMessage };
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
});
