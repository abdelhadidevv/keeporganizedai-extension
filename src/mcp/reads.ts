/* eslint-disable no-restricted-syntax -- Enforce export and byte limits while iterating. */
import { backupService } from '@/services/backup';
import {
  Fault, MAX_BYTES, inputs, type Method
} from './protocol';
import { Tree } from './tree';
import type { Session } from './settings';

interface Cursor {
  query: string;
  stamp: string;
  offset: number;
  expires: number;
}
// The worker creates a fresh Session for each request; the connection's signal is stable.
const pages = new WeakMap<AbortSignal, Map<string, Cursor>>();
const escaped = (s: string) => s.replace(
  /[&<>"']/g,
  (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]!
);
export async function read(
  method: Method,
  p: Record<string, unknown>,
  session: Session
): Promise<Record<string, unknown>> {
  if (method === 'list_backups') {
    const { limit = 50 } = inputs.list_backups.parse(p);
    return { items: (await backupService.getBackupMetadata()).slice(0, limit) };
  }
  const tree = await Tree.load();
  const root = tree.get(typeof p.rootId === 'string' ? p.rootId : '0');
  let items: unknown[];
  switch (method) {
    case 'get_bookmark':
      return Tree.row(tree.get(inputs.get_bookmark.parse(p).id));
    case 'search_bookmarks': {
      const q = inputs.search_bookmarks.parse(p).query.toLowerCase();
      items = [...tree.nodes.values()]
        .filter((n) => `${n.title}\n${n.url ?? ''}`.toLowerCase().includes(q))
        .map((n) => ({
          ...Tree.row(n),
          path: Array.from(tree.lineage(n), (a) => a.title)
            .reverse()
            .slice(1, -1),
        }));
      break;
    }
    case 'get_bookmark_tree':
      items = Array.from(tree.walk(root, inputs.get_bookmark_tree.parse(p).depth ?? 3), Tree.row);
      break;
    case 'list_folder':
      items = (tree.folder(inputs.list_folder.parse(p).folderId).children ?? []).map(Tree.row);
      break;
    case 'get_locked_folders':
      items = Array.from(tree.locks, ([folderId, lockType]) => ({ folderId, lockType }));
      break;
    case 'find_duplicates': {
      const counts = new Map<string, number>();
      for (const n of tree.walk(root)) if (n.url) counts.set(n.url, (counts.get(n.url) ?? 0) + 1);
      items = Array.from(tree.walk(root))
        .filter((n) => n.url && counts.get(n.url)! > 1)
        .map(Tree.row);
      break;
    }
    case 'export_bookmarks': {
      const rows = [];
      for (const n of tree.walk(root)) {
        if (rows.length >= 200) throw new Fault('INVALID_INPUT', 'Export a smaller subtree (maximum 200 nodes).');
        rows.push(Tree.row(n));
      }
      const { format } = inputs.export_bookmarks.parse(p);
      const html = (n: typeof root): string => {
        if (!n.url) return `<DT><H3>${escaped(n.title)}</H3>\n<DL><p>\n${(n.children ?? []).map(html).join('\n')}\n</DL><p>`;
        if (!/^https?:\/\//i.test(n.url)) return `<DT>${escaped(n.title)}`;
        return `<DT><A HREF="${escaped(n.url)}">${escaped(n.title)}</A>`;
      };
      const content = format === 'json'
        ? JSON.stringify(rows)
        : `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META CHARSET="utf-8">\n<TITLE>Bookmarks</TITLE>\n<DL><p>\n${html(root)}\n</DL><p>`;
      return { format, content };
    }
    default:
      throw new Fault('INVALID_INPUT');
  }
  const { cursor, ...queryParams } = p;
  const query = JSON.stringify([method, queryParams]);
  const stamp = await tree.stamp();
  const cache = pages.get(session.signal) ?? new Map<string, Cursor>();
  pages.set(session.signal, cache);
  for (const [k, c] of cache) if (c.expires <= Date.now()) cache.delete(k);
  let offset = 0;
  if (typeof cursor === 'string') {
    const c = cache.get(cursor);
    if (!c || c.query !== query || c.stamp !== stamp) throw new Fault('CONFLICT', 'Page expired or bookmarks changed. Start a fresh read.');
    offset = c.offset;
  }
  const result = [];
  let bytes = 0;
  for (const item of items.slice(offset, offset + Number(p.limit ?? 50))) {
    const size = new TextEncoder().encode(JSON.stringify(item)).length + 1;
    if (bytes + size > MAX_BYTES - 1024) {
      if (!result.length) throw new Fault('INVALID_INPUT', 'One item exceeds the response limit.');
      break;
    }
    bytes += size;
    result.push(item);
  }
  const nextCursor = offset + result.length < items.length ? crypto.randomUUID() : null;
  if (nextCursor) {
    if (cache.size >= 128) cache.delete(cache.keys().next().value!);
    cache.set(nextCursor, {
      query,
      stamp,
      offset: offset + result.length,
      expires: Date.now() + 120000,
    });
  }
  return { items: result, nextCursor };
}
