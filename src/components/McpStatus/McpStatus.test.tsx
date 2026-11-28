import { createElement } from 'react';
import { cleanup, render, screen, act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { McpStatus } from './McpStatus';
import { STATUS } from '@/mcp/settings';

function renderStatus(state: string) {
  const listeners: Array<(c: Record<string, chrome.storage.StorageChange>, area: string) => void> = [];
  vi.stubGlobal('chrome', {
    storage: {
      session: { get: async () => ({ [STATUS]: state }) },
      onChanged: {
        addListener: (listener: (c: Record<string, chrome.storage.StorageChange>, area: string) => void) => listeners.push(listener),
        removeListener: vi.fn(),
      },
    },
  });
  render(createElement(McpStatus));
  return listeners;
}

describe('McpStatus', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('shows a green dot and connected label when connected', async () => {
    renderStatus('connected');
    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('MCP connected');
    expect(status.querySelector('.bg-green-500')).toBeInTheDocument();
    expect(status.querySelector('.bg-red-500')).not.toBeInTheDocument();
  });

  it('shows a red dot and not-connected label for any other state', async () => {
    renderStatus('disconnected');
    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('MCP not connected');
    expect(status.querySelector('.bg-red-500')).toBeInTheDocument();
    expect(status.querySelector('.bg-green-500')).not.toBeInTheDocument();
  });

  it('updates when the session status changes', async () => {
    const listeners = renderStatus('disabled');
    expect(await screen.findByRole('status')).toHaveTextContent('MCP not connected');
    await act(async () => {
      listeners.forEach((listener) => listener({ [STATUS]: { newValue: 'connected' } }, 'session'));
    });
    expect(screen.getByRole('status')).toHaveTextContent('MCP connected');
  });
});
