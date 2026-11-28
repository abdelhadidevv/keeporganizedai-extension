import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dispatch } from './dispatcher';
import { Fault } from './protocol';
import { notifyBookmarkRefresh } from './refresh';
import { apply, preview } from './plans';
import { permitted } from './writes';

vi.mock('./refresh', () => ({ notifyBookmarkRefresh: vi.fn() }));
vi.mock('./plans', () => ({ preview: vi.fn(), apply: vi.fn() }));
vi.mock('./reads', () => ({ read: vi.fn() }));
vi.mock('./writes', () => ({ write: vi.fn(), permitted: vi.fn() }));
vi.mock('./backup', () => ({ backup: vi.fn() }));

const session = {
  active: () => true,
  writes: true,
  signal: new AbortController().signal,
};
const planId = '907e24f6-cd1b-4d3c-9a58-90e3b6eb2072';

describe('bookmark refresh dispatch', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(permitted).mockImplementation(() => {});
    vi.mocked(notifyBookmarkRefresh).mockResolvedValue({ refreshed: true });
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn().mockResolvedValue({}),
          set: vi.fn().mockResolvedValue(undefined),
        },
      },
    });
  });

  it('refreshes the UI after an organization apply', async () => {
    vi.mocked(apply).mockResolvedValue({ completed: 2 });
    await expect(dispatch('apply_bulk_move', { planId }, session)).resolves.toEqual({ completed: 2 });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(notifyBookmarkRefresh).toHaveBeenCalledTimes(1);
  });

  it('routes grouped delete previews without entering the write queue', async () => {
    vi.mocked(preview).mockResolvedValue({ planId, summary: 'Delete 2 folders.', expires: 0 });
    await expect(dispatch('preview_delete_folders', { ids: ['11', '12'] }, session)).resolves.toMatchObject({ planId });
    expect(preview).toHaveBeenCalledWith('preview_delete_folders', { ids: ['11', '12'] }, session);
    expect(apply).not.toHaveBeenCalled();
  });

  it('refreshes the UI after a grouped delete apply', async () => {
    vi.mocked(apply).mockResolvedValue({ completed: 2 });
    await expect(dispatch('apply_delete_folders', { planId }, session)).resolves.toEqual({ completed: 2 });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(notifyBookmarkRefresh).toHaveBeenCalledTimes(1);
  });

  it('refreshes even when an apply attempt fails after dispatch', async () => {
    vi.mocked(apply).mockRejectedValue(new Fault('CONFLICT', 'Bookmarks or locks changed'));
    await expect(dispatch('apply_bulk_move', { planId }, session)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(notifyBookmarkRefresh).toHaveBeenCalledTimes(1);
  });

  it('supports an explicit refresh request without a backup', async () => {
    await expect(dispatch('refresh_bookmarks', {}, session)).resolves.toEqual({ refreshed: true });
    expect(apply).not.toHaveBeenCalled();
    expect(notifyBookmarkRefresh).toHaveBeenCalledTimes(1);
  });
});
