import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBookmarkTree } from '@/services/bookmarks';
import { lockStateService } from '@/services/lockState';
import { REFRESH_BOOKMARKS } from '@/mcp/refresh';
import { useMainScreen } from './useMainScreen';

vi.mock('@/services/bookmarks', () => ({ getBookmarkTree: vi.fn() }));
vi.mock('@/services/lockState', () => ({
  lockStateService: { getLockStates: vi.fn(), getLockedFolders: vi.fn() },
}));

type Listener = (message: { type?: string }) => void;

describe('useMainScreen refresh broadcast', () => {
  let listeners: Listener[];

  beforeEach(() => {
    listeners = [];
    vi.stubGlobal('chrome', {
      runtime: {
        onMessage: {
          addListener: (listener: Listener) => listeners.push(listener),
          removeListener: vi.fn(),
        },
      },
    });
    vi.mocked(getBookmarkTree).mockResolvedValue([]);
    vi.mocked(lockStateService.getLockStates).mockResolvedValue([]);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('reloads bookmarks when the extension broadcasts a refresh', async () => {
    const { result } = renderHook(() => useMainScreen());
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(getBookmarkTree).toHaveBeenCalledTimes(1);

    act(() => {
      listeners.forEach((listener) => listener({ type: 'UNRELATED' }));
    });
    expect(getBookmarkTree).toHaveBeenCalledTimes(1);

    await act(async () => {
      listeners.forEach((listener) => listener({ type: REFRESH_BOOKMARKS }));
    });
    await waitFor(() => expect(getBookmarkTree).toHaveBeenCalledTimes(2));
  });
});
