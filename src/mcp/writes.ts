import { createFolder, moveBookmark } from '@/services/bookmarks';
import { Fault, inputs, type Method } from './protocol';
import type { Session } from './settings';
import { Tree } from './tree';

export function permitted(session: Session): void {
  if (!session.active()) throw new Fault('NOT_CONNECTED');
  if (!session.writes) throw new Fault('PERMISSION_DENIED');
}
export async function write(
  method: Method,
  p: Record<string, unknown>,
  session: Session,
  saveBackup: () => Promise<{ id: string }>
): Promise<Record<string, unknown>> {
  const tree = await Tree.load();
  permitted(session);
  async function beforeChange() {
    const stamp = await tree.stamp();
    const snapshot = await saveBackup();
    if (await (await Tree.load()).stamp() !== stamp) throw new Fault('CONFLICT', 'Bookmarks changed during backup.');
    permitted(session);
    return snapshot.id;
  }
  switch (method) {
    case 'create_bookmark':
    case 'create_folder': {
      const data = method === 'create_bookmark'
        ? inputs.create_bookmark.parse(p)
        : inputs.create_folder.parse(p);
      tree.destination(data.parentId, data.index);
      const backupId = await beforeChange();
      const n = method === 'create_folder' && data.index === undefined
        ? await createFolder(data.title, data.parentId)
        : await chrome.bookmarks.create(data);
      return { id: n.id, backupId };
    }
    case 'update_bookmark': {
      const { id, ...changes } = inputs.update_bookmark.parse(p);
      const n = tree.source(id);
      if (changes.url && !n.url) throw new Fault('INVALID_INPUT', 'A folder cannot have a URL.');
      const backupId = await beforeChange();
      await chrome.bookmarks.update(id, changes);
      return { id, backupId };
    }
    case 'move_bookmark': {
      const { id, parentId, index } = inputs.move_bookmark.parse(p);
      tree.source(id);
      tree.destination(parentId, index, id);
      const backupId = await beforeChange();
      await moveBookmark(id, parentId, index);
      return { id, backupId };
    }
    default:
      throw new Fault('INVALID_INPUT');
  }
}
