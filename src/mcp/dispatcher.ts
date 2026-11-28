import {
  Fault, mayRequestApproval, readOnly, type Method
} from './protocol';
import type { Session } from './settings';
import { read } from './reads';
import { write, permitted } from './writes';
import { apply, preview } from './plans';
import { backup } from './backup';
import { notifyBookmarkRefresh } from './refresh';

let serial = Promise.resolve();
export async function dispatch(
  method: Method,
  params: Record<string, unknown>,
  session: Session
): Promise<Record<string, unknown>> {
  if (!session.active()) throw new Fault('NOT_CONNECTED');
  if (
    method === 'preview_bulk_move'
    || method === 'preview_delete_folder'
    || method === 'preview_delete_folders'
  ) return preview(method, params, session);
  if (method === 'refresh_bookmarks') return notifyBookmarkRefresh();
  if (readOnly.has(method)) return read(method, params, session);
  const start = Date.now();
  const deadline = start + (mayRequestApproval.has(method) ? 85_000 : 14_000);
  const scope = { ...session, active: () => session.active() && Date.now() < deadline };
  const result = serial.then(async () => {
    if (Date.now() - start > 5000) throw new Fault('TIMEOUT', 'Request expired in the write queue.');
    permitted(scope);
    if (mayRequestApproval.has(method)) return apply(method, params, session, scope);
    if (method === 'create_backup') return { ...(await backup()) };
    return write(method, params, scope, backup);
  });
  const refreshAfter = method === 'apply_bulk_move' || method === 'apply_delete_folders';
  const notified = refreshAfter
    ? result.then(
      async (outcome) => {
        await notifyBookmarkRefresh();
        return outcome;
      },
      async (error: unknown) => {
        await notifyBookmarkRefresh();
        throw error;
      }
    )
    : result;
  const audit = async (outcome: string, count: number) => {
    const { localMcpAudit = [] } = await chrome.storage.local.get('localMcpAudit');
    await chrome.storage.local.set({
      localMcpAudit: [
        {
          method, outcome, count, time: Date.now()
        },
        ...(Array.isArray(localMcpAudit) ? localMcpAudit : []),
      ].slice(0, 50),
    });
  };
  serial = notified
    .then(
      (r) => audit('ok', Number(r.completed ?? r.changed ?? 1)),
      (e) => audit(e instanceof Fault ? e.code : 'INTERNAL_ERROR', 0)
    )
    .catch(() => {});
  return notified;
}
