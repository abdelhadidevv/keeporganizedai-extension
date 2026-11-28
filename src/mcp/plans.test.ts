import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteFolder, moveBookmark } from '@/services/bookmarks';
import { Tree } from './tree';
import { preview, apply } from './plans';
import { approve } from './approval';
import { backup } from './backup';
import { settingsSchema } from './settings';

vi.mock('./approval', () => ({ approve: vi.fn() }));
vi.mock('./backup', () => ({ backup: vi.fn() }));
vi.mock('@/services/bookmarks', () => ({ deleteFolder: vi.fn(), moveBookmark: vi.fn() }));

describe('bulk move approval boundary', () => {
  // A writable profile saved before the automatic-moves preference was introduced.
  const saved = settingsSchema.parse({
    enabled: true, port: 43127, secret: 'a'.repeat(64), writes: true, automaticMoves: false,
  });
  const session = { ...saved, active: () => true, signal: new AbortController().signal };
  const make = () => preview('preview_bulk_move', { ids: ['11', '12'], parentId: '2' }, session);
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(Tree, 'load').mockResolvedValue(
      new Tree(
        [
          {
            id: '0',
            title: '',
            children: [
              {
                id: '1',
                title: 'Bar',
                parentId: '0',
                children: [
                  {
                    id: '11', title: 'a', parentId: '1', children: [
                      { id: '111', title: 'nested', parentId: '11' },
                    ],
                  },
                  { id: '12', title: 'b', parentId: '1', children: [] },
                ],
              },
              { id: '2', title: 'Other', parentId: '0', children: [] },
            ],
          },
        ],
        new Map()
      )
    );
    vi.mocked(backup).mockResolvedValue({
      id: 'backup_1',
      createdAt: 'today',
      bookmarkCount: 2,
      folderCount: 2,
      version: '1.0',
    });
  });
  it('aborts before writing when the required backup fails', async () => {
    vi.mocked(backup).mockRejectedValue(Error('quota'));
    const { planId } = await make();
    await expect(apply('apply_bulk_move', { planId }, session)).rejects.toThrow('quota');
    expect(moveBookmark).not.toHaveBeenCalled();
  });
  it('backs up and applies a move plan without review by default', async () => {
    const { planId } = await make();
    await expect(apply('apply_bulk_move', { planId }, session)).resolves.toEqual({
      completed: 2, backupId: 'backup_1',
    });
    expect(approve).not.toHaveBeenCalled();
    expect(backup).toHaveBeenCalledTimes(1);
    expect(moveBookmark).toHaveBeenCalledTimes(2);
  });
  it('backs up once and deletes a grouped set of folders', async () => {
    const { planId } = await preview('preview_delete_folders', { ids: ['11', '12'] }, session);
    await expect(apply('apply_delete_folders', { planId }, session)).resolves.toEqual({
      completed: 2, backupId: 'backup_1',
    });
    expect(approve).toHaveBeenCalledTimes(1);
    expect(backup).toHaveBeenCalledTimes(1);
    expect(deleteFolder).toHaveBeenCalledTimes(2);
    await expect(apply('apply_delete_folders', { planId }, session)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(backup).toHaveBeenCalledTimes(1);
  });
  it('rejects overlapping folder selections before making a plan', async () => {
    await expect(
      preview('preview_delete_folders', { ids: ['11', '111'] }, session)
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(backup).not.toHaveBeenCalled();
    expect(deleteFolder).not.toHaveBeenCalled();
  });
  it('reports a partial grouped deletion with the recovery backup', async () => {
    vi.mocked(deleteFolder)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(Error('external change'));
    const { planId } = await preview('preview_delete_folders', { ids: ['11', '12'] }, session);
    await expect(apply('apply_delete_folders', { planId }, session)).rejects.toMatchObject({
      code: 'OUTCOME_UNKNOWN',
      message: expect.stringMatching(/1 confirmed changes.*backup_1/),
    });
  });
  it('revalidates after approval and rejects changes and replay', async () => {
    const review = { ...session, automaticMoves: false };
    const { planId } = await preview('preview_delete_folder', { id: '11' }, review);
    vi.mocked(approve).mockImplementationOnce(async () => {
      (await Tree.load()).locks.set('2', 'hard');
    });
    await expect(apply('apply_delete_folder', { planId }, review)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(approve).toHaveBeenCalledTimes(1);
    await expect(apply('apply_delete_folder', { planId }, review)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(moveBookmark).not.toHaveBeenCalled();
  });
  it('reports a partial result with the recovery backup', async () => {
    vi.mocked(moveBookmark)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(Error('external change'));
    const { planId } = await make();
    await expect(apply('apply_bulk_move', { planId }, session)).rejects.toMatchObject({
      code: 'OUTCOME_UNKNOWN',
      message: expect.stringMatching(/1 confirmed changes.*backup_1/),
    });
  });
  it('allows four minutes for reviewing an unchanged move preview', async () => {
    const { planId } = await make();
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 240000);
    try {
      await expect(apply('apply_bulk_move', { planId }, session)).resolves.toMatchObject({
        completed: 2,
      });
    } finally {
      now.mockRestore();
    }
  });
  it('rejects actual bookmark changes before backup or moves', async () => {
    const { planId } = await make();
    (await Tree.load()).get('11').title = 'changed';
    await expect(apply('apply_bulk_move', { planId }, session)).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Bookmarks or locks changed; preview again.',
    });
    expect(backup).not.toHaveBeenCalled();
    expect(moveBookmark).not.toHaveBeenCalled();
  });
  it('reports expiry separately from changed bookmarks before writing', async () => {
    const { planId } = await make();
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1800001);
    try {
      await expect(apply('apply_bulk_move', { planId }, session)).rejects.toMatchObject({
        code: 'CONFLICT',
        message: 'Preview expired; preview again.',
      });
      expect(approve).not.toHaveBeenCalled();
      expect(backup).not.toHaveBeenCalled();
      expect(moveBookmark).not.toHaveBeenCalled();
    } finally {
      now.mockRestore();
    }
  });
});
