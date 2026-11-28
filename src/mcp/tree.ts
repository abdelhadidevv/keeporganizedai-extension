/* eslint-disable no-restricted-syntax -- Stop traversal at the first protected ancestor. */
import { getBookmarkTree } from '@/services/bookmarks';
import { lockStateService } from '@/services/lockState';
import { Fault } from './protocol';

export type Node = chrome.bookmarks.BookmarkTreeNode;
export async function digest(value: unknown): Promise<string> {
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(value))
  );
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
}
export class Tree {
  readonly nodes = new Map<string, Node>();

  constructor(
    readonly roots: Node[],
    readonly locks: Map<string, string>
  ) {
    for (const root of roots) for (const n of this.walk(root)) this.nodes.set(n.id, n);
  }

  static async load(): Promise<Tree> {
    const [roots, locks] = await Promise.all([
      getBookmarkTree(),
      lockStateService.getLockedFolders(),
    ]);
    return new Tree(roots, new Map(locks.map((l) => [l.folderId, l.lockType])));
  }

  get(id: string): Node {
    const n = this.nodes.get(id);
    if (!n) throw new Fault('NOT_FOUND');
    return n;
  }

  * walk(root: Node, depth = Infinity): Generator<Node> {
    yield root;
    if (depth > 0) for (const child of root.children ?? []) yield* this.walk(child, depth - 1);
  }

  * lineage(start: Node): Generator<Node> {
    let n = start;
    yield n;
    while (n.parentId !== undefined) {
      n = this.get(n.parentId);
      yield n;
    }
  }

  static row(n: Node) {
    const {
      id, title, url, parentId, index
    } = n;
    return {
      id, title, url, parentId, index
    };
  }

  folder(id: string): Node {
    const n = this.get(id);
    if (n.url !== undefined) throw new Fault('INVALID_INPUT', 'Expected a folder.');
    return n;
  }

  checkNode(n: Node): void {
    if (n.unmodifiable) throw new Fault('PERMISSION_DENIED', 'Managed bookmarks cannot be changed.');
    if (this.locks.has(n.id)) throw new Fault('LOCKED_FOLDER');
  }

  source(id: string): Node {
    const n = this.get(id);
    if (!n.parentId || n.parentId === '0' || n.folderType) throw new Fault('PROTECTED_ROOT');
    for (const a of this.lineage(n)) this.checkNode(a);
    for (const child of this.walk(n)) this.checkNode(child);
    return n;
  }

  destination(id: string, index?: number, source?: string): Node {
    const n = this.folder(id);
    if (!n.parentId) throw new Fault('PROTECTED_ROOT');
    for (const a of this.lineage(n)) {
      this.checkNode(a);
      if (a.id === source) throw new Fault('INVALID_INPUT', 'A folder cannot contain itself.');
    }
    if (index !== undefined && index > (n.children?.length ?? 0)) throw new Fault('INVALID_INPUT', 'Index exceeds the child count.');
    return n;
  }

  stamp(): Promise<string> {
    return digest([this.roots, Array.from(this.locks.entries()).sort()]);
  }
}
