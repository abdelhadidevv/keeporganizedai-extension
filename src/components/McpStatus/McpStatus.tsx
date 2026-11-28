import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { STATUS } from '@/mcp/settings';

interface McpStatusProps {
  className?: string;
}

export function McpStatus({ className }: McpStatusProps) {
  const [status, setStatus] = useState('disabled');

  useEffect(() => {
    chrome.storage.session.get(STATUS).then((s) => setStatus(String(s[STATUS] ?? 'disabled')));
    const change = (c: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'session' && c[STATUS]) setStatus(String(c[STATUS].newValue ?? 'disabled'));
    };
    chrome.storage.onChanged.addListener(change);
    return () => chrome.storage.onChanged.removeListener(change);
  }, []);

  const connected = status === 'connected';

  return (
    <span
      role="status"
      className={cn('inline-flex items-center gap-1.5 text-xs text-muted-foreground', className)}
    >
      <span
        aria-hidden="true"
        className={cn('h-2 w-2 rounded-full', connected ? 'bg-green-500' : 'bg-red-500')}
      />
      {connected ? 'MCP connected' : 'MCP not connected'}
    </span>
  );
}
