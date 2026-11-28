/* eslint-disable no-restricted-syntax, no-await-in-loop -- Revalidate each write in order. */
import { backupService } from '@/services/backup';
import { deleteBookmark, deleteFolder } from '@/services/bookmarks';
import type { BookmarkNode, BackupData } from '@/types';
import { Fault, inputs } from './protocol';
import { Tree, digest } from './tree';
import { permitted } from './writes';
import type { Session } from './settings';
import { saveBackupFile } from './backup-file';

export async function backup() {
  const metadata = await backupService.createBackup();
  const snapshot = await backupService.getBackup(metadata.id);
  if (
    !snapshot
    || !(await backupService.getBackupMetadata()).some((x) => x.id === metadata.id)
  ) {
    throw new Fault('INTERNAL_ERROR', 'Required backup could not be verified.');
  }
  try {
    await saveBackupFile(snapshot, metadata.id);
  } catch (error) {
    // A failed disk export must not fill storage or evict a good recovery point.
    await backupService.deleteBackup(metadata.id);
    throw error;
  }
  await backupService.deleteOldBackups(10);
  return metadata;
}
// Restore only a bounded, compatible profile layout. The legacy UI restore ignores
// removeTree errors and identifies permanent folders by hard-coded IDs.
export async function restoreInput(backupId: string, tree: Tree): Promise<BackupData> {
  const data = await backupService.getBackup(backupId);
  if (!data) throw new Fault('NOT_FOUND');
  const roots = data.bookmarkTree;
  if (roots?.length !== 1 || roots[0].id !== '0' || data.version !== '1.0') throw new Fault('INVALID_INPUT');
  if (tree.locks.size) throw new Fault('LOCKED_FOLDER');
  const saved = roots[0].children ?? [];
  const live = tree.folder('0').children ?? [];
  if (saved.length !== live.length || !live.every((n) => saved.some((s) => s.id === n.id))) throw new Fault('CONFLICT', 'Backup roots differ from this profile.');
  let count = 0;
  const visit = (n: BookmarkNode, depth: number) => {
    count += 1;
    if (count > 2000 || depth > 32 || typeof n.title !== 'string' || n.title.length > 8192) throw new Fault('INVALID_INPUT', 'Backup exceeds restore limits.');
    if (
      n.url !== undefined
      && (!inputs.update_bookmark.safeParse({ id: '1', url: n.url }).success || n.children?.length)
    ) throw new Fault('INVALID_INPUT', 'Backup contains unsupported URLs.');
    for (const c of n.children ?? []) visit(c, depth + 1);
  };
  if (tree.nodes.size > 2000) throw new Fault('INVALID_INPUT', 'Profile exceeds restore limits.');
  for (const n of tree.nodes.values()) tree.checkNode(n);
  for (const folder of saved) {
    if (folder.url !== undefined) throw new Fault('INVALID_INPUT');
    visit(folder, 0);
  }
  return data;
}
export async function restore(data: BackupData, initial: Tree, session: Session, backupId: string) {
  let changed = 0;
  async function fresh() {
    const live = await Tree.load();
    permitted(session);
    if (live.locks.size) throw new Fault('LOCKED_FOLDER');
    return live;
  }
  async function add(nodes: BookmarkNode[], parentId: string) {
    for (const n of nodes) {
      (await fresh()).destination(parentId);
      const item = await chrome.bookmarks.create({
        parentId,
        title: n.title,
        ...(n.url === undefined ? {} : { url: n.url }),
      });
      changed += 1;
      if (n.children?.length) await add(n.children, item.id);
    }
  }
  try {
    for (const folder of data.bookmarkTree[0].children ?? []) {
      for (const original of initial.folder(folder.id).children ?? []) {
        const live = await fresh();
        const target = live.source(original.id);
        if ((await digest(target)) !== (await digest(original))) {
          // Sibling removals legitimately shift Chrome's index.
          if ((await digest({ ...target, index: 0 })) !== (await digest({ ...original, index: 0 }))) throw new Fault('CONFLICT');
        }
        permitted(session);
        if (target.url !== undefined) await deleteBookmark(target.id);
        else await deleteFolder(target.id);
        changed += 1;
      }
      await add(folder.children ?? [], folder.id);
    }
  } catch {
    throw new Fault(
      'OUTCOME_UNKNOWN',
      `Restore stopped after ${changed} changes. Inspect bookmarks; pre-restore backup: ${backupId}.`
    );
  }
  return { changed, preRestoreBackupId: backupId };
}
