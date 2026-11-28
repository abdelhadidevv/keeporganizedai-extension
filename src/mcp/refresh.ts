export const REFRESH_BOOKMARKS = 'REFRESH_BOOKMARKS';

export async function notifyBookmarkRefresh(): Promise<{ refreshed: boolean }> {
  try {
    await chrome.runtime.sendMessage({ type: REFRESH_BOOKMARKS });
    return { refreshed: true };
  } catch {
    // The side panel may be closed. It reloads on open, so no receiver is harmless.
    return { refreshed: false };
  }
}
