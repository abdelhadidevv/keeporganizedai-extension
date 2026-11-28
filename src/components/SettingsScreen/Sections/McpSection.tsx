import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Toggle } from '@/components/ui';
import { McpStatus } from '@/components/McpStatus';
import { pairProfile } from '@/mcp/pairing';
import { disableMcpPairing, readMcpSettings, setMcpWrites } from '@/mcp/settings';

export function McpSection() {
  const { t } = useTranslation('common');
  const extensionId = typeof chrome === 'undefined' ? undefined : chrome.runtime.id;
  const [paired, setPaired] = useState(false);
  const [writes, setWrites] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    const settings = await readMcpSettings();
    setPaired(Boolean(settings));
    setWrites(settings?.writes ?? false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      await refresh();
    } catch (caught) {
      let detail = '';
      if (caught instanceof Error) detail = caught.message;
      else if (typeof caught === 'string') detail = caught;
      else if (caught && typeof caught === 'object') {
        const object = caught as { message?: unknown };
        detail = typeof object.message === 'string' ? object.message : String(caught);
      }
      setError(detail || t('settings.mcp.error'));
      console.error('[MCP] raw failure:', caught);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-medium text-foreground uppercase tracking-wider">
        {t('settings.mcp.heading')}
      </h2>
      <div className="rounded-lg border border-muted/20 bg-card p-4">
        <div className="flex items-center justify-between gap-3">
          <McpStatus />
          {paired ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void run(disableMcpPairing)}
            >
              {t('settings.mcp.revoke')}
            </Button>
          ) : (
            <Button size="sm" loading={busy} onClick={() => void run(pairProfile)}>
              {t('settings.mcp.pair')}
            </Button>
          )}
        </div>
        {paired && (
          <div className="mt-3 flex items-center justify-between border-t border-muted/20 pt-3">
            <span className="text-sm font-medium">{t('settings.mcp.writes_label')}</span>
            <Toggle
              pressed={writes}
              disabled={busy}
              variant="outline"
              size="sm"
              aria-label={t('settings.mcp.writes_aria_label')}
              onPressedChange={(pressed) => void run(() => setMcpWrites(pressed))}
            />
          </div>
        )}
        <p className="text-xs text-muted-foreground mt-2">
          {paired ? t('settings.mcp.description_paired') : t('settings.mcp.description_unpaired')}
        </p>
        {error && (
          <div className="mt-2 space-y-1">
            <p role="alert" className="text-xs text-[var(--color-error)]">
              {error}
            </p>
            {extensionId && (
              <p className="text-xs text-muted-foreground">Extension ID: {extensionId}</p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
