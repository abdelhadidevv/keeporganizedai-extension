/* eslint-disable no-restricted-syntax, no-await-in-loop -- Count confirmed writes in order. */
import { backupService } from '@/services/backup';
import { deleteBookmark, deleteFolder } from '@/services/bookmarks';
import {
  Fault, inputs, type Method, type MoveGroup
} from './protocol';
import { describeMoves, moveGroups } from './organization';
import { approve } from './approval';
import { Tree, digest } from './tree';
import { backup, restoreInput, restore } from './backup';
import type { Session } from './settings';
import { permitted } from './writes';

interface Plan {
  kind: 'move' | 'folder' | 'folders' | 'item' | 'restore';
  ids: string[];
  groups?: MoveGroup[];
  stamp: string;
  expires: number;
  summary: string;
  backupHash?: string;
}
const PREVIEW_TTL_MS = 30 * 60 * 1000;
// The worker creates a fresh Session for each request; the connection's signal is stable.
const plans = new WeakMap<AbortSignal, Map<string, Plan>>();
async function make(method: Method, p: Record<string, unknown>, t: Tree): Promise<Plan> {
  const base = { stamp: await t.stamp(), expires: Date.now() + PREVIEW_TTL_MS };
  const label = (id: string) => `${JSON.stringify(t.get(id).title)} [${id}]`;
  if (method === 'preview_bulk_move') {
    const input = inputs.preview_bulk_move.parse(p);
    const groups = input.groups ?? [{ ids: input.ids!, parentId: input.parentId! }];
    return {
      ...base,
      kind: 'move',
      ids: [],
      groups,
      summary: describeMoves(groups, t),
    };
  }
  if (method === 'restore_backup') {
    const { backupId } = inputs.restore_backup.parse(p);
    const data = await restoreInput(backupId, t);
    const meta = (await backupService.getBackupMetadata()).find((b) => b.id === backupId);
    if (!meta) throw new Fault('NOT_FOUND');
    return {
      ...base,
      kind: 'restore',
      ids: [backupId],
      backupHash: await digest(data),
      summary: `Replace editable bookmarks across this entire paired profile with backup ${backupId} from ${meta.createdAt} (${meta.bookmarkCount} bookmarks, ${meta.folderCount} folders). Current tree: ${t.nodes.size} nodes including permanent folders. Restored items receive new IDs.`,
    };
  }
  if (method === 'preview_delete_folders') {
    const { ids } = inputs.preview_delete_folders.parse(p);
    const nodes = ids.map((folderId) => {
      const folder = t.source(folderId);
      if (folder.url !== undefined) throw new Fault('INVALID_INPUT', 'Expected a folder.');
      return folder;
    });
    const selected = new Set(ids);
    for (const folderId of ids) {
      for (const ancestor of t.lineage(t.get(folderId))) {
        if (ancestor.id !== folderId && selected.has(ancestor.id)) {
          throw new Fault('INVALID_INPUT', 'Selected folders cannot contain one another.');
        }
      }
    }
    const descendants = nodes.reduce(
      (count, folder) => count + Array.from(t.walk(folder)).length - 1,
      0
    );
    if (descendants > 2000) throw new Fault('INVALID_INPUT', 'Too many items in one delete plan.');
    return {
      ...base,
      kind: 'folders',
      ids,
      summary: `Delete ${ids.length} folders and ${descendants} descendants: ${ids.map(label).join(', ')}.`,
    };
  }
  const { id } = inputs.delete_bookmark.parse(p);
  const n = t.source(id);
  const descendants = Array.from(t.walk(n)).length - 1;
  if (method === 'preview_delete_folder') t.folder(id);
  else if (descendants) throw new Fault('INVALID_INPUT', 'Use preview_delete_folder first.');
  return {
    ...base,
    kind: method === 'preview_delete_folder' ? 'folder' : 'item',
    ids: [id],
    summary: `Delete ${label(id)} and ${descendants} descendants.`,
  };
}
export async function preview(method: Method, p: Record<string, unknown>, session: Session) {
  const plan = await make(method, p, await Tree.load());
  const cache = plans.get(session.signal) ?? new Map<string, Plan>();
  plans.set(session.signal, cache);
  for (const [id, entry] of cache) if (entry.expires <= Date.now()) cache.delete(id);
  if (cache.size >= 16) throw new Fault('CONFLICT', 'Too many open previews.');
  const planId = crypto.randomUUID();
  cache.set(planId, plan);
  return { planId, summary: plan.summary, expires: plan.expires };
}
export async function apply(
  method: Method,
  p: Record<string, unknown>,
  owner: Session,
  session: Session = owner
): Promise<Record<string, unknown>> {
  const tree = await Tree.load();
  let plan: Plan;
  if (
    method === 'apply_bulk_move'
    || method === 'apply_delete_folder'
    || method === 'apply_delete_folders'
  ) {
    const { planId } = inputs.apply_bulk_move.parse(p);
    let expectedKind: Plan['kind'] = method === 'apply_bulk_move' ? 'move' : 'folder';
    if (method === 'apply_delete_folders') expectedKind = 'folders';
    const cache = plans.get(owner.signal);
    const cached = cache?.get(planId);
    cache?.delete(planId);
    if (!cached || cached.kind !== expectedKind) throw new Fault('CONFLICT', 'Preview again.');
    plan = cached;
  } else plan = await make(method, p, tree);
  const verify = async () => {
    const fresh = await Tree.load();
    if (plan.expires <= Date.now()) throw new Fault('CONFLICT', 'Preview expired; preview again.');
    if ((await fresh.stamp()) !== plan.stamp) throw new Fault('CONFLICT', 'Bookmarks or locks changed; preview again.');
    permitted(session);
    return fresh;
  };
  if (plan.kind !== 'move') {
    await verify();
    await approve(plan.summary, await digest(plan), session);
  }
  const initial = await verify();
  const saved = plan.kind === 'restore' ? await restoreInput(plan.ids[0], initial) : undefined;
  if (saved && (await digest(saved)) !== plan.backupHash) throw new Fault('CONFLICT');
  const safety = await backup();
  await verify();
  if (saved) return restore(saved, initial, session, safety.id);
  if (plan.kind === 'move') return moveGroups(plan.groups!, initial, session, safety.id);
  let completed = 0;
  try {
    for (const id of plan.ids) {
      const fresh = await Tree.load();
      const n = fresh.source(id);
      if (plan.kind !== 'item' && n.url !== undefined) throw new Fault('INVALID_INPUT', 'Expected a folder.');
      if ((await digest({ ...n, index: 0 })) !== (await digest({ ...initial.get(id), index: 0 }))) throw new Fault('CONFLICT');
      permitted(session);
      if (plan.kind === 'folder' || plan.kind === 'folders') await deleteFolder(id);
      else await deleteBookmark(id);
      completed += 1;
    }
  } catch {
    throw new Fault(
      'OUTCOME_UNKNOWN',
      `Stopped after ${completed} confirmed changes. Re-read bookmarks; recovery backup: ${safety.id}.`
    );
  }
  return { completed, backupId: safety.id };
}
