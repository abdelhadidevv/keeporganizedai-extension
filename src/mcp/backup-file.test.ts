import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BackupData } from '@/types';
import { saveBackupFile } from './backup-file';

const data = {} as BackupData;

afterEach(() => { vi.unstubAllGlobals(); });

describe('saveBackupFile', () => {
  it('accepts a small download that finished before the first state check', async () => {
    const download = vi.fn().mockResolvedValue(7);
    const search = vi.fn(async () => [{
      id: 7,
      state: 'complete',
      exists: true,
      filename: `/downloads/${download.mock.calls[0][0].filename}`,
    }]);
    vi.stubGlobal('chrome', { downloads: { download, search } });

    await expect(saveBackupFile(data, 'backup_1')).resolves.toBeUndefined();
    expect(search).toHaveBeenCalledWith({ id: 7 });
  });

  it('rejects an interrupted download before any bookmark moves', async () => {
    const download = vi.fn().mockResolvedValue(8);
    const search = vi.fn().mockResolvedValue([{ id: 8, state: 'interrupted', exists: false, filename: '' }]);
    vi.stubGlobal('chrome', { downloads: { download, search } });

    await expect(saveBackupFile(data, 'backup_2')).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
    });
  });
});
