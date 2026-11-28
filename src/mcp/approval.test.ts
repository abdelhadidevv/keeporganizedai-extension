import { describe, expect, it, vi } from 'vitest';
import { approve } from './approval';
import type { Session } from './settings';

const session = (requestApproval?: Session['requestApproval']): Session => ({
  active: () => true,
  writes: true,
  signal: new AbortController().signal,
  requestApproval,
});

describe('approval', () => {
  it('delegates the decision to the paired CLI bridge', async () => {
    const requestApproval = vi.fn().mockResolvedValue(undefined);
    await approve('Delete one bookmark.', 'a'.repeat(64), session(requestApproval));
    expect(requestApproval).toHaveBeenCalledWith('Delete one bookmark.', 'a'.repeat(64));
  });
  it('requires an active session with a bridge', async () => {
    await expect(approve('Delete one bookmark.', 'a'.repeat(64), session())).rejects.toMatchObject({
      code: 'APPROVAL_REQUIRED',
    });
  });
});
