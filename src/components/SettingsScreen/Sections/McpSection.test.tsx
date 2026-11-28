import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { McpSection } from './McpSection';

const mocks = vi.hoisted(() => ({
  pairProfile: vi.fn(),
  readMcpSettings: vi.fn(),
  setMcpWrites: vi.fn(),
  disableMcpPairing: vi.fn(),
}));

vi.mock('@/mcp/pairing', () => ({ pairProfile: mocks.pairProfile }));
vi.mock('@/mcp/settings', () => ({
  readMcpSettings: mocks.readMcpSettings,
  setMcpWrites: mocks.setMcpWrites,
  disableMcpPairing: mocks.disableMcpPairing,
}));
vi.mock('@/components/McpStatus', () => ({ McpStatus: () => <span data-testid="mcp-status" /> }));

const paired = { port: 43127, secret: 'a'.repeat(64), enabled: true, writes: false };

describe('McpSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.pairProfile.mockResolvedValue(undefined);
    mocks.setMcpWrites.mockResolvedValue(undefined);
    mocks.disableMcpPairing.mockResolvedValue(undefined);
  });

  it('pairs from the settings UI and exposes the write toggle', async () => {
    mocks.readMcpSettings
      .mockResolvedValueOnce(undefined)
      .mockResolvedValue(paired);
    const user = userEvent.setup();
    render(<McpSection />);

    await user.click(screen.getByRole('button', { name: 'Pair this profile' }));
    expect(mocks.pairProfile).toHaveBeenCalledOnce();

    const toggle = await screen.findByRole('button', {
      name: 'Allow the MCP client to modify bookmarks',
    });
    await user.click(toggle);
    expect(mocks.setMcpWrites).toHaveBeenCalledWith(true);
  });

  it('revokes an existing pairing', async () => {
    mocks.readMcpSettings.mockResolvedValue({ ...paired, writes: true });
    const user = userEvent.setup();
    render(<McpSection />);

    expect(await screen.findByRole('button', {
      name: 'Allow the MCP client to modify bookmarks',
    })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Revoke pairing' }));
    expect(mocks.disableMcpPairing).toHaveBeenCalledOnce();
  });

  it('reports a failed pairing without changing controls', async () => {
    mocks.readMcpSettings.mockResolvedValue(undefined);
    mocks.pairProfile.mockRejectedValueOnce(new Error('helper unavailable'));
    const user = userEvent.setup();
    render(<McpSection />);

    await user.click(screen.getByRole('button', { name: 'Pair this profile' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('helper unavailable');
    expect(screen.getByRole('button', { name: 'Pair this profile' })).toBeInTheDocument();
  });
});
