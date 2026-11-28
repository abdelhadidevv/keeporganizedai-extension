/* eslint-disable no-restricted-syntax, no-await-in-loop -- Poll bounded download state in order. */
import type { BackupData } from '@/types';
import { Fault } from './protocol';

const folder = 'KeepOrganizedAI/Backups';
const failed = () => new Fault('INTERNAL_ERROR', `Could not save the backup in Downloads/${folder}.`);

export async function saveBackupFile(data: BackupData, id: string): Promise<void> {
  const filename = `${folder}/${id}-${crypto.randomUUID()}.json`;
  const downloadId = await chrome.downloads.download({
    url: `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(data))}`,
    filename,
    conflictAction: 'uniquify',
    saveAs: false,
  }).catch(() => { throw failed(); });

  // A small data: download can finish before the caller awaits download(), so
  // searching beats subscribing to onChanged: there may be no event left to see.
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const [item] = await chrome.downloads.search({ id: downloadId }).catch(() => { throw failed(); });
    if (!item || item.state === 'interrupted') throw failed();
    if (item.state === 'complete') {
      if (!item.exists || !item.filename.replace(/\\/g, '/').endsWith(`/${filename}`)) throw failed();
      return;
    }
    await new Promise((resolve) => { setTimeout(resolve, 200); });
  }
  throw failed();
}
