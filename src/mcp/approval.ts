import { Fault } from './protocol';
import type { Session } from './settings';

export async function approve(summary: string, hash: string, session: Session): Promise<void> {
  if (!session.active() || !session.requestApproval) throw new Fault('APPROVAL_REQUIRED');
  return session.requestApproval(summary, hash);
}
