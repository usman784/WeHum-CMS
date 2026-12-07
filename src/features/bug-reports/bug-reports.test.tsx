import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { session } from '../../lib/session';
import { disconnectSocket } from '../../lib/socket';
import { bugs } from '../../mocks/bugReports';
import { mockAdmin } from '../../mocks/handlers';
import { findToast, h1, openApp } from '../../test/app';
import { a11yViolations } from '../../test/render';

vi.mock('socket.io-client', async () => ({ io: (await import('../../test/fake-socket')).fakeIo }));
afterEach(() => disconnectSocket());

const table = () => screen.findByRole('table', { name: 'Bug reports' });
const asOperator = () => act(() => session.signIn({ ...mockAdmin('owner'), operator: true }));
const ID2 = '0199b000-0000-7000-8000-000000000002';

describe('Bug Reports', () => {
  it('client owner: new problems, a fix in progress shows plainly, and nothing about the fix pipeline', { timeout: 15_000 }, async () => {
    openApp('/bug-reports');
    expect(await h1('Bug Reports')).toBeInTheDocument();
    const t = await table();
    expect(await within(t).findByText('BR-0001')).toBeInTheDocument();
    expect(within(t).queryByText('BR-0002')).not.toBeInTheDocument(); // needs_approval reads as "In progress"
    expect(screen.queryByRole('radio', { name: /Needs approval/ })).not.toBeInTheDocument();
    expect(await a11yViolations()).toEqual([]);

    await userEvent.click(screen.getByRole('radio', { name: /In progress/ }));
    await within(await table()).findByText('BR-0002');
    await userEvent.click(screen.getByText('BR-0002'));
    const drawer = await screen.findByRole('dialog');
    await within(drawer).findByText('The timer froze at 04:12.');
    expect(within(drawer).getAllByText('In progress').length).toBeGreaterThan(0);
    expect(drawer.textContent).not.toMatch(/\bAI\b|Claude|pull request|\bPR\b|Approve/i);
  });

  it('feature requests have their own tab and statuses', async () => {
    openApp('/bug-reports?tab=features');
    const t = await table();
    expect(await within(t).findByText('Dark mode for the player')).toBeInTheDocument();
    expect(within(t).queryByText('BR-0001')).not.toBeInTheDocument();
  });

  it('admin changes status and note; the change is sent', async () => {
    openApp(`/bug-reports?id=${bugs.rows[0]!.id}`);
    const drawer = await screen.findByRole('dialog');
    const manage = await within(drawer).findByRole('region', { name: 'Manage' });
    await userEvent.type(within(manage).getByLabelText('Internal note'), 'Seen on iOS 18');
    await userEvent.click(within(manage).getByRole('button', { name: 'Save changes' }));
    await screen.findByText('Saved');
    expect(bugs.calls.at(-1)).toMatchObject({ method: 'PATCH', body: { adminNote: 'Seen on iOS 18' } });
  });

  it('operator sees the approval tab and approves a fix', async () => {
    openApp(`/bug-reports?tab=approval&id=${ID2}`);
    asOperator();
    const drawer = await screen.findByRole('dialog');
    await within(drawer).findByText('Guarded the null timer before reading it.');
    expect(screen.getByRole('radio', { name: /Needs approval/, hidden: true })).toBeInTheDocument(); // behind the open drawer
    await userEvent.click(within(drawer).getByRole('button', { name: 'Approve & ship' }));
    await screen.findByText('Merging the fix');
    expect(bugs.calls.at(-1)).toMatchObject({ method: 'POST', path: '/bug-fix-runs/run-1/approve' });
  });

  it('settings: switch reporting from Production to Staging builds', async () => {
    openApp('/bug-reports');
    await h1('Bug Reports');
    await userEvent.click(screen.getByRole('button', { name: /Settings/ }));
    const drawer = await screen.findByRole('dialog', { name: 'Bug report settings' });
    expect(within(drawer).queryByText(/Auto-fix/)).not.toBeInTheDocument(); // client owner: no pipeline settings
    await userEvent.click(await within(drawer).findByRole('checkbox', { name: /Production/ }));
    await userEvent.click(within(drawer).getByRole('checkbox', { name: /Staging/ }));
    await userEvent.click(within(drawer).getByRole('button', { name: 'Save' }));
    await findToast('Settings saved');
    expect(bugs.config.value.environments).toEqual(['staging']);
    expect(bugs.config.version).toBe(2);
  });

  it('settings: no app build picked while reporting is on is refused', async () => {
    openApp('/bug-reports');
    await h1('Bug Reports');
    await userEvent.click(screen.getByRole('button', { name: /Settings/ }));
    const drawer = await screen.findByRole('dialog', { name: 'Bug report settings' });
    await userEvent.click(await within(drawer).findByRole('checkbox', { name: /Production/ }));
    await userEvent.click(within(drawer).getByRole('button', { name: 'Save' }));
    await screen.findByText(/at least one app build/);
    expect(bugs.config.version).toBe(1);
  });

  it('operator saves the auto-fix settings too', async () => {
    openApp('/bug-reports');
    asOperator();
    await h1('Bug Reports');
    await userEvent.click(screen.getByRole('button', { name: /Settings/ }));
    const drawer = await screen.findByRole('dialog', { name: 'Bug report settings' });
    await userEvent.click(await within(drawer).findByRole('switch', { name: /Merge without approval/ }));
    await userEvent.click(within(drawer).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(bugs.fix.autoMerge).toBe(true));
  });

  it('editors read reports but cannot open the settings', async () => {
    openApp('/bug-reports', 'editor');
    await within(await table()).findByText('BR-0001');
    expect(screen.queryByRole('button', { name: /Settings/ })).not.toBeInTheDocument();
  });
});
