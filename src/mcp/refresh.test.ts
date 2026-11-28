import { afterEach, describe, expect, it, vi } from 'vitest';
import { notifyBookmarkRefresh, REFRESH_BOOKMARKS } from './refresh';

describe('bookmark refresh notification', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('tells the side panel to reload', async () => {
    const sendMessage = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('chrome', { runtime: { sendMessage } });
    await expect(notifyBookmarkRefresh()).resolves.toEqual({ refreshed: true });
    expect(sendMessage).toHaveBeenCalledWith({ type: REFRESH_BOOKMARKS });
  });

  it('ignores a closed side panel', async () => {
    const sendMessage = vi.fn().mockRejectedValue(new Error('No receiving end'));
    vi.stubGlobal('chrome', { runtime: { sendMessage } });
    await expect(notifyBookmarkRefresh()).resolves.toEqual({ refreshed: false });
  });
});
