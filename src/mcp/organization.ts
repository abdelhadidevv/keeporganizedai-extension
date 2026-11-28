/* eslint-disable no-restricted-syntax, no-await-in-loop -- Validate and apply in plan order. */
import { createFolder, moveBookmark } from '@/services/bookmarks';
import { Fault, type MoveGroup } from './protocol';
import { Tree, digest } from './tree';
import type { Session } from './settings';
import { permitted } from './writes';

function checkNewFolder(tree: Tree, group: MoveGroup) {
  const parent = tree.destination(group.parentId);
  if (group.newFolderTitle && parent.children?.some(
    (n) => !n.url && n.title === group.newFolderTitle
  )) throw new Fault('CONFLICT', 'Destination folder already exists; use its ID.');
}

export function describeMoves(groups: MoveGroup[], tree: Tree): string {
  const selected = new Set(groups.flatMap((g) => g.ids));
  const newFolders = new Set<string>();
  const summaries = [];
  for (const group of groups) {
    checkNewFolder(tree, group);
    if (group.newFolderTitle) {
      const key = JSON.stringify([group.parentId, group.newFolderTitle]);
      if (newFolders.has(key)) throw new Fault('CONFLICT', 'Combine groups for the same new folder.');
      newFolders.add(key);
    }
    const parent = tree.folder(group.parentId);
    for (const ancestor of tree.lineage(parent)) {
      if (selected.has(ancestor.id)) throw new Fault('CONFLICT', 'A destination is being moved.');
    }
    for (const id of group.ids) {
      const source = tree.source(id);
      for (const n of tree.lineage(source)) {
        if (n.id !== id && selected.has(n.id)) throw new Fault('CONFLICT', 'Overlapping selections.');
      }
    }
    const target = `${JSON.stringify(parent.title)} [${parent.id}]`;
    const path = group.newFolderTitle ? `${target} / ${JSON.stringify(group.newFolderTitle)} (new)` : target;
    summaries.push(`Move ${group.ids.length} items to ${path}: ${group.ids.join(', ')}`);
  }
  return summaries.join('\n');
}

export async function moveGroups(
  groups: MoveGroup[], initial: Tree, session: Session, backupId: string
) {
  let completed = 0;
  let foldersCreated = 0;
  try {
    for (const group of groups) {
      let destination = group.parentId;
      if (group.newFolderTitle) {
        checkNewFolder(await Tree.load(), group);
        permitted(session);
        destination = (await createFolder(group.newFolderTitle, group.parentId)).id;
        foldersCreated += 1;
      }
      for (const id of group.ids) {
        const live = await Tree.load();
        const source = live.source(id);
        if (await digest({ ...source, index: 0 }) !== await digest({ ...initial.get(id), index: 0 })) {
          throw new Fault('CONFLICT');
        }
        const parent = live.destination(destination, undefined, id);
        if (group.newFolderTitle && parent.parentId !== group.parentId) throw new Fault('CONFLICT');
        permitted(session);
        await moveBookmark(id, destination);
        completed += 1;
      }
    }
  } catch {
    throw new Fault('OUTCOME_UNKNOWN', `Stopped after ${completed} confirmed changes (${foldersCreated} folders created). Re-read bookmarks; recovery backup: ${backupId}.`);
  }
  return { completed, backupId, ...(foldersCreated && { foldersCreated }) };
}
